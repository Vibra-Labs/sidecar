/**
 * Recycling Scanner Scheduler
 *
 * Runs daily to scan for eligible evergreen posts and schedule them for recycling.
 * This is the "RecurPost-style" auto-recycle functionality.
 */

import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret } from 'firebase-functions/params';
import * as admin from 'firebase-admin';
import { Firestore } from 'firebase-admin/firestore';
import { FirestoreDAO } from '../dao/firestore';
import { getContentVariationService } from '../services/contentVariationService';
import { PostingTimeAnalyticsService } from '../services/postingTimeAnalytics';
import { ChannelType } from '../types/channel';
import { sendSlackAlert } from '../services/slackAlerts';
import logger from '../utils/logger';

// AI keys for rewording recycled posts
const geminiApiKey = defineSecret('GEMINI_API_KEY');
const openaiApiKey = defineSecret('OPENAI_API_KEY');
const slackAlertWebhookUrl = defineSecret('SLACK_ALERT_WEBHOOK_URL');

// Lazily get DAO after admin.initializeApp() has run
let cachedDao: FirestoreDAO | null = null;
function getDao(): FirestoreDAO {
  if (!cachedDao) {
    const db = admin.firestore() as Firestore;
    cachedDao = new FirestoreDAO(db);
  }
  return cachedDao;
}

/**
 * Runs daily at 3 AM UTC to process recycling queue
 * Scans all eligible evergreen posts and schedules them for publishing
 */
export const scanRecyclingQueue = onSchedule({
  schedule: '0 3 * * *', // 3 AM UTC daily
  timeZone: 'Etc/UTC',
  timeoutSeconds: 300,
  memory: '512MiB',
  secrets: [geminiApiKey, openaiApiKey, slackAlertWebhookUrl],
}, async () => {
  const now = new Date();
  const dao = getDao();

  logger.info(`[RecyclingScanner] Starting scan at ${now.toISOString()}`);

  try {
    // Get all evergreen posts eligible for recycling
    const eligiblePosts = await dao.getEvergreenPostsForRecycling(now, 50);

    if (eligiblePosts.length === 0) {
      logger.info('[RecyclingScanner] No posts eligible for recycling');
      return;
    }

    logger.info(`[RecyclingScanner] Found ${eligiblePosts.length} eligible posts`);

    // Cache for user settings and pause states
    const settingsCache: Map<string, any> = new Map();
    const pauseStateCache: Map<string, boolean> = new Map();

    // FIX: Batch fetch pause states to avoid N+1 query
    const uniqueUserIds = Array.from(new Set(eligiblePosts.map(p => p.userId)));
    logger.info(`[RecyclingScanner] Pre-fetching queue states for ${uniqueUserIds.length} users`);

    // Parallel fetch all queue pause states
    const pauseStateResults = await Promise.all(
      uniqueUserIds.map(async (userId) => {
        try {
          const queueSettings = await dao.getUserQueueSettings(userId);
          return { userId, isPaused: queueSettings?.paused === true };
        } catch {
          return { userId, isPaused: false };
        }
      })
    );

    // Populate pause state cache
    for (const result of pauseStateResults) {
      pauseStateCache.set(result.userId, result.isPaused);
    }

    let successCount = 0;
    let skippedCount = 0;
    let errorCount = 0;

    // Generate idempotency date key (YYYY-MM-DD) to prevent duplicate scheduling
    const idempotencyDate = now.toISOString().split('T')[0];

    for (const evergreen of eligiblePosts) {
      try {
        const userId = evergreen.userId;

        // IDEMPOTENCY CHECK: Prevent duplicate scheduling if function retries
        const idempotencyKey = `recycle_${evergreen.id}_${idempotencyDate}`;
        const existingSchedule = await dao.getScheduledPostByIdempotencyKey(userId, idempotencyKey);

        if (existingSchedule.exists) {
          logger.info(`[RecyclingScanner] Skipping ${evergreen.id} - already scheduled today (idempotency check)`);
          skippedCount++;
          continue;
        }

        // Check if user's global recycling is enabled
        let settings = settingsCache.get(userId);
        if (!settings) {
          settings = await dao.getRecyclingSettings(userId);
          settingsCache.set(userId, settings);
        }

        if (!settings.enabled) {
          logger.info(`[RecyclingScanner] Skipping ${evergreen.id} - user recycling disabled`);
          skippedCount++;
          continue;
        }

        // Check if user's queue is paused (from pre-fetched cache)
        const isPaused = pauseStateCache.get(userId) || false;

        if (isPaused) {
          logger.info(`[RecyclingScanner] Skipping ${evergreen.id} - user queue paused`);
          skippedCount++;
          continue;
        }

        // Check if max cycles reached
        const config = evergreen.recyclingConfig || {};
        if (config.maxCycles > 0 && config.cyclesCompleted >= config.maxCycles) {
          logger.info(`[RecyclingScanner] Skipping ${evergreen.id} - max cycles reached`);
          skippedCount++;
          continue;
        }

        // Generate content (with variation if enabled)
        let content = evergreen.originalContent;
        if (config.useAIVariations) {
          try {
            const variationService = getContentVariationService();
            const result = await variationService.generateVariations({
              originalContent: evergreen.originalContent,
              platform: evergreen.channelType as ChannelType,
              variationCount: 3,
            });
            if (result.variations.length > 0) {
              content = result.variations[result.selectedIndex];
              logger.info(`[RecyclingScanner] Generated variation for ${evergreen.id}`);
            }
          } catch (varError) {
            logger.warn(`[RecyclingScanner] Variation failed for ${evergreen.id}, using original:`, varError);
          }
        }

        // Calculate optimal posting time
        const scheduledFor = await calculateOptimalPostingTime(
          dao,
          userId,
          evergreen.accountId
        );

        // Create scheduled post with recycling metadata
        const scheduledPostId = await dao.saveScheduledPost(
          userId,
          evergreen.accountId,
          {
            text: content,
            scheduledFor,
            status: 'scheduled',
            generatedByAI: config.useAIVariations || false,
            topics: evergreen.topics,
          }
        );

        // Mark the scheduled post as a recycled post with idempotency key
        await dao.updateScheduledPost(userId, scheduledPostId, {
          recycling: {
            isRecycledPost: true,
            sourceEvergreenId: evergreen.id,
            cycleNumber: (config.cyclesCompleted || 0) + 1,
            idempotencyKey, // For preventing duplicate scheduling on retry
          },
        });

        // Record recycling event
        await dao.recordRecyclingEvent(userId, evergreen.id, {
          scheduledPostId,
          variationUsed: content,
          channelType: evergreen.channelType,
        });

        logger.info(`[RecyclingScanner] Scheduled recycle for ${evergreen.id} -> ${scheduledPostId} at ${scheduledFor.toISOString()}`);
        successCount++;

      } catch (postError) {
        logger.error(`[RecyclingScanner] Error processing ${evergreen.id}:`, postError);
        errorCount++;
      }
    }

    logger.info(`[RecyclingScanner] Completed: ${successCount} scheduled, ${skippedCount} skipped, ${errorCount} errors`);

  } catch (error) {
    logger.error('[RecyclingScanner] Fatal error:', error);
    await sendSlackAlert('SYSTEM_ERROR', {
      error: `Recycling scanner fatal error: ${(error as Error).message}`,
      errorCode: 'RECYCLING_SCANNER_FATAL',
    });
    throw error;
  }
});

