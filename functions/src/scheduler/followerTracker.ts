import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as admin from 'firebase-admin';
import { FirestoreDAO } from '../dao/firestore';
import { sendSlackAlert } from '../services/slackAlerts';
import logger from '../utils/logger';

/**
 * Scheduled function that runs daily to track follower counts for all active accounts
 * Runs at 2 AM UTC every day
 */
export const trackFollowersDaily = onSchedule({
  schedule: '0 2 * * *', // Every day at 2 AM UTC
  timeZone: 'UTC',
  memory: '512MiB',
  timeoutSeconds: 540, // 9 minutes
}, async () => {
  logger.info('⏰ Starting daily follower tracking job...');

  const db = admin.firestore();
  const dao = new FirestoreDAO(db);

  try {
    // Get all threads accounts using collectionGroup
    const accountsSnapshot = await db.collectionGroup('threadsAccounts').get();

    logger.info(`Found ${accountsSnapshot.size} total accounts to process`);

    let successCount = 0;
    let errorCount = 0;
    let skippedCount = 0;

    // Process each account
    for (const accountDoc of accountsSnapshot.docs) {
      const accountId = accountDoc.id;
      const accountData = accountDoc.data();

      try {
        // Skip accounts without follower count data
        if (accountData.followersCount === undefined || accountData.followersCount === null) {
          logger.info(`Skipping account ${accountId} - no follower count available`);
          skippedCount++;
          continue;
        }

        const followersCount = accountData.followersCount;

        // Save the snapshot
        await dao.saveFollowerSnapshot(accountId, followersCount);

        logger.info(`✅ Tracked followers for account ${accountId}: ${followersCount}`);
        successCount++;

      } catch (error) {
        logger.error(`❌ Error tracking followers for account ${accountId}:`, error);
        errorCount++;
      }

      // Add a small delay to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    logger.info(`✅ Daily follower tracking complete:`, {
      total: accountsSnapshot.size,
      success: successCount,
      errors: errorCount,
      skipped: skippedCount
    });

  } catch (error) {
    logger.error('❌ Fatal error in daily follower tracking:', error);
    await sendSlackAlert('SYSTEM_ERROR', {
      error: `Follower tracking fatal error: ${(error as Error).message}`,
      errorCode: 'FOLLOWER_TRACKER_FATAL',
    });
    throw error;
  }
});
