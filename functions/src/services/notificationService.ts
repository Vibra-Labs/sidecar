/**
 * Notification Service
 *
 * Central service for managing user notifications across all channels:
 * - In-app notifications (stored in Firestore)
 * - Email notifications (via emailService)
 * - Push notifications (via FCM)
 *
 * Respects user preferences for each notification type.
 */

import * as admin from 'firebase-admin';
import {
  sendWelcomeEmail,
  sendWeeklyDigest,
  sendMilestoneAlert,
  sendAccountAlert,
  sendPostFailureAlert,
} from './emailService';
import logger from '../utils/logger';

// Lazy initialization to avoid calling firestore() before initializeApp()
const getDb = () => admin.firestore();

// Notification types matching frontend preferences
export type NotificationType =
  | 'postPublished'
  | 'scheduledReminders'
  | 'engagementMilestones'
  | 'accountIssues';

export interface NotificationPreferences {
  // In-app notification preferences
  postPublished: boolean;
  scheduledReminders: boolean;
  engagementMilestones: boolean;
  accountIssues: boolean;
  // Email preferences
  emailDigestFrequency: 'never' | 'daily' | 'weekly';
  emailAlerts: boolean;
  emailMilestones: boolean;
  marketingEmails?: boolean; // Optional product updates and tips
  // Push notification preferences
  pushEnabled: boolean;
  // Timestamps
  lastDigestSent?: admin.firestore.Timestamp;
  unsubscribeToken?: string;
}

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  data?: Record<string, unknown>;
  read: boolean;
  timestamp: admin.firestore.Timestamp;
}

// Default preferences for new users who HAVE explicitly opted in
export const DEFAULT_PREFERENCES: NotificationPreferences = {
  postPublished: true,
  scheduledReminders: true,
  engagementMilestones: true,
  accountIssues: true,
  emailDigestFrequency: 'weekly',
  emailAlerts: true,
  emailMilestones: true,
  pushEnabled: false,
};

// Preferences for users who HAVEN'T been asked yet (no consent = no emails)
export const NO_CONSENT_PREFERENCES: NotificationPreferences = {
  postPublished: true,
  scheduledReminders: true,
  engagementMilestones: true,
  accountIssues: true,
  emailDigestFrequency: 'never',  // No emails without consent
  emailAlerts: false,              // No emails without consent
  emailMilestones: false,          // No emails without consent
  marketingEmails: false,          // No marketing without consent
  pushEnabled: false,
};

/**
 * Get notification preferences for a user
 * Reads from user document's notificationPreferences field (new approach)
 * Falls back to subcollection for backwards compatibility
 *
 * IMPORTANT: Users who haven't explicitly consented get NO emails.
 * This ensures GDPR/CAN-SPAM compliance.
 */
export async function getNotificationPreferences(
  userId: string
): Promise<NotificationPreferences> {
  // First, try to read from user document (new approach)
  const userDoc = await getDb().collection('users').doc(userId).get();

  if (userDoc.exists) {
    const userData = userDoc.data();

    // Check if user has notificationPreferences in their document
    if (userData?.notificationPreferences) {
      // Fields the user never set fall back to "no emails", never to opted-in defaults
      return {
        ...NO_CONSENT_PREFERENCES,
        ...userData.notificationPreferences,
      } as NotificationPreferences;
    }

    // If user hasn't been asked about email preferences, DON'T send any emails
    // This protects existing users who registered before the opt-in feature
    if (userData?.emailNotificationsAsked === undefined || userData?.emailNotificationsAsked === false) {
      logger.info(`[NotificationService] User ${userId} hasn't consented to emails - using no-consent defaults`);
      return NO_CONSENT_PREFERENCES;
    }
  }

  // Fallback: Check legacy subcollection for backwards compatibility
  const legacyDoc = await getDb()
    .collection('users')
    .doc(userId)
    .collection('settings')
    .doc('notifications')
    .get();

  if (legacyDoc.exists) {
    return {
      ...DEFAULT_PREFERENCES,
      ...legacyDoc.data(),
    } as NotificationPreferences;
  }

  // No preferences found anywhere - don't send emails without consent
  return NO_CONSENT_PREFERENCES;
}

/**
 * Update notification preferences for a user
 * Stores in user document's notificationPreferences field (new approach)
 */
export async function updateNotificationPreferences(
  userId: string,
  preferences: Partial<NotificationPreferences>
): Promise<void> {
  // Merge so only the given fields change; other saved choices are kept
  await getDb()
    .collection('users')
    .doc(userId)
    .set({
      emailNotificationsAsked: true,
      notificationPreferences: {
        ...preferences,
        updatedAt: admin.firestore.Timestamp.now(),
      },
    }, { merge: true });

  logger.info(`[NotificationService] Updated preferences for user ${userId}`);
}

/**
 * Create an in-app notification
 */
