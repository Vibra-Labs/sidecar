import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO, BrandSetChannelType } from '../dao/firestore';
import { ThreadsAPIClient } from '../clients/threadsClient';
import { deleteThreadsProfilePicture } from '../utils/imageStorage';
import logger from '../utils/logger';

export function createAccountsRoutes(dao: FirestoreDAO): Router {
  const router = Router();
  const threadsClient = new ThreadsAPIClient();

  // GET /accounts
  router.get('/', requireAuth, async (req, res) => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;

      const allAccounts = await dao.getUserThreadsAccounts(userId);
      // Filter out disconnected accounts - only show active accounts to the user
      const accounts = allAccounts.filter(account => account.status !== 'disconnected');
      const limits = await dao.getAccountLimits(userId);

      if (authReq.isImpersonating) {
        logger.info(`GET /accounts: Admin ${authReq.user.uid} viewing ${accounts.length} accounts for user ${userId} (${allAccounts.length - accounts.length} disconnected filtered out)`);
      } else {
        logger.info(`GET /accounts: Found ${accounts.length} accounts for user ${userId} (${allAccounts.length - accounts.length} disconnected filtered out)`);
      }

      // Remove sensitive information before sending to client
      const safeAccounts = accounts.map(account => ({
        accountId: `${account.userId}_${account.threadsUserId}`,
        threadsUserId: account.threadsUserId,
        handle: account.handle,
        displayName: account.displayName,
        avatarUrl: account.avatarUrl,
        status: account.status,
        needsReauth: account.needsReauth === true,
        statusReason: account.statusReason || null,
        isPrimary: account.isPrimary,
        connectedAt: account.connectedAt?.toISOString?.() || null,
        lastSyncedAt: account.lastSyncedAt?.toISOString?.() || null,
        tokenExpiresAt: account.tokenExpiresAt?.toISOString?.() || null,
        createdAt: account.createdAt?.toISOString?.() || null,
        updatedAt: account.updatedAt?.toISOString?.() || null,
      }));

      res.json({
        accounts: safeAccounts,
        limits: {
          current: limits.current,
          max: limits.limit,
          canAddMore: limits.canAddMore
        }
      });
    } catch (error) {
      logger.error('Get accounts error:', error);
      res.status(500).json({ code: 'FETCH_FAILED', message: 'Failed to fetch accounts' });
    }
  });

  // PUT /accounts/:accountId/primary - Set account as primary
  router.put('/:accountId/primary', requireAuth, async (req, res) => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId } = req.params;

      if (!accountId) {
        res.status(400).json({ code: 'MISSING_ACCOUNT_ID', message: 'Account ID is required' });
        return;
      }

      // Verify account belongs to user and is active
      const account = await dao.getThreadsAccount(accountId);
      if (!account || account.userId !== userId) {
        res.status(403).json({ code: 'ACCOUNT_NOT_FOUND', message: 'Account not found or not owned by user' });
        return;
      }

      if (account.status !== 'active') {
        res.status(400).json({ code: 'ACCOUNT_INACTIVE', message: 'Cannot set inactive account as primary' });
        return;
      }

      await dao.setPrimaryThreadsAccount(userId, accountId);

      logger.info(`Set primary account: ${accountId} for user ${userId}`);
      res.json({ success: true, message: 'Primary account updated successfully' });
    } catch (error) {
      logger.error('Set primary account error:', error);
      res.status(500).json({ code: 'SET_PRIMARY_FAILED', message: 'Failed to set primary account' });
    }
  });

  // DELETE /accounts/:accountId
  router.delete('/:accountId', requireAuth, async (req, res) => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId } = req.params;

      if (!accountId) {
        res.status(400).json({ code: 'MISSING_ACCOUNT_ID', message: 'Account ID is required' });
        return;
      }

      // Get account info before deletion for cleanup
      const account = await dao.getThreadsAccount(accountId);

      await dao.removeThreadsAccount(userId, accountId);

      // Clean up brand set slot reference if this account was assigned
      try {
        await dao.cleanupBrandSetSlotForDeletedAccount(userId, accountId, 'threads' as BrandSetChannelType);
      } catch (error) {
        logger.warn(`Failed to cleanup brand set slot for account ${accountId}:`, error);
        // Don't fail the request if brand set cleanup fails
      }

      // Clean up profile picture from storage if account was found
      if (account) {
        try {
          await deleteThreadsProfilePicture(userId, account.threadsUserId);
          logger.info(`Profile picture deleted for account: ${accountId}`);
        } catch (error) {
          logger.warn(`Failed to delete profile picture for account ${accountId}:`, error);
          // Don't fail the request if picture deletion fails
        }
      }

      logger.info(`Account disconnected: ${accountId} for user ${userId}`);
      res.json({ success: true, message: 'Threads account disconnected successfully' });
    } catch (error) {
      logger.error('Delete account error:', error);
      if (error.message.includes('Account not found')) {
        res.status(404).json({ code: 'ACCOUNT_NOT_FOUND', message: error.message });
      } else {
        res.status(500).json({ code: 'DELETE_FAILED', message: 'Failed to disconnect account' });
      }
    }
  });

  // GET /accounts/:accountId/permissions
  router.get('/:accountId/permissions', requireAuth, async (req, res) => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId } = req.params;

      if (!accountId) {
        res.status(400).json({ code: 'MISSING_ACCOUNT_ID', message: 'Account ID is required' });
        return;
      }

      // Verify account belongs to user
      const account = await dao.getThreadsAccount(accountId);
      if (!account || account.userId !== userId) {
        res.status(403).json({ code: 'ACCOUNT_NOT_FOUND', message: 'Account not found or not owned by user' });
        return;
      }

      // Get access token
      const accessToken = await dao.getValidTokenForAccount(userId, accountId);
      if (!accessToken) {
        res.status(401).json({ code: 'TOKEN_EXPIRED', message: 'Access token expired, re-authorization required' });
        return;
      }

      // Test various permissions
      const permissions = {
        threads_basic: true, // Assume basic is always granted if we have a token
        threads_content_publish: true, // Assume publish is granted if user connected
        threads_manage_insights: false
      };

      // Test insights permission
      try {
        permissions.threads_manage_insights = await threadsClient.validateInsightsPermission(
          accessToken, 
          account.threadsUserId
        );
      } catch (error) {
        logger.warn('Failed to validate insights permission:', error);
        permissions.threads_manage_insights = false;
      }

      logger.info(`Permissions check for account ${accountId}:`, permissions);

      res.json({
        accountId,
        permissions,
        canGetMetrics: permissions.threads_manage_insights
      });

    } catch (error) {
      logger.error('Permissions check error:', error);
      res.status(500).json({ code: 'PERMISSION_CHECK_FAILED', message: 'Failed to check account permissions' });
    }
  });

  return router;
}
