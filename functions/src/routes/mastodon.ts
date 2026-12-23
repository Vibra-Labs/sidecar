/**
 * Mastodon Routes
 *
 * Handles Mastodon account connection (OAuth), disconnection, and data sync.
 * Unlike other platforms, Mastodon is federated, so we need to handle
 * multiple instances with dynamic OAuth app registration.
 */

import { Router } from 'express';
import { APP_URL } from '../config/app';
import * as crypto from 'crypto';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO, BrandSetChannelType } from '../dao/firestore';
import { MastodonClient, MASTODON_SCOPES } from '../clients/mastodonClient';
import { MastodonOAuthState } from '../types/mastodon';
import logger from '../utils/logger';
import { parsePostsLimit, parseBeforeParam, buildNextCursor } from '../utils/postPagination';

// App name for OAuth registration
const MASTODON_APP_NAME = 'Sidecar Social';
const MASTODON_APP_WEBSITE = APP_URL;

// Generate a random state for CSRF protection
function generateState(): string {
  return crypto.randomBytes(32).toString('base64url');
}

// Create error page HTML for OAuth callbacks
function createErrorPage(title: string, message: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <title>${title}</title>
  <style>
    body { font-family: system-ui, sans-serif; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; background: #f5f5f5; }
    .container { text-align: center; padding: 40px; background: white; border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); max-width: 400px; }
    h1 { color: #e53e3e; margin-bottom: 16px; }
    p { color: #666; margin-bottom: 24px; }
    #status { color: #666; font-size: 14px; }
  </style>
  <script>
    setTimeout(() => {
      if (window.opener) {
        window.opener.postMessage({
          type: 'MASTODON_AUTH_ERROR',
          error: '${title}',
          message: '${message}'
        }, '*');
        setTimeout(() => window.close(), 1500);
      } else {
        document.getElementById('status').textContent = 'Redirecting back to app...';
        setTimeout(() => {
          window.location.href = '/app/dashboard?auth_error=' + encodeURIComponent('${title}: ${message}');
        }, 1500);
      }
    }, 500);
  </script>
</head>
<body>
  <div class="container">
    <h1>${title}</h1>
    <p>${message}</p>
    <p id="status">This window will close automatically...</p>
  </div>
</body>
</html>`;
}

// Create success page HTML
function createSuccessPage(handle: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <title>Connected!</title>
  <style>
    body { font-family: system-ui, sans-serif; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; background: #f5f5f5; }
    .container { text-align: center; padding: 40px; background: white; border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); max-width: 400px; }
    h1 { color: #10b981; margin-bottom: 16px; }
    p { color: #666; margin-bottom: 24px; }
    .handle { font-weight: bold; color: #6366f1; }
    #status { color: #666; font-size: 14px; }
  </style>
  <script>
    setTimeout(() => {
      if (window.opener) {
        window.opener.postMessage({
          type: 'MASTODON_AUTH_SUCCESS',
          account: { handle: '${handle}' }
        }, '*');
        setTimeout(() => window.close(), 1500);
      } else {
        document.getElementById('status').textContent = 'Redirecting to dashboard...';
        setTimeout(() => {
          window.location.href = '/app/dashboard?mastodon_auth=success';
        }, 1500);
      }
    }, 500);
  </script>
</head>
<body>
  <div class="container">
    <h1>Success!</h1>
    <p>Connected <span class="handle">@${handle}</span></p>
    <p id="status">This window will close automatically...</p>
  </div>
</body>
</html>`;
}

export function createMastodonRoutes(dao: FirestoreDAO): Router {
  const router = Router();
  const mastodonClient = new MastodonClient();

  /**
   * POST /mastodon/start
   *
   * Start the OAuth flow for a Mastodon instance.
   * Dynamically registers an app with the instance if needed.
   *
   * Body: { instance: string, redirectUri: string, isPrimary?: boolean }
   */
  router.post('/start', requireAuth, async (req, res): Promise<void> => {
    try {
      const { instance, redirectUri, isPrimary } = req.body;
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      // Validate instance
      if (!instance || typeof instance !== 'string') {
        res.status(400).json({
          code: 'MISSING_INSTANCE',
          message: 'Mastodon instance URL is required',
        });
        return;
      }

      // Check account limits
      const limits = await dao.getChannelAccountLimits(userId, 'mastodon');
      if (!limits.canAddMore) {
        res.status(400).json({
          code: 'ACCOUNT_LIMIT_REACHED',
          message: `You've reached your account limit (${limits.limit}). ${limits.limit === 1 ? 'Upgrade to Premium for multiple accounts.' : ''}`,
        });
        return;
      }

      logger.info(`Starting Mastodon OAuth for user ${userId} on instance: ${instance}`);

      // Register OAuth app with the instance
      let app;
      try {
        app = await mastodonClient.registerApp(
          instance,
          MASTODON_APP_NAME,
          redirectUri,
          MASTODON_SCOPES,
          MASTODON_APP_WEBSITE
        );
        logger.info(`Registered app with ${instance}: ${app.client_id}`);
      } catch (error) {
        logger.error(`Failed to register app with ${instance}:`, error);
        res.status(400).json({
          code: 'INSTANCE_UNREACHABLE',
          message: `Could not connect to ${instance}. Please check the instance URL and try again.`,
        });
        return;
      }

      // Generate state for CSRF protection
      const state = generateState();

      // Save OAuth state with app credentials
      const oauthState: MastodonOAuthState = {
        state,
        uid: userId,
        redirectUri,
        isPrimary: isPrimary === true,
        instance,
        clientId: app.client_id,
        clientSecret: app.client_secret,
        createdAt: new Date(),
      };

      await dao.saveMastodonOAuthState(oauthState);

      // Build authorization URL
      const authorizationUrl = mastodonClient.buildAuthorizationUrl(
        instance,
        app.client_id,
        redirectUri,
        MASTODON_SCOPES,
        state
      );

      res.json({ authorizationUrl });
    } catch (error) {
      logger.error('Mastodon start error:', error);
      res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Failed to start Mastodon authentication',
      });
    }
  });

  /**
   * GET /mastodon/callback
   *
   * OAuth callback handler. Exchanges code for token and saves account.
   */
  router.get('/callback', async (req, res): Promise<void> => {
    try {
      const { code, state, error, error_description } = req.query;

      // Handle OAuth errors
      if (error) {
        logger.error('Mastodon OAuth error:', error, error_description);
        res.send(createErrorPage(
          'Authorization Denied',
          String(error_description) || 'You denied the authorization request.'
        ));
        return;
      }

      if (!code || !state) {
        res.send(createErrorPage(
          'Invalid Request',
          'Missing authorization code or state parameter.'
        ));
        return;
      }

      // Get stored OAuth state
      const oauthState = await dao.getMastodonOAuthState(String(state));
      if (!oauthState) {
        res.send(createErrorPage(
          'Session Expired',
          'Your authorization session has expired. Please try again.'
        ));
        return;
      }

      logger.info(`Mastodon callback for user ${oauthState.uid} on ${oauthState.instance}`);

      // Exchange code for token
      let tokenData;
      try {
        tokenData = await mastodonClient.exchangeCodeForToken(
          oauthState.instance,
          oauthState.clientId,
          oauthState.clientSecret,
          String(code),
          oauthState.redirectUri
        );
      } catch (error) {
        logger.error('Token exchange failed:', error);
        res.send(createErrorPage(
          'Authentication Failed',
          'Failed to complete authentication. Please try again.'
        ));
        return;
      }

      // Verify credentials and get user profile
      let user;
      try {
        user = await mastodonClient.verifyCredentials(
          oauthState.instance,
          tokenData.access_token
        );
      } catch (error) {
        logger.error('Verify credentials failed:', error);
        res.send(createErrorPage(
          'Verification Failed',
          'Could not verify your account. Please try again.'
        ));
        return;
      }

      // Format handle as username@instance
      const instanceDomain = oauthState.instance
        .replace(/^https?:\/\//, '')
        .replace(/\/+$/, '');
      const handle = `${user.username}@${instanceDomain}`;

      // Save account and token
      const accountId = await dao.addMastodonAccount(
        oauthState.uid,
        user.id,
        handle,
        user.display_name || user.username,
        user.avatar,
        oauthState.instance,
        oauthState.isPrimary
      );

      await dao.saveMastodonToken(
        oauthState.uid,
        accountId,
        tokenData.access_token,
        tokenData.scope.split(' '),
        oauthState.instance
      );

      // Clean up OAuth state
      await dao.deleteMastodonOAuthState(String(state));

      logger.info(`Mastodon account connected: ${accountId} (@${handle})`);

      // Return success page
      res.send(createSuccessPage(handle));
    } catch (error) {
      logger.error('Mastodon callback error:', error);
      res.send(createErrorPage(
        'Connection Failed',
        'An unexpected error occurred. Please try again.'
      ));
    }
  });

  /**
   * POST /mastodon/disconnect/:accountId
   *
   * Disconnect a Mastodon account
   */
  router.post('/disconnect/:accountId', requireAuth, async (req, res): Promise<void> => {
    try {
      const { accountId } = req.params;
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      // Verify account belongs to user
      const account = await dao.getMastodonAccount(accountId);
      if (!account || account.userId !== userId) {
        res.status(404).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or access denied',
        });
        return;
      }

      // Remove account and token
      await dao.removeMastodonAccount(userId, accountId);

      // Clean up brand set slot reference if this account was assigned
      try {
        await dao.cleanupBrandSetSlotForDeletedAccount(userId, accountId, 'mastodon' as BrandSetChannelType);
      } catch (cleanupError) {
        logger.warn(`Failed to cleanup brand set slot for Mastodon account ${accountId}:`, cleanupError);
      }

      logger.info(`Mastodon account disconnected: ${accountId}`);

      res.json({ success: true });
    } catch (error) {
      logger.error('Mastodon disconnect error:', error);
      res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Failed to disconnect Mastodon account',
      });
    }
  });

  /**
   * GET /mastodon/accounts
   *
   * List all connected Mastodon accounts for the user
   */
  router.get('/accounts', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      const allAccounts = await dao.getUserMastodonAccounts(userId);
      // Filter out disconnected accounts - only show active accounts to the user
      const accounts = allAccounts.filter(account => account.status !== 'disconnected');
      const limits = await dao.getChannelAccountLimits(userId, 'mastodon');

      res.json({
        accounts: accounts.map(account => ({
          id: `${userId}_${account.mastodonUserId}_${account.instance.replace(/^https?:\/\//, '').replace(/\//g, '_')}`,
          handle: account.handle,
          displayName: account.displayName,
          avatarUrl: account.avatarUrl,
          instance: account.instance,
          status: account.status,
          isPrimary: account.isPrimary,
          channelType: 'mastodon',
          connectedAt: account.connectedAt,
          lastSyncedAt: account.lastSyncedAt,
          followersCount: account.followersCount,
        })),
        limits,
      });
    } catch (error) {
      logger.error('Mastodon accounts list error:', error);
      res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Failed to list Mastodon accounts',
      });
    }
  });

  /**
   * POST /mastodon/sync
   *
   * Sync recent posts from Mastodon
   */
  router.post('/sync', requireAuth, async (req, res): Promise<void> => {
    try {
      const { accountId } = req.body;
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      // Security: Validate and cap sinceDays to prevent DoS via massive API calls
      const rawSinceDays = parseInt(req.body.sinceDays, 10) || 7;
      const sinceDays = Math.min(Math.max(1, rawSinceDays), 90); // Cap between 1 and 90 days

      if (!accountId) {
        res.status(400).json({
          code: 'MISSING_ACCOUNT_ID',
          message: 'accountId is required',
        });
        return;
      }

      // Security: Validate accountId format
      if (typeof accountId !== 'string' || accountId.length > 256 ||
          accountId.includes('..') || accountId.includes('/')) {
        res.status(400).json({
          code: 'INVALID_ACCOUNT_ID',
          message: 'Invalid account ID format',
        });
        return;
      }

      // Get account
      const account = await dao.getMastodonAccount(accountId);
      if (!account || account.userId !== userId) {
        res.status(404).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or access denied',
        });
        return;
      }

      // Get token
      const token = await dao.getMastodonToken(userId, accountId);
      if (!token) {
        res.status(401).json({
          code: 'NO_TOKEN',
          message: 'Account credentials not found. Please reconnect.',
        });
        return;
      }

      // Calculate since date (with validated sinceDays)
      const since = new Date();
      since.setDate(since.getDate() - sinceDays);

      // Fetch posts
      const posts = await mastodonClient.getRecentPosts(
        account.instance,
        token.accessToken,
        account.mastodonUserId,
        since,
        50
      );

      logger.info(`Fetched ${posts.length} posts from Mastodon API for account ${accountId}`);
      posts.forEach((p, i) => logger.debug(`  Post ${i}: id=${p.id}, text=${(p.text || '').substring(0, 30)}`));

      // Deduplicate posts by ID before saving
      const seenIds = new Set<string>();
      const uniquePosts = posts.filter(p => {
        if (seenIds.has(p.id)) {
          logger.debug(`  Duplicate post detected: ${p.id}`);
          return false;
        }
        seenIds.add(p.id);
        return true;
      });
      logger.info(`After dedup: ${uniquePosts.length} unique posts`);

      // Save to Firestore
      const upsertCount = await dao.upsertMastodonPosts(userId, accountId, uniquePosts);

      // Update sync time
      await dao.updateMastodonAccountSyncTime(userId, accountId);

      logger.info(`Synced ${upsertCount} Mastodon posts for account ${accountId}`);

      res.json({
        success: true,
        postsCount: upsertCount,
        syncedAt: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('Mastodon sync error:', error);
      res.status(500).json({
        code: 'SYNC_FAILED',
        message: 'Failed to sync Mastodon posts',
      });
    }
  });

  /**
   * GET /mastodon/posts
   *
   * Get synced posts for a Mastodon account
   */
  router.get('/posts', requireAuth, async (req, res): Promise<void> => {
    try {
      const { accountId, limit = '100', before } = req.query;
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      if (!accountId || typeof accountId !== 'string') {
        res.status(400).json({
          code: 'MISSING_ACCOUNT_ID',
          message: 'accountId query parameter is required',
        });
        return;
      }

      const beforeDate = parseBeforeParam(before);
      if (beforeDate === null) {
        res.status(400).json({
          code: 'INVALID_BEFORE',
          message: 'before must be a valid ISO date string',
        });
        return;
      }

      // Verify account belongs to user
      const account = await dao.getMastodonAccount(accountId);
      if (!account || account.userId !== userId) {
        res.status(404).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or access denied',
        });
        return;
      }

      // Get posts from database
      const parsedLimit = parsePostsLimit(limit, 100); // Cap at 500; page with `before`
      const posts = await dao.getMastodonPosts(accountId, parsedLimit, beforeDate);

      res.json({
        posts: posts.map(post => ({
          id: post.mastodonPostId,
          content: post.content,
          publishedAt: post.publishedAt,
          metrics: post.metrics,
          url: post.url,
          visibility: post.visibility,
          channelType: 'mastodon',
        })),
        count: posts.length,
        nextCursor: buildNextCursor(posts, parsedLimit),
      });
    } catch (error) {
      logger.error('Mastodon get posts error:', error);
      res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Failed to get Mastodon posts',
      });
    }
  });

  /**
   * POST /mastodon/posts/cleanup
   *
   * Remove duplicate Mastodon posts for an account
   */
  router.post('/posts/cleanup', requireAuth, async (req, res): Promise<void> => {
    try {
      const { accountId } = req.body;
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      if (!accountId) {
        res.status(400).json({ code: 'MISSING_ACCOUNT_ID', message: 'accountId is required' });
        return;
      }

      const result = await dao.cleanupDuplicateMastodonPosts(userId, accountId);

      res.json({
        success: true,
        ...result,
      });
    } catch (error) {
      logger.error('Mastodon cleanup error:', error);
      res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Failed to cleanup posts',
      });
    }
  });

  /**
   * PUT /mastodon/accounts/:accountId/primary
   *
   * Set a Mastodon account as primary
   */
  router.put('/accounts/:accountId/primary', requireAuth, async (req, res): Promise<void> => {
    try {
      const { accountId } = req.params;
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      await dao.setPrimaryMastodonAccount(userId, accountId);

      res.json({ success: true });
    } catch (error) {
      logger.error('Set primary error:', error);
      res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Failed to set primary account',
      });
    }
  });

  /**
   * POST /mastodon/publish
   *
   * Publish a post to Mastodon
   */
  router.post('/publish', requireAuth, async (req, res): Promise<void> => {
    try {
      const { accountId, content, visibility = 'public', mediaUrls } = req.body;
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      if (!accountId) {
        res.status(400).json({
          code: 'MISSING_ACCOUNT_ID',
          message: 'accountId is required',
        });
        return;
      }

      if (!content || !content.trim()) {
        res.status(400).json({
          code: 'MISSING_CONTENT',
          message: 'Post content is required',
        });
        return;
      }

      // Get account
      const account = await dao.getMastodonAccount(accountId);
      if (!account || account.userId !== userId) {
        res.status(404).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or access denied',
        });
        return;
      }

      // Get token
      const token = await dao.getMastodonToken(userId, accountId);
      if (!token) {
        res.status(401).json({
          code: 'NO_TOKEN',
          message: 'Account credentials not found. Please reconnect.',
        });
        return;
      }

      // Upload media if provided
      let mediaIds: string[] = [];
      if (mediaUrls && Array.isArray(mediaUrls) && mediaUrls.length > 0) {
        for (const url of mediaUrls.slice(0, 4)) { // Max 4 images
          try {
            const media = await mastodonClient.uploadMedia(
              account.instance,
              token.accessToken,
              url
            );
            mediaIds.push(media.id);
          } catch (mediaError) {
            logger.error('Media upload failed:', mediaError);
            // Continue without this media
          }
        }
      }

      // Post status
      const status = await mastodonClient.postStatus(
        account.instance,
        token.accessToken,
        {
          status: content.trim(),
          visibility: visibility as 'public' | 'unlisted' | 'private' | 'direct',
          mediaIds: mediaIds.length > 0 ? mediaIds : undefined,
        }
      );

      logger.info(`Published Mastodon post: ${status.id} for account ${accountId}`);

      res.json({
        success: true,
        postId: status.id,
        url: status.url,
      });
    } catch (error) {
      logger.error('Mastodon publish error:', error);
      res.status(500).json({
        code: 'PUBLISH_FAILED',
        message: error instanceof Error ? error.message : 'Failed to publish to Mastodon',
      });
    }
  });

  return router;
}
