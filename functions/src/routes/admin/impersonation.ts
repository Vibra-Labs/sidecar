/**
 * Admin Impersonation Routes
 *
 * Handles admin impersonation sessions for debugging and support.
 * All routes require admin authentication.
 */

import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../../middleware/auth';
import { FirestoreDAO } from '../../dao/firestore';
import { adminRateLimit } from '../../middleware/rateLimiter';
import logger from '../../utils/logger';

/**
 * Create impersonation routes with admin middleware
 */
export function createImpersonationRoutes(
  dao: FirestoreDAO,
  requireAdmin: (req: any, res: any, next: any) => Promise<void>
): Router {
  const router = Router();

  // POST / - Create impersonation session
  router.post('/', adminRateLimit, requireAuth, requireAdmin, async (req, res): Promise<void> => {
    try {
      const adminUser = (req as AuthenticatedRequest).user;
      const { targetUserId, reason } = req.body;

      if (!targetUserId || typeof targetUserId !== 'string') {
        res.status(400).json({ code: 'INVALID_REQUEST', message: 'targetUserId required' });
        return;
      }

      // Verify target user exists via DAO
      const targetUserProfile = await dao.getUserProfile(targetUserId);
      if (!targetUserProfile) {
        res.status(404).json({ code: 'USER_NOT_FOUND', message: 'Target user not found' });
        return;
      }

      // Create audit log via DAO
      await dao.addAdminAuditLog({
        action: 'IMPERSONATION_START',
        adminUserId: adminUser?.uid,
        adminEmail: adminUser?.email,
        targetUserId: targetUserId,
        targetEmail: targetUserProfile.email,
        reason: reason || 'Testing AI content generation',
        timestamp: new Date(),
        ipAddress: req.ip || req.connection.remoteAddress
      });

      // Create temporary impersonation token (expires in 1 hour) via DAO
      const sessionId = await dao.createImpersonationSession({
        adminUserId: adminUser?.uid || '',
        targetUserId: targetUserId,
        reason: reason || 'Testing AI content generation',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1 hour
        active: true
      });

      res.json({
        sessionId: sessionId,
        targetUserId: targetUserId,
        targetEmail: targetUserProfile.email,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        message: 'Impersonation session created. Use this sessionId to make requests as the target user.'
      });
    } catch (error: unknown) {
      logger.error('Error creating impersonation session', error as Error);
      res.status(500).json({
        code: 'IMPERSONATION_ERROR',
        message: 'Failed to create impersonation session',
        error: (error as Error).message
      });
    }
  });

  // DELETE /:sessionId - End impersonation session
  router.delete('/:sessionId', adminRateLimit, requireAuth, requireAdmin, async (req, res): Promise<void> => {
    try {
      const { sessionId } = req.params;
      const adminUser = (req as AuthenticatedRequest).user;

      // Get session via DAO
      const sessionData = await dao.getImpersonationSession(sessionId);

      if (!sessionData) {
        res.status(404).json({ code: 'SESSION_NOT_FOUND', message: 'Impersonation session not found' });
        return;
      }

      // Verify this session belongs to the current admin
      if (sessionData.adminUserId !== adminUser?.uid) {
        res.status(403).json({ code: 'FORBIDDEN', message: 'Cannot end another admin\'s session' });
        return;
      }

      // Deactivate session via DAO
      await dao.endImpersonationSession(sessionId);

      // Log session end via DAO
      await dao.addAdminAuditLog({
        action: 'IMPERSONATION_END',
        adminUserId: adminUser?.uid,
        adminEmail: adminUser?.email,
        targetUserId: sessionData.targetUserId,
        sessionId: sessionId,
        timestamp: new Date()
      });

      res.json({ message: 'Impersonation session ended successfully' });
    } catch (error: unknown) {
      logger.error('Error ending impersonation session', error as Error);
      res.status(500).json({
        code: 'END_SESSION_ERROR',
        message: 'Failed to end impersonation session',
        error: (error as Error).message
      });
    }
  });

  // GET /active - Get active impersonation sessions
  router.get('/active', adminRateLimit, requireAuth, requireAdmin, async (req, res): Promise<void> => {
    try {
      const adminUser = (req as AuthenticatedRequest).user;

      // Get active sessions via DAO
      const activeSessions = await dao.getActiveImpersonationSessions(adminUser?.uid || '');

      const sessions = await Promise.all(activeSessions.map(async (session) => {
        // Get target user info via DAO
        let targetEmail = 'Unknown';
        try {
          const email = await dao.getUserEmail(session.targetUserId);
          if (email) {
            targetEmail = email;
          }
        } catch (error) {
          logger.warn('Error fetching target user', { targetUserId: session.targetUserId });
        }

        return {
          sessionId: session.id,
          targetUserId: session.targetUserId,
          targetEmail: targetEmail,
          createdAt: session.createdAt instanceof Date ? session.createdAt.toISOString() : null,
          expiresAt: session.expiresAt instanceof Date ? session.expiresAt.toISOString() : null
        };
      }));

      res.json({ sessions });
    } catch (error: unknown) {
      logger.error('Error fetching active sessions', error as Error);
      res.status(500).json({
        code: 'FETCH_SESSIONS_ERROR',
        message: 'Failed to fetch active sessions',
        error: (error as Error).message
      });
    }
  });

  return router;
}