/**
 * Calculate optimal posting time based on user's historical performance
 * Falls back to reasonable defaults if not enough data
 */
async function calculateOptimalPostingTime(
  dao: FirestoreDAO,
  userId: string,
  accountId: string
): Promise<Date> {
  try {
    const analyticsService = new PostingTimeAnalyticsService(dao);
    const recommendations = await analyticsService.getPostingRecommendations(accountId, 1);

    if (recommendations.recommendations.length > 0 && recommendations.confidence !== 'low') {
      const rec = recommendations.recommendations[0];
      const now = new Date();

      // Find the next occurrence of this hour/day combination
      const targetDate = new Date(now);
      targetDate.setHours(rec.hour, 0, 0, 0);

      // If the target day is today and time has passed, or if it's a different day
      const daysUntilTarget = (rec.dayOfWeek - now.getDay() + 7) % 7;

      if (daysUntilTarget === 0 && targetDate <= now) {
        // Same day but time passed, schedule for next week
        targetDate.setDate(targetDate.getDate() + 7);
      } else if (daysUntilTarget > 0) {
        targetDate.setDate(targetDate.getDate() + daysUntilTarget);
      }

      return targetDate;
    }
  } catch (e) {
    logger.warn('[RecyclingScanner] Could not get optimal time, using default:', e);
  }

  // Default: Tomorrow at 10 AM in user's timezone (approximated as UTC)
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(10, 0, 0, 0);
  return tomorrow;
}
