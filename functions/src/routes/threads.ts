import { Router } from 'express';
import { config as functionsConfig } from 'firebase-functions';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO } from '../dao/firestore';
import { ThreadsAPIClient } from '../clients/threadsClient';
import { refreshAccessToken } from '../utils/oauth';
import logger from '../utils/logger';

export function createThreadsRoutes(dao: FirestoreDAO): Router {
  const router = Router();
  const threadsClient = new ThreadsAPIClient();

  // POST /threads/sync
  router.post('/sync', requireAuth, async (req, res): Promise<void> => {
    try {
      const { accountId, sinceDays = 30 } = req.body;
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;

      if (!accountId) {
        res.status(400).json({ code: 'MISSING_ACCOUNT_ID', message: 'accountId is required' });
        return;
      }

      // Verify account belongs to user
      const account = await dao.getThreadsAccount(accountId);
      if (!account || account.userId !== userId) {
        res.status(403).json({ code: 'ACCOUNT_NOT_FOUND', message: 'Account not found or not owned by user' });
        return;
      }

      // Check if account is valid
      if (account.status !== 'active') {
        res.status(400).json({ code: 'ACCOUNT_INACTIVE', message: 'Account is not active' });
        return;
      }

      // Get valid token or attempt refresh
      let accessToken = await dao.getValidTokenForAccount(userId, accountId);
      logger.info('Valid token found:', !!accessToken);

      if (!accessToken) {
        // Try to refresh the token
        const tokenForRefresh = await dao.getTokenForRefresh(userId, accountId);
        logger.info('Token for refresh found:', !!tokenForRefresh);
        
        if (tokenForRefresh) {
          try {
            const clientSecret = process.env.THREADS_CLIENT_SECRET || functionsConfig().threads?.client_secret;
            if (!clientSecret) {
              res.status(500).json({ code: 'CONFIG_ERROR', message: 'Threads client secret not configured' });
              return;
            }

            logger.info('Attempting to refresh expired token...');
            const refreshedToken = await refreshAccessToken({
              clientSecret,
              accessToken: tokenForRefresh.accessToken,
            });

            // Calculate new expiry
            const newExpiresAt = new Date(Date.now() + refreshedToken.expiresIn * 1000);
            
            // Update token in database
            await dao.updateTokenAfterRefresh(
              userId,
              accountId,
              refreshedToken.accessToken,
              newExpiresAt
            );

            accessToken = refreshedToken.accessToken;
            logger.info('Token refreshed successfully');
          } catch (refreshError) {
            logger.error('Token refresh failed:', refreshError);
            res.status(401).json({ 
              code: 'TOKEN_REFRESH_FAILED', 
              message: 'Access token expired and refresh failed. Re-authorization required.' 
            });
            return;
          }
        } else {
          res.status(401).json({ code: 'TOKEN_EXPIRED', message: 'Access token expired, re-authorization required' });
          return;
        }
      }

      // Calculate since date
      const sinceDate = new Date();
      sinceDate.setDate(sinceDate.getDate() - sinceDays);

      let attempts = 0;
      const maxAttempts = 2;
      
      while (attempts < maxAttempts) {
        try {
          // Fetch posts from Threads API
          const posts = await threadsClient.getRecentPosts(accessToken, sinceDate.toISOString(), 100);

          // Save posts to Firestore
          const upsertedCount = await dao.upsertThreadsPosts(userId, accountId, posts);

          // NOTE: Post embedding enrichment is handled automatically by autoEmbedMissingPosts()
          // when content generation runs, so we don't need to do it here during sync

          // Fetch and save follower count
          let followerCountResult: { success: boolean; count?: number; error?: string } = { success: false };
          try {
            logger.info(`[Sync] Fetching follower count for account ${accountId}, threadsUserId: ${account.threadsUserId}`);
            const followersCount = await threadsClient.getFollowersCount(accessToken, account.threadsUserId);
            logger.info(`[Sync] API returned follower count: ${followersCount}`);

            // Validate that we got a meaningful response
            // Note: 0 could be a valid count for new accounts, but if the API returns 0
            // and the account previously had followers, this might indicate an error
            if (followersCount !== undefined && followersCount !== null) {
              try {
                await dao.updateAccountFollowerCount(accountId, followersCount);
                logger.info(`[Sync] Successfully updated follower count in database: ${followersCount}`);
                followerCountResult = { success: true, count: followersCount };
              } catch (dbError) {
                logger.error('[Sync] Database update failed for follower count:', dbError);
                logger.error('[Sync] DB Error details:', {
                  accountId,
                  followersCount,
                  error: dbError instanceof Error ? dbError.message : String(dbError)
                });
                followerCountResult = {
                  success: false,
                  error: 'Database update failed: ' + (dbError instanceof Error ? dbError.message : String(dbError))
                };
              }
            } else {
              logger.warn(`[Sync] API returned invalid follower count: ${followersCount}`);
              followerCountResult = { success: false, error: 'API returned invalid follower count' };
            }
          } catch (followerError) {
            const errorMessage = followerError instanceof Error ? followerError.message : String(followerError);
            logger.error('[Sync] Failed to fetch follower count from API:', followerError);
            logger.error('[Sync] API Error details:', {
              accountId,
              threadsUserId: account.threadsUserId,
              errorMessage,
              errorType: followerError instanceof Error ? followerError.constructor.name : typeof followerError
            });

            // Determine if this is a permissions issue
            if (errorMessage.includes('permission') || errorMessage.includes('OAuthException') || errorMessage.includes('403')) {
              followerCountResult = {
                success: false,
                error: 'Insufficient permissions - Your Meta app may need additional permissions to access follower count data'
              };
            } else if (errorMessage.includes('THREADS_TOKEN_EXPIRED') || errorMessage.includes('401')) {
              followerCountResult = { success: false, error: 'Access token expired' };
            } else {
              followerCountResult = { success: false, error: errorMessage };
            }
            // Don't fail the sync if follower count fetch fails
          }

          // Update account sync time
          await dao.updateAccountSyncTime(userId, accountId);

          // Get latest post date
          const lastPostAt = await dao.getLatestPostDate(accountId);

          // Check if all posts have zero metrics (indicates insights permission issue)
          const hasMetrics = posts.some(post => 
            (post.metrics?.views || 0) > 0 || 
            (post.metrics?.likes || 0) > 0 || 
            (post.metrics?.replies || 0) > 0
          );

          const response: any = {
            fetched: { posts: upsertedCount },
            lastPostAt: lastPostAt?.toISOString() || null,
            followerCount: followerCountResult,
          };

          // Collect warnings
          const warnings: any[] = [];

          // Add warning if no metrics were retrieved
          if (!hasMetrics && posts.length > 0) {
            warnings.push({
              code: 'NO_INSIGHTS_DATA',
              message: 'Post metrics (views, likes, replies) could not be retrieved. Your Meta app may need the "threads_manage_insights" permission and app review approval.'
            });
          }

          // Add warning if follower count failed
          if (!followerCountResult.success) {
            warnings.push({
              code: 'FOLLOWER_COUNT_FAILED',
              message: followerCountResult.error || 'Failed to fetch follower count',
              details: 'Follower tracking will not work until this is resolved. This may be a permissions issue with your Meta app.'
            });
          }

          if (warnings.length > 0) {
            response.warnings = warnings;
          }

          res.json(response);
          return; // Success, exit the retry loop
        } catch (apiError: any) {
          logger.error('Threads API error:', apiError);

          if (apiError.message === 'THREADS_TOKEN_EXPIRED' && attempts === 0) {
            // First attempt failed due to expired token, try to refresh
            logger.info('Token expired during API call, attempting refresh...');
            const tokenForRefresh = await dao.getTokenForRefresh(userId, accountId);

            if (tokenForRefresh) {
              try {
                const clientSecret = process.env.THREADS_CLIENT_SECRET || functionsConfig().threads?.client_secret;
                if (!clientSecret) {
                  throw new Error('Client secret not configured');
                }

                const refreshedToken = await refreshAccessToken({
                  clientSecret,
                  accessToken: tokenForRefresh.accessToken,
                });

                const newExpiresAt = new Date(Date.now() + refreshedToken.expiresIn * 1000);
                await dao.updateTokenAfterRefresh(
                  userId,
                  accountId,
                  refreshedToken.accessToken,
                  newExpiresAt
                );

                accessToken = refreshedToken.accessToken;
                logger.info('Token refreshed successfully, retrying API call...');
                attempts++;
                continue; // Retry with new token
              } catch (refreshError) {
                logger.error('Token refresh failed:', refreshError);
              }
            }
          }
          
          if (apiError.message === 'THREADS_TOKEN_EXPIRED') {
            res.status(401).json({ code: 'TOKEN_EXPIRED', message: 'Access token expired and refresh failed. Re-authorization required.' });
            return;
          } else if (apiError.message === 'THREADS_INSUFFICIENT_PERMISSIONS') {
            res.status(403).json({ code: 'INSUFFICIENT_PERMISSIONS', message: 'Insufficient permissions for Threads API' });
            return;
          } else if (apiError.message === 'THREADS_RATE_LIMITED') {
            res.status(429).json({ code: 'RATE_LIMITED', message: 'Threads API rate limit exceeded' });
            return;
          }
          
          throw apiError;
        }
      }
    } catch (error) {
      logger.error('Sync error:', error);
      res.status(500).json({ code: 'SYNC_FAILED', message: 'Failed to sync posts' });
    }
  });

  return router;
}