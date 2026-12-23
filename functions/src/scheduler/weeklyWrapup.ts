/**
 * Weekly Wrap-up Email Scheduler
 *
 * Sends ROI-focused weekly emails to users showing:
 * - Time Saved: Evergreen posts auto-published
 * - Prediction Lift: AI-optimized vs regular post performance
 * - Consistency Streak: Weeks of continuous activity
 *
 * Runs every Monday at 9 AM UTC
 */

import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret } from 'firebase-functions/params';
import * as admin from 'firebase-admin';
import { sendWeeklyWrapup, initializeEmailService } from '../services/emailService';
import { getNotificationPreferences } from '../services/notificationService';
import logger from '../utils/logger';

const resendApiKey = defineSecret('RESEND_API_KEY');
// Signs the unsubscribe links in emails
const sessionKey = defineSecret('SESSION_KEY');

// Runs every Monday at 9 AM UTC
export const sendWeeklyWrapupEmails = onSchedule({
  schedule: 'every monday 09:00',
  timeZone: 'Etc/UTC',
  timeoutSeconds: 540, // 9 minutes
  memory: '512MiB',
  secrets: [resendApiKey, sessionKey],
}, async () => {
  // Initialize email service with the secret value
  initializeEmailService(resendApiKey.value());

  const db = admin.firestore();
  const now = new Date();

  // Calculate week period (last 7 days)
  const periodEnd = new Date(now);
  periodEnd.setHours(0, 0, 0, 0);
  const periodStart = new Date(periodEnd);
  periodStart.setDate(periodStart.getDate() - 7);

  logger.info(`[WeeklyWrapup] Starting for period ${periodStart.toISOString()} to ${periodEnd.toISOString()}`);

  // Get all users who have opted in to weekly emails
  const usersSnapshot = await db.collection('users').get();
  let sentCount = 0;
  let skippedCount = 0;

  for (const userDoc of usersSnapshot.docs) {
    const userId = userDoc.id;
    const userData = userDoc.data();

    try {
      // Check notification preferences
      const prefs = await getNotificationPreferences(userId);

      // Skip if user hasn't opted in to weekly digest
      if (prefs.emailDigestFrequency !== 'weekly') {
        skippedCount++;
        continue;
      }

      // Skip if no email
      if (!userData.email) {
        logger.info(`[WeeklyWrapup] Skipping user ${userId} - no email`);
        skippedCount++;
        continue;
      }

      // Calculate metrics for this user
      const metrics = await calculateUserMetrics(db, userId, periodStart, periodEnd);

      // Skip if user had no activity this week (except for streak display)
      if (metrics.totalPostsPublished === 0 && metrics.consistencyStreak < 2) {
        logger.info(`[WeeklyWrapup] Skipping user ${userId} - no activity`);
        skippedCount++;
        continue;
      }

      // Send the email
      const result = await sendWeeklyWrapup(userData.email, userId, {
        userName: userData.displayName || 'there',
        periodStart,
        periodEnd,
        evergreenPostsPublished: metrics.evergreenPostsPublished,
        totalPostsPublished: metrics.totalPostsPublished,
        predictionLift: metrics.predictionLift,
        hasOptimizedPosts: metrics.hasOptimizedPosts,
        consistencyStreak: metrics.consistencyStreak,
        topPlatform: metrics.topPlatform,
        totalEngagement: metrics.totalEngagement,
        scheduledForNextWeek: metrics.scheduledForNextWeek,
      });

      if (result.success) {
        sentCount++;
        logger.info(`[WeeklyWrapup] Sent to ${userId}`);

        // Update last digest sent timestamp
        await db.collection('users').doc(userId).update({
          'notificationPreferences.lastDigestSent': admin.firestore.FieldValue.serverTimestamp(),
        });
      } else {
        logger.error(`[WeeklyWrapup] Failed to send to ${userId}:`, result.error);
      }
    } catch (error) {
      logger.error(`[WeeklyWrapup] Error processing user ${userId}:`, error);
    }
  }

  logger.info(`[WeeklyWrapup] Complete. Sent: ${sentCount}, Skipped: ${skippedCount}`);
});

interface UserWeeklyMetrics {
  evergreenPostsPublished: number;
  totalPostsPublished: number;
  predictionLift: number;
  hasOptimizedPosts: boolean;
  consistencyStreak: number;
  topPlatform: string;
  totalEngagement: number;
  scheduledForNextWeek: number;
}

/**
 * Calculate weekly metrics for a user
 */
