import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO } from '../dao/firestore';
import { sanitizeError, sanitizeErrorForLogging, ERROR_CODES } from '../utils/errorSanitizer';
import { sendTestAlert } from '../services/slackAlerts';
import logger from '../utils/logger';

export function createDebugRoutes(dao: FirestoreDAO): Router {
  const router = Router();

  // GET /debug/account-avatar - Check account avatar URL
  router.get('/account-avatar/:accountId', requireAuth, async (req, res): Promise<void> => {
    try {
      const user = (req as AuthenticatedRequest).user;
      const { accountId } = req.params;

      // Get account from database via DAO
      const accountData = await dao.getAccountDocByPath(user.uid, 'threadsAccounts', accountId);

      if (!accountData) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }

      res.json({
        accountId,
        handle: accountData?.handle,
        avatarUrl: accountData?.avatarUrl,
        isFirebaseStorage: accountData?.avatarUrl?.includes('firebasestorage.googleapis.com'),
        isThreadsCDN: accountData?.avatarUrl?.includes('scontent'),
        updatedAt: accountData?.updatedAt,
        fullAccountData: accountData
      });
    } catch (error) {
      logger.error('Error fetching account avatar:', error);
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // POST /debug/accounts-tokens
  router.get('/accounts-tokens', requireAuth, async (req, res) => {
    try {
      const user = (req as AuthenticatedRequest).user;
      
      // Get raw accounts from database via DAO
      const accounts = await dao.getThreadsAccountsRaw(user.uid);

      const accountsInfo = [];

      for (const accountData of accounts) {
        const accountId = `${accountData.userId}_${accountData.threadsUserId}`;

        // Check if token exists via DAO
        const tokenData = await dao.getTokenDoc(user.uid, accountId);

        accountsInfo.push({
          docId: accountData.id,
          handle: accountData.handle,
          accountId,
          userId: accountData.userId,
          threadsUserId: accountData.threadsUserId,
          hasToken: !!tokenData,
          tokenData: tokenData ? 'EXISTS' : 'MISSING'
        });
      }
      
      res.json({ 
        userId: user.uid,
        accountsInfo,
        totalAccounts: accountsInfo.length,
        accountsWithTokens: accountsInfo.filter(a => a.hasToken).length,
        accountsWithoutTokens: accountsInfo.filter(a => !a.hasToken).length
      });
      
    } catch (error) {
      logger.error('Debug error:', sanitizeErrorForLogging(error));
      const sanitizedError = sanitizeError(error, ERROR_CODES.DATABASE_ERROR, 'Failed to retrieve debug information');
      res.status(500).json(sanitizedError);
    }
  });

  // GET /debug/test-insights-permission/:accountId
  router.get('/test-insights-permission/:accountId', requireAuth, async (req, res) => {
    try {
      const user = (req as AuthenticatedRequest).user;
      const { accountId } = req.params;

      // Get account and token
      const account = await dao.getThreadsAccount(accountId);
      if (!account || account.userId !== user.uid) {
        res.status(403).json({ error: 'Account not found or not owned by user' });
        return;
      }

      const accessToken = await dao.getValidTokenForAccount(user.uid, accountId);
      if (!accessToken) {
        res.status(401).json({ error: 'No valid access token' });
        return;
      }

      // Test different Threads API endpoints to understand permissions
      const tests = {
        basic_profile: { success: false, error: null as string | null },
        insights_test: { success: false, error: null as string | null },
        posts_basic: { success: false, error: null as string | null }
      };

      // Test 1: Basic profile (should work with threads_basic)
      try {
        const response = await fetch(
          `https://graph.threads.net/me?fields=id,username,name&access_token=${accessToken}`
        );
        if (response.ok) {
          tests.basic_profile.success = true;
        } else {
          tests.basic_profile.error = await response.text();
        }
      } catch (error) {
        tests.basic_profile.error = String(error);
      }

      // Test 2: Posts list (should work with threads_basic)
      try {
        const response = await fetch(
          `https://graph.threads.net/me/threads?fields=id,timestamp&limit=1&access_token=${accessToken}`
        );
        if (response.ok) {
          tests.posts_basic.success = true;
        } else {
          tests.posts_basic.error = await response.text();
        }
      } catch (error) {
        tests.posts_basic.error = String(error);
      }

      // Test 3: Try to access insights (requires threads_manage_insights)
      try {
        // First get a post ID to test insights on
        const postsResponse = await fetch(
          `https://graph.threads.net/me/threads?fields=id&limit=1&access_token=${accessToken}`
        );
        
        if (postsResponse.ok) {
          const postsData = await postsResponse.json();
          if (postsData.data && postsData.data.length > 0) {
            const postId = postsData.data[0].id;
            
            // Try to get insights for this post
            const insightsResponse = await fetch(
              `https://graph.threads.net/${postId}/insights?metric=views,likes&access_token=${accessToken}`
            );
            
            if (insightsResponse.ok) {
              tests.insights_test.success = true;
            } else {
              tests.insights_test.error = await insightsResponse.text();
            }
          } else {
            tests.insights_test.error = 'No posts found to test insights on';
          }
        } else {
          tests.insights_test.error = 'Could not fetch posts to test insights';
        }
      } catch (error) {
        tests.insights_test.error = String(error);
      }

      res.json({
        accountId,
        threadsUserId: account.threadsUserId,
        tests,
        analysis: {
          hasBasicAccess: tests.basic_profile.success || tests.posts_basic.success,
          hasInsightsAccess: tests.insights_test.success,
          recommendation: tests.insights_test.success 
            ? 'Token has insights permission - metrics should work!'
            : 'Token missing insights permission - reconnection may be needed'
        }
      });

    } catch (error) {
      logger.error('Debug insights test error:', sanitizeErrorForLogging(error));
      const sanitizedError = sanitizeError(error, ERROR_CODES.EXTERNAL_SERVICE_ERROR, 'Failed to test API permissions');
      res.status(500).json(sanitizedError);
    }
  });

  // POST /debug/test-slack-alert - Send a test alert to Slack
  router.post('/test-slack-alert', requireAuth, async (req, res): Promise<void> => {
    try {
      await sendTestAlert();
      res.json({ success: true, message: 'Test alert sent to Slack' });
    } catch (error) {
      logger.error('Failed to send test alert:', error);
      res.status(500).json({ error: 'Failed to send test alert' });
    }
  });

  return router;
}