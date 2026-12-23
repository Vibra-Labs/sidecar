/**
 * Bluesky Routes
 *
 * Handles Bluesky account connection, disconnection, and data sync.
 * Uses app password authentication (simpler than OAuth).
 */

import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO, BrandSetChannelType } from '../dao/firestore';
import { BlueskyClient } from '../clients/blueskyClient';
import { createBlueskyCredentials } from '../clients/channelClientFactory';
import { BlueskySessionTokens } from '../types/channel';
import logger from '../utils/logger';
import { parsePostsLimit, parseBeforeParam, buildNextCursor } from '../utils/postPagination';

export function createBlueskyRoutes(dao: FirestoreDAO): Router {
  const router = Router();
  const blueskyClient = new BlueskyClient();

  /**
   * POST /bluesky/connect
   *
   * Connect a Bluesky account using app password.
   * Bluesky uses app passwords instead of OAuth for API access.
   *
   * Body: { identifier: string, appPassword: string, isPrimary?: boolean }
   */
  router.post('/connect', requireAuth, async (req, res): Promise<void> => {
    try {
      const { identifier, appPassword, isPrimary } = req.body;
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      // Validate input
      if (!identifier || !appPassword) {
        res.status(400).json({
          code: 'MISSING_CREDENTIALS',
          message: 'Both identifier (handle or email) and appPassword are required',
        });
        return;
      }

      // Check account limits
      const limits = await dao.getChannelAccountLimits(userId, 'bluesky');
      if (!limits.canAddMore) {
        res.status(400).json({
          code: 'ACCOUNT_LIMIT_REACHED',
          message: `You've reached your account limit (${limits.limit}). ${limits.limit === 1 ? 'Upgrade to Premium for multiple accounts.' : ''}`,
        });
        return;
      }

      // Create session with Bluesky
      logger.info(`Connecting Bluesky account for user ${userId}: ${identifier}`);
      let session;
      try {
        session = await blueskyClient.createSession(identifier, appPassword);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Bluesky auth failed:', errorMessage);

        if (errorMessage.includes('INVALID_CREDENTIALS')) {
          res.status(401).json({
            code: 'INVALID_CREDENTIALS',
            message: 'Invalid handle or app password. Make sure you are using an App Password from Settings > Privacy and Security > App Passwords.',
          });
          return;
        }

        res.status(400).json({
          code: 'AUTH_FAILED',
          message: 'Failed to authenticate with Bluesky. Please check your credentials.',
        });
        return;
      }

      // Get user profile
      const credentials = createBlueskyCredentials(identifier, {
        did: session.did,
        accessJwt: session.accessJwt,
        refreshJwt: session.refreshJwt,
      });
      const profile = await blueskyClient.getMe(credentials);

      // Save account to Firestore
      const accountId = await dao.addBlueskyAccount(userId, {
        did: session.did,
        handle: profile.handle,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
      }, {
        appPassword,
        accessJwt: session.accessJwt,
        refreshJwt: session.refreshJwt,
      }, {
        isPrimary: isPrimary === true,
      });

      logger.info(`Bluesky account connected: ${accountId} (@${profile.handle})`);

      res.json({
        success: true,
        account: {
          id: accountId,
          handle: profile.handle,
          displayName: profile.displayName,
          avatarUrl: profile.avatarUrl,
          channelType: 'bluesky',
        },
      });
    } catch (error) {
      logger.error('Bluesky connect error:', error);
      res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Failed to connect Bluesky account',
      });
    }
  });

  /**
   * POST /bluesky/disconnect/:accountId
   *
   * Disconnect a Bluesky account
   */
  router.post('/disconnect/:accountId', requireAuth, async (req, res): Promise<void> => {
    try {
      const { accountId } = req.params;
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      // Verify account belongs to user
      const account = await dao.getBlueskyAccount(accountId);
      if (!account || account.userId !== userId) {
        res.status(404).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or access denied',
        });
        return;
      }

      // Remove account
      await dao.removeBlueskyAccount(userId, accountId);

      // Clean up brand set slot reference if this account was assigned
      try {
        await dao.cleanupBrandSetSlotForDeletedAccount(userId, accountId, 'bluesky' as BrandSetChannelType);
      } catch (cleanupError) {
        logger.warn(`Failed to cleanup brand set slot for Bluesky account ${accountId}:`, cleanupError);
      }

      logger.info(`Bluesky account disconnected: ${accountId}`);

      res.json({ success: true });
    } catch (error) {
      logger.error('Bluesky disconnect error:', error);
      res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Failed to disconnect Bluesky account',
      });
    }
  });

  /**
   * GET /bluesky/accounts
   *
   * List all connected Bluesky accounts for the user
   */
  router.get('/accounts', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      const allAccounts = await dao.getUserBlueskyAccounts(userId);
      // Filter out disconnected accounts - only show active accounts to the user
      const accounts = allAccounts.filter(account => account.status !== 'disconnected');
      const limits = await dao.getChannelAccountLimits(userId, 'bluesky');

      res.json({
        accounts: accounts.map(account => ({
          id: `${userId}_${account.blueskyDid}`,
          handle: account.handle,
          displayName: account.displayName,
          avatarUrl: account.avatarUrl,
          status: account.status,
          isPrimary: account.isPrimary,
          channelType: 'bluesky',
          connectedAt: account.connectedAt,
          lastSyncedAt: account.lastSyncedAt,
          followersCount: account.followersCount,
        })),
        limits,
      });
    } catch (error) {
      logger.error('Bluesky accounts list error:', error);
      res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Failed to list Bluesky accounts',
      });
    }
  });

  /**
   * POST /bluesky/sync
   *
   * Sync recent posts from Bluesky
   */
  router.post('/sync', requireAuth, async (req, res): Promise<void> => {
    try {
      const { accountId, sinceDays = 7 } = req.body;
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      if (!accountId) {
        res.status(400).json({
          code: 'MISSING_ACCOUNT_ID',
          message: 'accountId is required',
        });
        return;
      }

      // Get account and token
      const account = await dao.getBlueskyAccount(accountId);
      if (!account || account.userId !== userId) {
        res.status(404).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or access denied',
        });
        return;
      }

      // Get stored credentials
      const storedToken = await dao.getBlueskyToken(userId, accountId);
      if (!storedToken || !storedToken.accessJwt) {
        res.status(401).json({
          code: 'NO_TOKEN',
          message: 'Account credentials not found. Please reconnect.',
        });
        return;
      }

      // Create credentials with all available auth methods
      const credentials = createBlueskyCredentials(account.handle, {
        did: account.blueskyDid,
        accessJwt: storedToken.accessJwt,
        refreshJwt: storedToken.refreshJwt,
        appPassword: storedToken.appPassword, // Needed for re-auth if session expires
        onSessionUpdate: (tokens: BlueskySessionTokens) => dao.updateBlueskySession(userId, accountId, tokens),
      });

      // Calculate since date
      const since = new Date();
      since.setDate(since.getDate() - sinceDays);

      // Fetch posts
      const posts = await blueskyClient.getRecentPosts(credentials, since, 50);

      // Save to Firestore
      const upsertCount = await dao.upsertBlueskyPosts(userId, accountId, posts);

      // Update sync time
      await dao.updateBlueskyAccountSyncTime(userId, accountId);

      logger.info(`Synced ${upsertCount} Bluesky posts for account ${accountId}`);

      res.json({
        success: true,
        postsCount: upsertCount,
        syncedAt: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('Bluesky sync error:', error);
      res.status(500).json({
        code: 'SYNC_FAILED',
        message: 'Failed to sync Bluesky posts',
      });
    }
  });

  /**
   * GET /bluesky/posts
   *
   * Get synced posts for a Bluesky account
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
      const account = await dao.getBlueskyAccount(accountId);
      if (!account || account.userId !== userId) {
        res.status(404).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or access denied',
        });
        return;
      }

      // Get posts from database
      const parsedLimit = parsePostsLimit(limit, 100); // Cap at 500; page with `before`
      const posts = await dao.getBlueskyPosts(accountId, parsedLimit, beforeDate);

      res.json({
        posts: posts.map(post => ({
          id: post.blueskyPostUri || post.id,
          text: post.text || '',
          publishedAt: post.publishedAt,
          metrics: post.metrics,
          url: post.url,
          channelType: 'bluesky',
        })),
        count: posts.length,
        nextCursor: buildNextCursor(posts, parsedLimit),
      });
    } catch (error) {
      logger.error('Bluesky get posts error:', error);
      res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Failed to get Bluesky posts',
      });
    }
  });

  /**
   * PUT /bluesky/accounts/:accountId/primary
   *
   * Set a Bluesky account as primary
   */
  router.put('/accounts/:accountId/primary', requireAuth, async (req, res): Promise<void> => {
    try {
      const { accountId } = req.params;
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      await dao.setPrimaryBlueskyAccount(userId, accountId);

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
   * POST /bluesky/test-connection
   *
   * Test Bluesky credentials without saving
   */
  router.post('/test-connection', requireAuth, async (req, res): Promise<void> => {
    try {
      const { identifier, appPassword } = req.body;

      if (!identifier || !appPassword) {
        res.status(400).json({
          code: 'MISSING_CREDENTIALS',
          message: 'Both identifier and appPassword are required',
        });
        return;
      }

      // Try to create a session
      const session = await blueskyClient.createSession(identifier, appPassword);

      // Get profile
      const credentials = createBlueskyCredentials(identifier, {
        did: session.did,
        accessJwt: session.accessJwt,
        refreshJwt: session.refreshJwt,
      });
      const profile = await blueskyClient.getMe(credentials);

      res.json({
        success: true,
        profile: {
          did: session.did,
          handle: profile.handle,
          displayName: profile.displayName,
          avatarUrl: profile.avatarUrl,
        },
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';

      if (errorMessage.includes('INVALID_CREDENTIALS')) {
        res.status(401).json({
          success: false,
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid credentials',
        });
        return;
      }

      res.status(400).json({
        success: false,
        code: 'CONNECTION_FAILED',
        message: 'Failed to connect to Bluesky',
      });
    }
  });

  return router;
}
