/**
 * User Created Alert Trigger
 *
 * TEMPORARY: Sends Slack notification when a new user is created.
 * Remove this when the Firebase extension is approved.
 */

import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { defineSecret } from 'firebase-functions/params';
import { alertUserCreated } from '../services/slackAlerts';
import logger from '../utils/logger';

const slackAlertWebhookUrl = defineSecret('SLACK_ALERT_WEBHOOK_URL');

/**
 * Triggered when a new user document is created in Firestore
 */
export const onUserCreated = onDocumentCreated({
  document: 'users/{userId}',
  secrets: [slackAlertWebhookUrl],
}, async (event) => {
  const snapshot = event.data;
  if (!snapshot) {
    logger.info('No data associated with the event');
    return;
  }

  const userId = event.params.userId;
  const userData = snapshot.data();

  logger.info(`🎉 New user created: ${userId}`);

  try {
    await alertUserCreated({
      userId,
      email: userData.email,
      displayName: userData.displayName || userData.name,
      createdAt: userData.createdAt?.toDate?.() || new Date(),
      authProvider: userData.provider || userData.authProvider || 'email',
    });

    logger.info(`✅ Slack alert sent for new user: ${userId}`);
  } catch (error) {
    logger.error('Failed to send user created alert:', error);
  }
});