async function calculateUserMetrics(
  db: admin.firestore.Firestore,
  userId: string,
  periodStart: Date,
  periodEnd: Date
): Promise<UserWeeklyMetrics> {
  // Get published posts from this week
  const publishedPostsSnapshot = await db
    .collection('users')
    .doc(userId)
    .collection('scheduledPosts')
    .where('status', '==', 'published')
    .where('publishedAt', '>=', periodStart)
    .where('publishedAt', '<=', periodEnd)
    .get();

  const posts = publishedPostsSnapshot.docs.map(doc => doc.data());

  // Count evergreen posts (auto-recycled posts)
  const evergreenPostsPublished = posts.filter(p =>
    p.isEvergreen === true || p.source === 'evergreen' || p.recycledFrom
  ).length;

  // Calculate total posts
  const totalPostsPublished = posts.length;

  // Calculate engagement by platform
  const platformEngagement: Record<string, { posts: number; engagement: number }> = {};

  for (const post of posts) {
    const platform = post.channelType || 'threads';
    if (!platformEngagement[platform]) {
      platformEngagement[platform] = { posts: 0, engagement: 0 };
    }
    platformEngagement[platform].posts++;

    // Sum engagement (likes + replies + reposts)
    const engagement = (post.metrics?.likes || 0) +
                      (post.metrics?.replies || 0) +
                      (post.metrics?.reposts || 0);
    platformEngagement[platform].engagement += engagement;
  }

  // Find top platform
  let topPlatform = '';
  let maxPosts = 0;
  for (const [platform, stats] of Object.entries(platformEngagement)) {
    if (stats.posts > maxPosts) {
      maxPosts = stats.posts;
      topPlatform = platform;
    }
  }

  // Calculate total engagement
  const totalEngagement = Object.values(platformEngagement)
    .reduce((sum, stats) => sum + stats.engagement, 0);

  // Calculate prediction lift (AI-optimized vs regular posts)
  const { predictionLift, hasOptimizedPosts } = await calculatePredictionLift(posts);

  // Calculate consistency streak
  const consistencyStreak = await calculateConsistencyStreak(db, userId, periodEnd);

  // Count posts scheduled for next week
  const nextWeekStart = new Date(periodEnd);
  const nextWeekEnd = new Date(periodEnd);
  nextWeekEnd.setDate(nextWeekEnd.getDate() + 7);

  const scheduledSnapshot = await db
    .collection('users')
    .doc(userId)
    .collection('scheduledPosts')
    .where('status', '==', 'scheduled')
    .where('scheduledFor', '>=', nextWeekStart)
    .where('scheduledFor', '<=', nextWeekEnd)
    .get();

  const scheduledForNextWeek = scheduledSnapshot.size;

  return {
    evergreenPostsPublished,
    totalPostsPublished,
    predictionLift,
    hasOptimizedPosts,
    consistencyStreak,
    topPlatform,
    totalEngagement,
    scheduledForNextWeek,
  };
}

/**
 * Calculate the engagement lift from AI-optimized posts
 * Compares posts that used predictions vs those that didn't
 */
function calculatePredictionLift(posts: any[]): { predictionLift: number; hasOptimizedPosts: boolean } {
  // Separate optimized and non-optimized posts
  const optimizedPosts = posts.filter(p =>
    p.usedPredictions === true ||
    p.aiOptimized === true ||
    p.predictionScore !== undefined
  );

  const regularPosts = posts.filter(p =>
    !p.usedPredictions &&
    !p.aiOptimized &&
    p.predictionScore === undefined
  );

  // Need at least 2 of each to compare
  if (optimizedPosts.length < 2 || regularPosts.length < 2) {
    return { predictionLift: 0, hasOptimizedPosts: optimizedPosts.length > 0 };
  }

  // Calculate average engagement for each group
  const calcAvgEngagement = (postList: any[]): number => {
    const totalEngagement = postList.reduce((sum, p) => {
      return sum + (p.metrics?.likes || 0) +
             (p.metrics?.replies || 0) +
             (p.metrics?.reposts || 0);
    }, 0);
    return postList.length > 0 ? totalEngagement / postList.length : 0;
  };

  const optimizedAvg = calcAvgEngagement(optimizedPosts);
  const regularAvg = calcAvgEngagement(regularPosts);

  // Calculate percentage lift
  let predictionLift = 0;
  if (regularAvg > 0) {
    predictionLift = Math.round(((optimizedAvg - regularAvg) / regularAvg) * 100);
  }

  // Only report positive lift (negative would be bad UX)
  return {
    predictionLift: Math.max(0, predictionLift),
    hasOptimizedPosts: optimizedPosts.length > 0,
  };
}

/**
 * Calculate how many consecutive weeks the user has been active
 */
async function calculateConsistencyStreak(
  db: admin.firestore.Firestore,
  userId: string,
  currentWeekEnd: Date
): Promise<number> {
  let streak = 0;
  const checkWeekEnd = new Date(currentWeekEnd);

  // Check up to 52 weeks back
  for (let i = 0; i < 52; i++) {
    const weekStart = new Date(checkWeekEnd);
    weekStart.setDate(weekStart.getDate() - 7);

    // Check if user had any published posts this week
    const postsSnapshot = await db
      .collection('users')
      .doc(userId)
      .collection('scheduledPosts')
      .where('status', '==', 'published')
      .where('publishedAt', '>=', weekStart)
      .where('publishedAt', '<', checkWeekEnd)
      .limit(1)
      .get();

    if (postsSnapshot.empty) {
      // No posts this week, streak broken
      break;
    }

    streak++;
    checkWeekEnd.setDate(checkWeekEnd.getDate() - 7);
  }

  return streak;
}
