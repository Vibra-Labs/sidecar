/**
 * Notifications API Routes
 *
 * Handles notification preferences and notification CRUD operations.
 */

import { Router, Request, Response } from 'express';
import { FirestoreDAO } from '../dao/firestore';
import logger from '../utils/logger';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import {
  getNotificationPreferences,
  updateNotificationPreferences,
  getNotifications,
  markNotificationsRead,
  deleteNotification,
  clearAllNotifications,
  storeFcmToken,
  removeFcmToken,
  NotificationPreferences,
} from '../services/notificationService';

export function createNotificationsRoutes(dao: FirestoreDAO): Router {
  const router = Router();

  // Every route acts on the logged-in user (or the impersonated user for admins).
  // A userId sent by the client is ignored.
  router.use(requireAuth);
  const getUserId = (req: Request): string => {
    const authReq = req as AuthenticatedRequest;
    return authReq.effectiveUserId || authReq.user.uid;
  };

  /**
   * GET /notifications/preferences
   * Get user's notification preferences
   */
  router.get('/preferences', async (req: Request, res: Response) => {
    try {
      const userId = getUserId(req);

      const preferences = await getNotificationPreferences(userId);
      return res.json({ preferences });
    } catch (error) {
      logger.error('[Notifications] Error getting preferences:', error);
      return res.status(500).json({ error: 'Failed to get preferences' });
    }
  });

  /**
   * PUT /notifications/preferences
   * Update user's notification preferences
   */
  router.put('/preferences', async (req: Request, res: Response) => {
    try {
      const userId = getUserId(req);
      const { preferences } = req.body as { preferences: Partial<NotificationPreferences> };

      await updateNotificationPreferences(userId, preferences);
      return res.json({ success: true });
    } catch (error) {
      logger.error('[Notifications] Error updating preferences:', error);
      return res.status(500).json({ error: 'Failed to update preferences' });
    }
  });

  /**
   * GET /notifications
   * Get user's notifications
   */
  router.get('/', async (req: Request, res: Response) => {
    try {
      const userId = getUserId(req);
      const limit = parseInt(req.query.limit as string) || 50;
      const unreadOnly = req.query.unreadOnly === 'true';

      const notifications = await getNotifications(userId, limit, unreadOnly);
      return res.json({ notifications });
    } catch (error) {
      logger.error('[Notifications] Error getting notifications:', error);
      return res.status(500).json({ error: 'Failed to get notifications' });
    }
  });

  /**
   * POST /notifications/read
   * Mark notifications as read
   */
  router.post('/read', async (req: Request, res: Response) => {
    try {
      const userId = getUserId(req);
      const { notificationIds } = req.body as { notificationIds: string[] };

      if (!notificationIds || notificationIds.length === 0) {
        return res.status(400).json({ error: 'notificationIds is required' });
      }

      await markNotificationsRead(userId, notificationIds);
      return res.json({ success: true });
    } catch (error) {
      logger.error('[Notifications] Error marking read:', error);
      return res.status(500).json({ error: 'Failed to mark as read' });
    }
  });

  /**
   * DELETE /notifications/:notificationId
   * Delete a single notification
   */
  router.delete('/:notificationId', async (req: Request, res: Response) => {
    try {
      const userId = getUserId(req);
      const { notificationId } = req.params;

      await deleteNotification(userId, notificationId);
      return res.json({ success: true });
    } catch (error) {
      logger.error('[Notifications] Error deleting notification:', error);
      return res.status(500).json({ error: 'Failed to delete notification' });
    }
  });

  /**
   * DELETE /notifications
   * Clear all notifications
   */
  router.delete('/', async (req: Request, res: Response) => {
    try {
      const userId = getUserId(req);

      await clearAllNotifications(userId);
      return res.json({ success: true });
    } catch (error) {
      logger.error('[Notifications] Error clearing notifications:', error);
      return res.status(500).json({ error: 'Failed to clear notifications' });
    }
  });

  /**
   * POST /notifications/fcm/register
   * Register FCM token for push notifications
   */
  router.post('/fcm/register', async (req: Request, res: Response) => {
    try {
      const userId = getUserId(req);
      const { token, deviceInfo } = req.body as {
        token: string;
        deviceInfo?: { platform?: string; browser?: string };
      };

      if (!token) {
        return res.status(400).json({ error: 'token is required' });
      }

      await storeFcmToken(userId, token, deviceInfo);
      return res.json({ success: true });
    } catch (error) {
      logger.error('[Notifications] Error registering FCM token:', error);
      return res.status(500).json({ error: 'Failed to register token' });
    }
  });

  /**
   * POST /notifications/fcm/unregister
   * Unregister FCM token
   */
  router.post('/fcm/unregister', async (req: Request, res: Response) => {
    try {
      const userId = getUserId(req);
      const { token } = req.body as { token: string };

      if (!token) {
        return res.status(400).json({ error: 'token is required' });
      }

      await removeFcmToken(userId, token);
      return res.json({ success: true });
    } catch (error) {
      logger.error('[Notifications] Error unregistering FCM token:', error);
      return res.status(500).json({ error: 'Failed to unregister token' });
    }
  });

  return router;
}