export async function createNotification(
  userId: string,
  type: NotificationType,
  title: string,
  message: string,
  data?: Record<string, unknown>
): Promise<string | null> {
  // Check user preferences
  const prefs = await getNotificationPreferences(userId);
  if (!prefs[type]) {
    logger.info(`[NotificationService] Notification type ${type} disabled for user ${userId}`);
    return null;
  }

  const notification: Omit<Notification, 'id'> = {
    type,
    title,
    message,
    data,
    read: false,
    timestamp: admin.firestore.Timestamp.now(),
  };

  const docRef = await getDb()
    .collection('users')
    .doc(userId)
    .collection('notifications')
    .add(notification);

  logger.info(`[NotificationService] Created notification ${docRef.id} for user ${userId}`);

  // Send push notification if enabled
  if (prefs.pushEnabled) {
    await sendPushNotification(userId, title, message, data);
  }

  return docRef.id;
}

/**
 * Get notifications for a user
 */
export async function getNotifications(
  userId: string,
  limit = 50,
  unreadOnly = false
): Promise<Notification[]> {
  let query = getDb()
    .collection('users')
    .doc(userId)
    .collection('notifications')
    .orderBy('timestamp', 'desc')
    .limit(limit);

  if (unreadOnly) {
    query = query.where('read', '==', false);
  }

  const snapshot = await query.get();

  return snapshot.docs.map(doc => ({
    id: doc.id,
    ...doc.data(),
  })) as Notification[];
}

/**
 * Mark notifications as read
 */
export async function markNotificationsRead(
  userId: string,
  notificationIds: string[]
): Promise<void> {
  const batch = getDb().batch();

  for (const id of notificationIds) {
    const ref = getDb()
      .collection('users')
      .doc(userId)
      .collection('notifications')
      .doc(id);
    batch.update(ref, { read: true });
  }

  await batch.commit();
  logger.info(`[NotificationService] Marked ${notificationIds.length} notifications as read`);
}

/**
 * Delete a notification
 */
export async function deleteNotification(
  userId: string,
  notificationId: string
): Promise<void> {
  await getDb()
    .collection('users')
    .doc(userId)
    .collection('notifications')
    .doc(notificationId)
    .delete();
}

/**
 * Clear all notifications for a user
 */
export async function clearAllNotifications(userId: string): Promise<void> {
  const snapshot = await getDb()
    .collection('users')
    .doc(userId)
    .collection('notifications')
    .get();

  const batch = getDb().batch();
  snapshot.docs.forEach(doc => batch.delete(doc.ref));
  await batch.commit();

  logger.info(`[NotificationService] Cleared all notifications for user ${userId}`);
}

/**
 * Store FCM token for a user device
 */
export async function storeFcmToken(
  userId: string,
  token: string,
  deviceInfo?: { platform?: string; browser?: string }
): Promise<void> {
  await getDb()
    .collection('users')
    .doc(userId)
    .collection('fcmTokens')
    .doc(token)
    .set({
      token,
      deviceInfo,
      createdAt: admin.firestore.Timestamp.now(),
      lastUsed: admin.firestore.Timestamp.now(),
    });

  logger.info(`[NotificationService] Stored FCM token for user ${userId}`);
}

/**
 * Remove FCM token
 */
export async function removeFcmToken(
  userId: string,
  token: string
): Promise<void> {
  await getDb()
    .collection('users')
    .doc(userId)
    .collection('fcmTokens')
    .doc(token)
    .delete();
}

/**
 * Send push notification via FCM
 */
export async function sendPushNotification(
  userId: string,
  title: string,
  body: string,
  data?: Record<string, unknown>
): Promise<void> {
  const tokensSnapshot = await getDb()
    .collection('users')
    .doc(userId)
    .collection('fcmTokens')
    .get();

  if (tokensSnapshot.empty) {
    logger.info(`[NotificationService] No FCM tokens for user ${userId}`);
    return;
  }

  const tokens = tokensSnapshot.docs.map(doc => doc.data().token as string);

  try {
    const message = {
      notification: {
        title,
        body,
      },
      data: data ? Object.fromEntries(
        Object.entries(data).map(([k, v]) => [k, String(v)])
      ) : undefined,
      tokens,
    };

    const response = await admin.messaging().sendEachForMulticast(message);

    // Handle failed tokens (remove invalid ones)
    if (response.failureCount > 0) {
      const invalidTokens: string[] = [];
      response.responses.forEach((resp, idx) => {
        if (!resp.success) {
          const errorCode = resp.error?.code;
          if (
            errorCode === 'messaging/invalid-registration-token' ||
            errorCode === 'messaging/registration-token-not-registered'
          ) {
            invalidTokens.push(tokens[idx]);
          }
        }
      });

      // Remove invalid tokens
      for (const token of invalidTokens) {
        await removeFcmToken(userId, token);
      }

      logger.info(`[NotificationService] Removed ${invalidTokens.length} invalid tokens`);
    }

    logger.info(`[NotificationService] Sent push to ${response.successCount}/${tokens.length} devices`);
  } catch (error) {
    logger.error('[NotificationService] Failed to send push notification:', error);
  }
}

