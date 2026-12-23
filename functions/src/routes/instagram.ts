import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO, BrandSetChannelType } from '../dao/firestore';
import { InstagramAPIClient } from '../clients/instagramClient';
import { INSTAGRAM_MEDIA_REQUIREMENTS } from '../types/instagram';
import logger from '../utils/logger';

export function createInstagramRoutes(dao: FirestoreDAO): Router {
  const router = Router();
  const instagramClient = new InstagramAPIClient();

  /**
   * Validate media array for Instagram requirements
   */
  const validateMedia = (media: any[]): { valid: boolean; error?: string } => {
    if (!media || !Array.isArray(media)) {
      return { valid: false, error: 'Media must be an array' };
    }

    if (media.length === 0) {
      return { valid: false, error: 'Instagram requires at least one image or video' };
    }

    if (media.length > INSTAGRAM_MEDIA_REQUIREMENTS.carousel.maxItems) {
      return { valid: false, error: `Maximum ${INSTAGRAM_MEDIA_REQUIREMENTS.carousel.maxItems} media items allowed` };
    }

    for (let i = 0; i < media.length; i++) {
      const item = media[i];
      if (!item.url || typeof item.url !== 'string') {
        return { valid: false, error: `Media item ${i + 1}: URL is required` };
      }
      if (!item.url.startsWith('https://')) {
        return { valid: false, error: `Media item ${i + 1}: URL must use HTTPS` };
      }
      if (!item.type || !['IMAGE', 'VIDEO', 'REELS'].includes(item.type)) {
        return { valid: false, error: `Media item ${i + 1}: type must be IMAGE, VIDEO, or REELS` };
      }
    }

    return { valid: true };
  };

  /**
   * Validate caption for Instagram requirements
   */
  const validateCaption = (caption: string | undefined): { valid: boolean; error?: string } => {
    if (!caption) return { valid: true };

    if (caption.length > INSTAGRAM_MEDIA_REQUIREMENTS.caption.maxLength) {
      return { valid: false, error: `Caption exceeds ${INSTAGRAM_MEDIA_REQUIREMENTS.caption.maxLength} characters` };
    }

    const hashtagCount = (caption.match(/#\w+/g) || []).length;
    if (hashtagCount > INSTAGRAM_MEDIA_REQUIREMENTS.caption.maxHashtags) {
      return { valid: false, error: `Too many hashtags: ${hashtagCount} (max ${INSTAGRAM_MEDIA_REQUIREMENTS.caption.maxHashtags})` };
    }

    const mentionCount = (caption.match(/@\w+/g) || []).length;
    if (mentionCount > INSTAGRAM_MEDIA_REQUIREMENTS.caption.maxMentions) {
      return { valid: false, error: `Too many mentions: ${mentionCount} (max ${INSTAGRAM_MEDIA_REQUIREMENTS.caption.maxMentions})` };
    }

    return { valid: true };
  };

  // POST /instagram/connect - Complete OAuth and save account
  // Uses Instagram Direct Login (Platform API) - no Facebook Page required
  // Accepts: { code, redirectUri, isPrimary? }
  router.post('/connect', requireAuth, async (req, res): Promise<void> => {
    logger.info('📸 [/instagram/connect] Request received (Direct Login)');

    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { code, redirectUri, isPrimary } = req.body;

      logger.info('📸 [/instagram/connect] Request details:', {
        userId,
        hasCode: !!code,
        redirectUri,
        isPrimary,
      });

      if (!code || !redirectUri) {
        res.status(400).json({ code: 'MISSING_PARAMS', message: 'code and redirectUri are required' });
        return;
      }

      // Get Instagram App credentials (Instagram App ID is different from Facebook App ID)
      const clientId = process.env.INSTAGRAM_APP_ID || process.env.FACEBOOK_APP_ID;
      const clientSecret = process.env.INSTAGRAM_APP_SECRET || process.env.FACEBOOK_APP_SECRET;

      logger.info('📸 [/instagram/connect] Credentials check:', {
        hasClientId: !!clientId,
        hasClientSecret: !!clientSecret,
      });

      if (!clientId || !clientSecret) {
        logger.error('❌ [/instagram/connect] Missing Instagram API credentials');
        res.status(500).json({ code: 'CONFIG_ERROR', message: 'Instagram API credentials not configured' });
        return;
      }

      // Step 1: Exchange Instagram code for long-lived access token (Direct Login)
      logger.info('📡 [/instagram/connect] Exchanging Instagram code for token (Direct Login)...');
      const tokenResult = await instagramClient.exchangeCodeForToken(
        code,
        redirectUri,
        clientId,
        clientSecret
      );

      logger.info('✅ [/instagram/connect] Instagram token exchange successful, user_id:', tokenResult.userId);

      // Step 2: Get the user's Instagram profile directly
      logger.info('📸 [/instagram/connect] Fetching Instagram profile...');
      const profile = await instagramClient.getUserProfile(tokenResult.accessToken);

      logger.info('✅ [/instagram/connect] Got Instagram profile:', {
        username: profile.username,
        accountType: profile.accountType,
      });

      // Step 3: Calculate token expiry (~60 days for long-lived tokens)
      const tokenExpiresAt = new Date(Date.now() + tokenResult.expiresIn * 1000);

      logger.info('💾 [/instagram/connect] Saving account to Firestore...');

      // Save account with the Instagram access token (Direct Login - no Page required)
      const accountId = await dao.addInstagramAccount(
        userId,
        {
          instagramUserId: profile.instagramUserId,
          username: profile.username,
          name: profile.name,
          profilePictureUrl: profile.profilePictureUrl,
          accountType: profile.accountType,
          // No pageId/pageName needed for Direct Login
        },
        tokenResult.accessToken,
        tokenExpiresAt,
        ['instagram_business_basic', 'instagram_business_content_publish'],
        { isPrimary }
      );

      logger.info('✅ [/instagram/connect] Account saved successfully:', {
        accountId,
        username: profile.username,
      });

      res.json({
        success: true,
        accountId,
        profile: {
          instagramUserId: profile.instagramUserId,
          username: profile.username,
          name: profile.name,
          profilePictureUrl: profile.profilePictureUrl,
          accountType: profile.accountType,
          followersCount: profile.followersCount,
        },
      });
    } catch (error: any) {
      logger.error('❌ [/instagram/connect] Error:', {
        message: error.message,
        stack: error.stack,
      });

      if (error.message?.includes('INSTAGRAM_TOKEN_EXCHANGE_FAILED')) {
        res.status(401).json({ code: 'TOKEN_EXCHANGE_FAILED', message: 'Failed to exchange authorization code. Please try again.' });
        return;
      }

      if (error.message?.includes('INSTAGRAM_INVALID_TOKEN_RESPONSE')) {
        res.status(401).json({ code: 'INVALID_TOKEN', message: 'Invalid token response from Instagram. Please try again.' });
        return;
      }

      if (error.message?.includes('limited to')) {
        res.status(403).json({ code: 'ACCOUNT_LIMIT_REACHED', message: error.message });
        return;
      }

      res.status(500).json({ code: 'CONNECT_FAILED', message: 'Failed to connect Instagram account' });
    }
  });

  // POST /instagram/disconnect - Remove account
  router.post('/disconnect', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId } = req.body;

      if (!accountId) {
        res.status(400).json({ code: 'MISSING_ACCOUNT_ID', message: 'accountId is required' });
        return;
      }

      await dao.removeInstagramAccount(userId, accountId);

      // Clean up brand set slot reference if this account was assigned
      try {
        await dao.cleanupBrandSetSlotForDeletedAccount(userId, accountId, 'instagram' as BrandSetChannelType);
      } catch (cleanupError) {
        logger.warn(`Failed to cleanup brand set slot for Instagram account ${accountId}:`, cleanupError);
      }

      res.json({ success: true });
    } catch (error: any) {
      logger.error('Instagram disconnect error:', error);
      res.status(500).json({ code: 'DISCONNECT_FAILED', message: error.message || 'Failed to disconnect account' });
    }
  });

  // POST /instagram/sync - Sync posts from Instagram
  router.post('/sync', requireAuth, async (req, res): Promise<void> => {
    try {
      const { accountId, sinceDays = 30 } = req.body;
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;

      if (!accountId) {
        res.status(400).json({ code: 'MISSING_ACCOUNT_ID', message: 'accountId is required' });
        return;
      }

      // Verify account belongs to user
      const account = await dao.getInstagramAccount(accountId);
      if (!account || account.userId !== userId) {
        res.status(403).json({ code: 'ACCOUNT_NOT_FOUND', message: 'Account not found or not owned by user' });
        return;
      }

      if (account.status !== 'active') {
        res.status(400).json({ code: 'ACCOUNT_INACTIVE', message: 'Account is not active' });
        return;
      }

      // Get valid token or attempt refresh
      let accessToken = await dao.getValidInstagramToken(userId, accountId);

      if (!accessToken) {
        // Try to refresh the token
        const tokenData = await dao.getInstagramToken(userId, accountId);

        if (tokenData?.accessToken) {
          try {
            logger.info('Attempting to refresh Instagram token...');
            const refreshedToken = await instagramClient.refreshLongLivedToken(tokenData.accessToken);
            const newExpiresAt = new Date(Date.now() + refreshedToken.expires_in * 1000);
            await dao.updateInstagramToken(userId, accountId, refreshedToken.access_token, newExpiresAt);
            accessToken = refreshedToken.access_token;
            logger.info('Instagram token refreshed successfully');
          } catch (refreshError: any) {
            logger.error('Instagram token refresh failed:', refreshError);
            // Mark account as invalid so user knows to reconnect
            await dao.markInstagramAccountInvalid(userId, accountId, refreshError.message || 'Token refresh failed');
            res.status(401).json({
              code: 'TOKEN_REFRESH_FAILED',
              message: 'Access token expired and refresh failed. Please reconnect your account.',
              accountStatus: 'invalid',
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

      // Fetch posts from Instagram API
      const posts = await instagramClient.getRecentPosts(
        { type: 'oauth', accessToken },
        sinceDate,
        100
      );

      // Save posts to Firestore
      const upsertedCount = await dao.upsertInstagramPosts(
        userId,
        accountId,
        posts.map(post => ({
          id: post.id,
          text: post.text,
          permalink: post.permalink,
          timestamp: post.timestamp,
          mediaType: post.mediaType,
          mediaUrl: post.mediaUrl,
          thumbnailUrl: post.thumbnailUrl,
          metrics: post.metrics,
        }))
      );

      // Fetch and update follower count
      let followerCountResult: { success: boolean; count?: number; error?: string } = { success: false };
      try {
        const followersCount = await instagramClient.getFollowersCount(
          { type: 'oauth', accessToken },
          account.instagramUserId
        );
        await dao.updateInstagramAccountFollowerCount(accountId, followersCount);
        followerCountResult = { success: true, count: followersCount };
      } catch (followerError: any) {
        logger.error('Failed to fetch Instagram followers count:', followerError);
        followerCountResult = { success: false, error: followerError.message };
      }

      // Update sync time
      await dao.updateInstagramAccountSyncTime(userId, accountId);

      res.json({
        fetched: { posts: upsertedCount },
        followerCount: followerCountResult,
      });
    } catch (error: any) {
      logger.error('Instagram sync error:', error);

      if (error.message === 'INSTAGRAM_TOKEN_EXPIRED') {
        res.status(401).json({ code: 'TOKEN_EXPIRED', message: 'Access token expired, re-authorization required' });
        return;
      } else if (error.message === 'INSTAGRAM_RATE_LIMITED') {
        res.status(429).json({ code: 'RATE_LIMITED', message: 'Instagram API rate limit exceeded' });
        return;
      }

      res.status(500).json({ code: 'SYNC_FAILED', message: 'Failed to sync posts' });
    }
  });

  // POST /instagram/publish - Publish a post
  router.post('/publish', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId, caption, media } = req.body;

      if (!accountId) {
        res.status(400).json({ code: 'MISSING_ACCOUNT_ID', message: 'accountId is required' });
        return;
      }

      // Validate media
      const mediaValidation = validateMedia(media);
      if (!mediaValidation.valid) {
        res.status(400).json({
          code: 'INVALID_MEDIA',
          message: mediaValidation.error,
        });
        return;
      }

      // Validate caption
      const captionValidation = validateCaption(caption);
      if (!captionValidation.valid) {
        res.status(400).json({
          code: 'INVALID_CAPTION',
          message: captionValidation.error,
        });
        return;
      }

      // Verify account
      const account = await dao.getInstagramAccount(accountId);
      if (!account || account.userId !== userId) {
        res.status(403).json({ code: 'ACCOUNT_NOT_FOUND', message: 'Account not found or not owned by user' });
        return;
      }

      if (account.status !== 'active') {
        res.status(400).json({ code: 'ACCOUNT_INACTIVE', message: 'Account is not active' });
        return;
      }

      // Get valid token
      let accessToken = await dao.getValidInstagramToken(userId, accountId);

      if (!accessToken) {
        const tokenData = await dao.getInstagramToken(userId, accountId);
        if (tokenData?.accessToken) {
          try {
            const refreshedToken = await instagramClient.refreshLongLivedToken(tokenData.accessToken);
            const newExpiresAt = new Date(Date.now() + refreshedToken.expires_in * 1000);
            await dao.updateInstagramToken(userId, accountId, refreshedToken.access_token, newExpiresAt);
            accessToken = refreshedToken.access_token;
          } catch (refreshError: any) {
            logger.error('Instagram token refresh failed during publish:', refreshError);
            // Mark account as invalid so user knows to reconnect
            await dao.markInstagramAccountInvalid(userId, accountId, refreshError.message || 'Token refresh failed');
            res.status(401).json({
              code: 'TOKEN_REFRESH_FAILED',
              message: 'Token refresh failed. Please reconnect your account.',
              accountStatus: 'invalid',
            });
            return;
          }
        } else {
          res.status(401).json({ code: 'NO_TOKEN', message: 'No valid token. Please reconnect your account.' });
          return;
        }
      }

      let result;

      if (media.length === 1) {
        // Single media post
        const item = media[0];
        if (item.type === 'VIDEO' || item.type === 'REELS') {
          result = await instagramClient.publishVideo(
            accessToken,
            account.instagramUserId,
            item.url,
            caption || '',
            item.type === 'REELS',
            item.coverUrl
          );
        } else {
          result = await instagramClient.publishImage(
            accessToken,
            account.instagramUserId,
            item.url,
            caption || ''
          );
        }
      } else {
        // Carousel post
        result = await instagramClient.publishCarousel(
          accessToken,
          account.instagramUserId,
          media.map((item: any) => ({
            url: item.url,
            type: item.type === 'VIDEO' ? 'VIDEO' : 'IMAGE',
          })),
          caption || ''
        );
      }

      if (!result.success) {
        res.status(500).json({ code: 'PUBLISH_FAILED', message: result.error || 'Failed to publish' });
        return;
      }

      res.json({
        success: true,
        postId: result.postId,
        permalink: result.permalink,
      });
    } catch (error: any) {
      logger.error('Instagram publish error:', error);
      res.status(500).json({ code: 'PUBLISH_FAILED', message: error.message || 'Failed to publish' });
    }
  });

  // POST /instagram/publish-test - Test publishing permission without actually posting
  router.post('/publish-test', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId } = req.body;

      if (!accountId) {
        res.status(400).json({ code: 'MISSING_ACCOUNT_ID', message: 'accountId is required' });
        return;
      }

      // Verify account
      const account = await dao.getInstagramAccount(accountId);
      if (!account || account.userId !== userId) {
        res.status(403).json({ code: 'ACCOUNT_NOT_FOUND', message: 'Account not found or not owned by user' });
        return;
      }

      if (account.status !== 'active') {
        res.status(400).json({ code: 'ACCOUNT_INACTIVE', message: 'Account is not active' });
        return;
      }

      // Get valid token
      let accessToken = await dao.getValidInstagramToken(userId, accountId);

      if (!accessToken) {
        const tokenData = await dao.getInstagramToken(userId, accountId);
        if (tokenData?.accessToken) {
          try {
            const refreshedToken = await instagramClient.refreshLongLivedToken(tokenData.accessToken);
            const newExpiresAt = new Date(Date.now() + refreshedToken.expires_in * 1000);
            await dao.updateInstagramToken(userId, accountId, refreshedToken.access_token, newExpiresAt);
            accessToken = refreshedToken.access_token;
          } catch (refreshError: any) {
            res.status(401).json({
              code: 'TOKEN_REFRESH_FAILED',
              message: 'Token refresh failed. Please reconnect your account.',
            });
            return;
          }
        } else {
          res.status(401).json({ code: 'NO_TOKEN', message: 'No valid token. Please reconnect your account.' });
          return;
        }
      }

      // Test the publish permission by attempting to create an image container
      // Using a publicly accessible test image URL (must be direct link, no redirects)
      const testImageUrl = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a7/Camponotus_flavomarginatus_ant.jpg/1080px-Camponotus_flavomarginatus_ant.jpg';

      logger.info(`Testing instagram_business_content_publish permission for user ${userId}, account ${accountId}`);

      try {
        // This will fail if the permission is not granted
        const containerId = await instagramClient.createImageContainer(
          accessToken,
          account.instagramUserId,
          testImageUrl,
          'Test caption - this container will not be published',
          false // not a carousel item
        );

        // If we got here, the permission is working
        logger.info(`✅ Publish permission test successful, container created: ${containerId}`);

        // Note: We're NOT publishing the container, just testing permission
        // The container will expire after 24 hours automatically

        res.json({
          success: true,
          message: 'instagram_business_content_publish permission is working correctly',
          containerId: containerId,
          note: 'Container created but NOT published. It will expire automatically.',
        });
      } catch (containerError: any) {
        logger.error('Publish permission test failed:', containerError);

        // Check for specific permission errors
        const errorMessage = containerError.message || '';
        if (errorMessage.includes('permission') || errorMessage.includes('scope') || errorMessage.includes('OAuthException')) {
          res.status(403).json({
            success: false,
            code: 'PERMISSION_DENIED',
            message: 'instagram_business_content_publish permission not granted or app not approved',
            error: errorMessage,
          });
        } else {
          res.status(500).json({
            success: false,
            code: 'CONTAINER_CREATION_FAILED',
            message: 'Failed to create media container',
            error: errorMessage,
          });
        }
      }
    } catch (error: any) {
      logger.error('Instagram publish test error:', error);
      res.status(500).json({ code: 'TEST_FAILED', message: error.message || 'Failed to test publish permission' });
    }
  });

  // POST /instagram/refresh-token - Manually refresh token
  router.post('/refresh-token', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId } = req.body;

      if (!accountId) {
        res.status(400).json({ code: 'MISSING_ACCOUNT_ID', message: 'accountId is required' });
        return;
      }

      const account = await dao.getInstagramAccount(accountId);
      if (!account || account.userId !== userId) {
        res.status(403).json({ code: 'ACCOUNT_NOT_FOUND', message: 'Account not found' });
        return;
      }

      const tokenData = await dao.getInstagramToken(userId, accountId);
      if (!tokenData) {
        res.status(401).json({ code: 'NO_TOKEN', message: 'No token found' });
        return;
      }

      const refreshedToken = await instagramClient.refreshLongLivedToken(tokenData.accessToken);
      const newExpiresAt = new Date(Date.now() + refreshedToken.expires_in * 1000);

      await dao.updateInstagramToken(userId, accountId, refreshedToken.access_token, newExpiresAt);

      res.json({
        success: true,
        expiresAt: newExpiresAt.toISOString(),
      });
    } catch (error: any) {
      logger.error('Instagram token refresh error:', error);
      res.status(500).json({ code: 'REFRESH_FAILED', message: error.message || 'Token refresh failed' });
    }
  });

  // GET /instagram/accounts - List user's Instagram accounts
  router.get('/accounts', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;

      const allAccounts = await dao.getUserInstagramAccounts(userId);
      // Filter out disconnected accounts - only show active accounts to the user
      const accounts = allAccounts.filter(acc => acc.status !== 'disconnected');
      const limits = await dao.getChannelAccountLimits(userId, 'instagram');

      res.json({
        accounts: accounts.map(acc => ({
          accountId: `${acc.userId}_${acc.instagramUserId}`,
          instagramUserId: acc.instagramUserId,
          username: acc.username,
          name: acc.name,
          profilePictureUrl: acc.profilePictureUrl,
          accountType: acc.accountType,
          status: acc.status,
          isPrimary: acc.isPrimary,
          followersCount: acc.followersCount,
          connectedAt: acc.connectedAt,
          lastSyncedAt: acc.lastSyncedAt,
          tokenExpiresAt: acc.tokenExpiresAt,
        })),
        limits: {
          current: limits.current,
          limit: limits.limit,
          canAddMore: limits.canAddMore,
        },
      });
    } catch (error: any) {
      logger.error('Instagram list accounts error:', error);
      res.status(500).json({ code: 'LIST_FAILED', message: 'Failed to list accounts' });
    }
  });

  // POST /instagram/set-primary - Set primary account
  router.post('/set-primary', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId } = req.body;

      if (!accountId) {
        res.status(400).json({ code: 'MISSING_ACCOUNT_ID', message: 'accountId is required' });
        return;
      }

      const account = await dao.getInstagramAccount(accountId);
      if (!account || account.userId !== userId) {
        res.status(403).json({ code: 'ACCOUNT_NOT_FOUND', message: 'Account not found' });
        return;
      }

      await dao.setPrimaryInstagramAccount(userId, accountId);

      res.json({ success: true });
    } catch (error: any) {
      logger.error('Instagram set primary error:', error);
      res.status(500).json({ code: 'SET_PRIMARY_FAILED', message: error.message || 'Failed to set primary account' });
    }
  });

  return router;
}
