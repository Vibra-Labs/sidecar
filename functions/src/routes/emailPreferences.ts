/**
 * Email Preferences Routes
 *
 * Handles email subscription preferences and unsubscribe functionality.
 */

import { Router, Request, Response } from 'express';
import { APP_URL } from '../config/app';
import * as admin from 'firebase-admin';
import { unsubscribeFromSequence, getSequenceState } from '../services/emailSequence';
import { FirestoreDAO } from '../dao/firestore';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import logger from '../utils/logger';
import { generateUnsubscribeToken } from '../utils/unsubscribeToken';

export function createEmailPreferencesRoutes(dao: FirestoreDAO): Router {
  const router = Router();

  /**
   * GET /email-preferences/unsubscribe/:userId/:token
   * Unsubscribe from email sequences
   */
  router.get('/unsubscribe/:userId/:token', async (req: Request, res: Response) => {
    const { userId, token } = req.params;

    try {
      // Verify token: hash of userId + SESSION_KEY (throws if the secret is missing -> 500 below)
      const expectedToken = generateUnsubscribeToken(userId);

      if (token !== expectedToken) {
        return res.status(400).send(`
          <!DOCTYPE html>
          <html>
            <head>
              <title>Invalid Unsubscribe Link</title>
              <style>
                body { font-family: Arial, sans-serif; max-width: 600px; margin: 50px auto; padding: 20px; }
                .error { background: #fee; border: 1px solid #fcc; padding: 20px; border-radius: 8px; }
              </style>
            </head>
            <body>
              <div class="error">
                <h1>Invalid Unsubscribe Link</h1>
                <p>This unsubscribe link is invalid or has expired.</p>
                <p>If you continue to receive unwanted emails, please contact support.</p>
              </div>
            </body>
          </html>
        `);
      }

      // Get current state
      const currentState = await getSequenceState(userId);

      if (!currentState) {
        return res.status(404).send(`
          <!DOCTYPE html>
          <html>
            <head>
              <title>Not Found</title>
              <style>
                body { font-family: Arial, sans-serif; max-width: 600px; margin: 50px auto; padding: 20px; }
                .info { background: #fef; border: 1px solid #ddd; padding: 20px; border-radius: 8px; }
              </style>
            </head>
            <body>
              <div class="info">
                <h1>No Active Email Sequences</h1>
                <p>You don't have any active email sequences to unsubscribe from.</p>
              </div>
            </body>
          </html>
        `);
      }

      if (currentState.unsubscribed) {
        return res.send(`
          <!DOCTYPE html>
          <html>
            <head>
              <title>Already Unsubscribed</title>
              <style>
                body { font-family: Arial, sans-serif; max-width: 600px; margin: 50px auto; padding: 20px; text-align: center; }
                .success { background: #efe; border: 1px solid #cfc; padding: 20px; border-radius: 8px; }
              </style>
            </head>
            <body>
              <div class="success">
                <h1>✓ Already Unsubscribed</h1>
                <p>You have already unsubscribed from these emails.</p>
                <p>You won't receive any more automated emails from us.</p>
              </div>
            </body>
          </html>
        `);
      }

      // Unsubscribe the user
      await unsubscribeFromSequence(userId, 'welcome');

      // Update user notification preferences
      await admin.firestore().collection('users').doc(userId).update({
        'notificationPreferences.welcomeEmails': false,
        'notificationPreferences.unsubscribedAt': admin.firestore.FieldValue.serverTimestamp(),
      });

      return res.send(`
        <!DOCTYPE html>
        <html>
          <head>
            <title>Successfully Unsubscribed</title>
            <style>
              body {
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
                max-width: 600px;
                margin: 50px auto;
                padding: 20px;
                text-align: center;
              }
              .success {
                background: #d4edda;
                border: 1px solid #28a745;
                padding: 40px;
                border-radius: 8px;
              }
              .emoji { font-size: 48px; margin-bottom: 20px; }
              h1 { color: #155724; margin: 0 0 15px 0; }
              p { color: #155724; margin: 10px 0; line-height: 1.6; }
              .note {
                background: white;
                border: 1px solid #ddd;
                padding: 15px;
                margin-top: 20px;
                border-radius: 6px;
                font-size: 14px;
                color: #666;
              }
              a { color: #c2410c; text-decoration: none; }
            </style>
          </head>
          <body>
            <div class="success">
              <div class="emoji">✓</div>
              <h1>Successfully Unsubscribed</h1>
              <p>You have been unsubscribed from automated welcome emails.</p>
              <p>You won't receive any more emails from this sequence.</p>

              <div class="note">
                <strong>Note:</strong> You will still receive important account-related emails,
                such as security alerts and billing notifications. You can manage all email
                preferences in your <a href="${APP_URL}/app/settings">account settings</a>.
              </div>
            </div>
          </body>
        </html>
      `);
    } catch (error) {
      logger.error('[EmailPreferences] Unsubscribe error:', error);
      return res.status(500).send(`
        <!DOCTYPE html>
        <html>
          <head>
            <title>Error</title>
            <style>
              body { font-family: Arial, sans-serif; max-width: 600px; margin: 50px auto; padding: 20px; }
              .error { background: #fee; border: 1px solid #fcc; padding: 20px; border-radius: 8px; }
            </style>
          </head>
          <body>
            <div class="error">
              <h1>Error</h1>
              <p>Sorry, we couldn't process your unsubscribe request. Please try again later.</p>
              <p>If the problem persists, contact support at support@example.com</p>
            </div>
          </body>
        </html>
      `);
    }
  });

  /**
   * GET /email-preferences/status/:userId
   * Get email preference status (requires auth)
   */
  router.get('/status/:userId', requireAuth, async (req: Request, res: Response) => {
    const authReq = req as AuthenticatedRequest;
    const { userId } = req.params;
    const authenticatedUserId = authReq.effectiveUserId || authReq.user.uid;

    // Security: Users can only access their own email preferences
    if (userId !== authenticatedUserId) {
      res.status(403).json({
        success: false,
        error: 'You can only access your own email preferences',
      });
      return;
    }

    try {
      const state = await getSequenceState(userId);
      const userDoc = await admin.firestore().collection('users').doc(userId).get();
      const userData = userDoc.data();

      res.json({
        success: true,
        emailSequence: state ? {
          type: state.sequenceType,
          startedAt: state.startedAt,
          unsubscribed: state.unsubscribed,
          emailsSent: state.emailsSent,
          emailsSkipped: state.emailsSkipped,
        } : null,
        preferences: userData?.notificationPreferences || {},
      });
    } catch (error) {
      logger.error('[EmailPreferences] Status error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to get email preferences',
      });
    }
  });

  /**
   * POST /email-preferences/update/:userId
   * Update email preferences (requires auth)
   */
  router.post('/update/:userId', requireAuth, async (req: Request, res: Response) => {
    const authReq = req as AuthenticatedRequest;
    const { userId } = req.params;
    const authenticatedUserId = authReq.effectiveUserId || authReq.user.uid;

    // Security: Users can only update their own email preferences
    if (userId !== authenticatedUserId) {
      res.status(403).json({
        success: false,
        error: 'You can only update your own email preferences',
      });
      return;
    }

    const { welcomeEmails, digestEmails, alertEmails } = req.body;

    try {
      const updates: Record<string, any> = {};

      if (typeof welcomeEmails === 'boolean') {
        updates['notificationPreferences.welcomeEmails'] = welcomeEmails;

        // If disabling welcome emails, unsubscribe from sequence
        if (!welcomeEmails) {
          await unsubscribeFromSequence(userId, 'welcome');
        }
      }

      if (typeof digestEmails === 'boolean') {
        // emailDigestFrequency is the field the digest schedulers read
        updates['notificationPreferences.emailDigestFrequency'] = digestEmails ? 'weekly' : 'never';
      }

      if (typeof alertEmails === 'boolean') {
        updates['notificationPreferences.emailAlerts'] = alertEmails;
      }

      await admin.firestore().collection('users').doc(userId).update(updates);

      res.json({
        success: true,
        message: 'Email preferences updated successfully',
      });
    } catch (error) {
      logger.error('[EmailPreferences] Update error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to update email preferences',
      });
    }
  });

  return router;
}