// ============================================================================
// High-level notification triggers
// ============================================================================

/**
 * Notify when a post is published successfully
 */
export async function notifyPostPublished(
  userId: string,
  platform: string,
  postContent: string
): Promise<void> {
  await createNotification(
    userId,
    'postPublished',
    'Post Published! 🚀',
    `Your post was published on ${platform}`,
    { platform, postContent: postContent.substring(0, 100) }
  );
}

/**
 * Notify about upcoming scheduled posts
 */
export async function notifyScheduledReminder(
  userId: string,
  postsCount: number,
  nextPostTime: Date
): Promise<void> {
  await createNotification(
    userId,
    'scheduledReminders',
    'Upcoming Posts 📅',
    `You have ${postsCount} post${postsCount > 1 ? 's' : ''} scheduled for today`,
    { postsCount, nextPostTime: nextPostTime.toISOString() }
  );
}

/**
 * Notify about engagement milestone
 */
export async function notifyEngagementMilestone(
  userId: string,
  milestoneType: 'followers' | 'engagement' | 'posts',
  value: number,
  platform?: string
): Promise<void> {
  const messages = {
    followers: `You've reached ${value.toLocaleString()} followers!`,
    engagement: `You've hit ${value.toLocaleString()} total engagements!`,
    posts: `You've published ${value} posts!`,
  };

  await createNotification(
    userId,
    'engagementMilestones',
    'Milestone Reached! 🎉',
    messages[milestoneType],
    { milestoneType, value, platform }
  );

  // Also send email if enabled
  const prefs = await getNotificationPreferences(userId);
  if (prefs.emailMilestones) {
    const userDoc = await getDb().collection('users').doc(userId).get();
    const userData = userDoc.data();
    if (userData?.email) {
      await sendMilestoneAlert(userData.email, userId, {
        userName: userData.displayName || 'there',
        milestoneType,
        milestoneValue: value,
        platform,
        message: messages[milestoneType],
      });
    }
  }
}

/**
 * Notify about account connection issues
 */
export async function notifyAccountIssue(
  userId: string,
  platform: string,
  accountHandle: string,
  issueType: 'disconnected' | 'token_expired' | 'rate_limited'
): Promise<void> {
  const titles = {
    disconnected: 'Account Disconnected',
    token_expired: 'Reconnection Required',
    rate_limited: 'Account Rate Limited',
  };

  const messages = {
    disconnected: `Your ${platform} account @${accountHandle} has been disconnected`,
    token_expired: `Please reconnect your ${platform} account @${accountHandle}`,
    rate_limited: `Your ${platform} account @${accountHandle} is temporarily limited`,
  };

  const actionRequired = {
    disconnected: 'Please go to Settings and reconnect your account.',
    token_expired: 'Your access token has expired. Please reconnect your account in Settings.',
    rate_limited: 'Wait a few hours before posting again, or reduce posting frequency.',
  };

  await createNotification(
    userId,
    'accountIssues',
    `${titles[issueType]} ⚠️`,
    messages[issueType],
    { platform, accountHandle, issueType }
  );

  // Also send email if enabled
  const prefs = await getNotificationPreferences(userId);
  if (prefs.emailAlerts) {
    const userDoc = await getDb().collection('users').doc(userId).get();
    const userData = userDoc.data();
    if (userData?.email) {
      await sendAccountAlert(userData.email, userId, {
        userName: userData.displayName || 'there',
        platform,
        accountHandle,
        issueType,
        actionRequired: actionRequired[issueType],
      });
    }
  }
}

/**
 * Notify about post publish failure
 */
export async function notifyPostFailure(
  userId: string,
  platform: string,
  postContent: string,
  errorMessage: string,
  scheduledTime?: Date
): Promise<void> {
  await createNotification(
    userId,
    'accountIssues', // Using accountIssues type for failures
    `${platform} Post Failed ❌`,
    `Failed to publish on ${platform}: ${errorMessage}. If you posted to multiple platforms, check your Queue before retrying - ${platform} failed but other platforms may have already published successfully.`,
    { platform, postContent: postContent.substring(0, 100), errorMessage, scheduledTime: scheduledTime?.toISOString() }
  );

  // Also send email if enabled
  const prefs = await getNotificationPreferences(userId);
  if (prefs.emailAlerts) {
    const userDoc = await getDb().collection('users').doc(userId).get();
    const userData = userDoc.data();
    if (userData?.email) {
      await sendPostFailureAlert(userData.email, userId, {
        userName: userData.displayName || 'there',
        platform,
        postContent,
        errorMessage,
        scheduledTime,
      });
    }
  }
}
