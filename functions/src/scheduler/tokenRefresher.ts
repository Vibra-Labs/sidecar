import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret } from 'firebase-functions/params';
import * as admin from 'firebase-admin';
import { Firestore } from 'firebase-admin/firestore';
import { FirestoreDAO } from '../dao/firestore';
import { refreshAccessToken } from '../utils/oauth';
import { InstagramAPIClient } from '../clients/instagramClient';
import logger from '../utils/logger';
import { sendSlackAlert } from '../services/slackAlerts';
import { readCredential } from '../utils/crypto';
import { flagExpiredAccounts, buildRefreshAlert } from '../services/tokenRefreshHealth';

// Define secrets
const threadsClientSecret = defineSecret('THREADS_CLIENT_SECRET');
const slackAlertWebhookUrl = defineSecret('SLACK_ALERT_WEBHOOK_URL');
// Stored account tokens are encrypted with this key
const sessionKey = defineSecret('SESSION_KEY');

// Instagram client for refresh
const instagramClient = new InstagramAPIClient();

// Lazily get DAO after admin.initializeApp() has run in index.ts
let cachedDao: FirestoreDAO | null = null;
function getDao(): FirestoreDAO {
  if (!cachedDao) {
    const db = admin.firestore() as Firestore;
    cachedDao = new FirestoreDAO(db);
  }
  return cachedDao;
}

interface TokenToRefresh {
  userId: string;
  accountId: string;
  accessToken: string;
  platform: 'threads' | 'instagram';
  expiresAt: Date;
  daysUntilExpiry: number;
}

/**
 * Proactive token refresh scheduler
 * Runs daily at 3 AM UTC to refresh tokens expiring in the next 7 days
 * This prevents tokens from expiring silently when users don't publish frequently
 */
export const refreshExpiringTokens = onSchedule({
  schedule: 'every day 03:00',
  timeZone: 'Etc/UTC',
  timeoutSeconds: 540, // 9 minutes (max for scheduled functions)
  memory: '512MiB',
  secrets: [threadsClientSecret, slackAlertWebhookUrl, sessionKey],
}, async () => {
  const startTime = Date.now();
  logger.info('🔄 Starting proactive token refresh job at', new Date().toISOString());

  const dao = getDao();

  // Calculate the date 7 days from now (refresh tokens expiring within 7 days)
  const refreshThreshold = new Date();
  refreshThreshold.setDate(refreshThreshold.getDate() + 7);

  const stats = {
    threadsChecked: 0,
    threadsRefreshed: 0,
    threadsFailed: 0,
    instagramChecked: 0,
    instagramRefreshed: 0,
    instagramFailed: 0,
  };
  const jobErrors: string[] = [];

  // ===== REFRESH THREADS TOKENS =====
  try {
    logger.info('📱 Checking Threads tokens expiring before', refreshThreshold.toISOString());

    // Query all users' threadsTokens that expire within 7 days via DAO
    const threadsTokensDocs = await dao.queryExpiringTokens(
      'threadsTokens',
      refreshThreshold,
      new Date()
    );

    stats.threadsChecked = threadsTokensDocs.length;
    logger.info(`Found ${threadsTokensDocs.length} Threads tokens expiring soon`);

    for (const tokenDoc of threadsTokensDocs) {
      const tokenData = tokenDoc.data();
      const userRef = tokenDoc.ref.parent.parent;
      const userId = userRef?.id;
      const accountId = tokenDoc.id;

      if (!userId) {
        logger.warn('⚠️ Could not determine userId for token', tokenDoc.ref.path);
        continue;
      }

      const accessToken = readCredential(tokenData.encAccessToken ?? tokenData.accessToken);
      if (!accessToken) {
        logger.warn(`⚠️ No access token found for ${userId}/${accountId}`);
        continue;
      }

      const expiresAt = tokenData.expiresAt?.toDate?.() || tokenData.expiresAt;
      const daysUntilExpiry = Math.ceil((expiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24));

      logger.info(`🔑 Refreshing Threads token for user ${userId}, account ${accountId} (expires in ${daysUntilExpiry} days)`);

      try {
        const clientSecret = process.env.THREADS_CLIENT_SECRET;
        if (!clientSecret) {
          logger.error('❌ THREADS_CLIENT_SECRET not available');
          stats.threadsFailed++;
          continue;
        }

        const refreshedToken = await refreshAccessToken({
          clientSecret,
          accessToken,
        });

        if (refreshedToken.accessToken) {
          const newExpiresAt = new Date(Date.now() + refreshedToken.expiresIn * 1000);
          await dao.updateTokenAfterRefresh(userId, accountId, refreshedToken.accessToken, newExpiresAt);

          // Also update the account's tokenExpiresAt field via DAO
          await dao.updateAccountTokenExpiry(userId, 'threadsAccounts', accountId, newExpiresAt);

          logger.info(`✅ Threads token refreshed for ${userId}/${accountId}, new expiry: ${newExpiresAt.toISOString()}`);
          stats.threadsRefreshed++;
        } else {
          logger.error(`❌ No new token returned for ${userId}/${accountId}`);
          stats.threadsFailed++;
        }
      } catch (refreshError) {
        logger.error(`❌ Failed to refresh Threads token for ${userId}/${accountId}:`, refreshError);
        stats.threadsFailed++;

        // Mark account as needing re-authentication if refresh fails via DAO
        try {
          await dao.markAccountNeedsReauth(
            userId,
            'threadsAccounts',
            accountId,
            'Token refresh failed - re-authentication required'
          );
        } catch (updateError) {
          logger.error(`Failed to update account status for ${userId}/${accountId}:`, updateError);
        }
      }
    }
  } catch (threadsError) {
    logger.error('❌ Error processing Threads tokens:', threadsError);
    jobErrors.push(`Threads token refresh job failed: ${threadsError instanceof Error ? threadsError.message : String(threadsError)}`);
  }

  // ===== REFRESH INSTAGRAM TOKENS =====
  try {
    logger.info('📸 Checking Instagram tokens expiring before', refreshThreshold.toISOString());

    // Query all users' instagramTokens that expire within 7 days via DAO
    const instagramTokensDocs = await dao.queryExpiringTokens(
      'instagramTokens',
      refreshThreshold,
      new Date()
    );

    stats.instagramChecked = instagramTokensDocs.length;
    logger.info(`Found ${instagramTokensDocs.length} Instagram tokens expiring soon`);

    for (const tokenDoc of instagramTokensDocs) {
      const tokenData = tokenDoc.data();
      const userRef = tokenDoc.ref.parent.parent;
      const userId = userRef?.id;
      const accountId = tokenDoc.id;

      if (!userId) {
        logger.warn('⚠️ Could not determine userId for Instagram token', tokenDoc.ref.path);
        continue;
      }

      const accessToken = readCredential(tokenData.accessToken);
      if (!accessToken) {
        logger.warn(`⚠️ No access token found for Instagram ${userId}/${accountId}`);
        continue;
      }

      const expiresAt = tokenData.expiresAt?.toDate?.() || tokenData.expiresAt;
      const daysUntilExpiry = Math.ceil((expiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24));

      // Instagram tokens can only be refreshed after 24 hours of being issued
      // Skip if token was issued less than 24 hours ago
      const createdAt = tokenData.createdAt?.toDate?.() || tokenData.updatedAt?.toDate?.();
      if (createdAt) {
        const hoursSinceCreation = (Date.now() - createdAt.getTime()) / (1000 * 60 * 60);
        if (hoursSinceCreation < 24) {
          logger.info(`⏭️ Skipping Instagram token for ${userId}/${accountId} - too new to refresh (${hoursSinceCreation.toFixed(1)} hours old)`);
          continue;
        }
      }

      logger.info(`🔑 Refreshing Instagram token for user ${userId}, account ${accountId} (expires in ${daysUntilExpiry} days)`);

      try {
        const refreshedToken = await instagramClient.refreshLongLivedToken(accessToken);

        if (refreshedToken.access_token) {
          const newExpiresAt = new Date(Date.now() + refreshedToken.expires_in * 1000);
          await dao.updateInstagramToken(userId, accountId, refreshedToken.access_token, newExpiresAt);

          // Also update the account's tokenExpiresAt field if it exists via DAO
          try {
            await dao.updateAccountTokenExpiry(userId, 'instagramAccounts', accountId, newExpiresAt);
          } catch (accountUpdateError) {
            // Account doc might not have tokenExpiresAt field, that's ok
          }

          logger.info(`✅ Instagram token refreshed for ${userId}/${accountId}, new expiry: ${newExpiresAt.toISOString()}`);
          stats.instagramRefreshed++;
        } else {
          logger.error(`❌ No new token returned for Instagram ${userId}/${accountId}`);
          stats.instagramFailed++;
        }
      } catch (refreshError: any) {
        logger.error(`❌ Failed to refresh Instagram token for ${userId}/${accountId}:`, refreshError);
        stats.instagramFailed++;

        // Check if re-auth is required
        if (refreshError.message?.includes('REAUTH') || refreshError.message?.includes('expired')) {
          try {
            await dao.markAccountNeedsReauth(
              userId,
              'instagramAccounts',
              accountId,
              'Token refresh failed - re-authentication required'
            );
          } catch (updateError) {
            logger.error(`Failed to update Instagram account status for ${userId}/${accountId}:`, updateError);
          }
        }
      }
    }
  } catch (instagramError) {
    logger.error('❌ Error processing Instagram tokens:', instagramError);
    jobErrors.push(`Instagram token refresh job failed: ${instagramError instanceof Error ? instagramError.message : String(instagramError)}`);
  }

  // ===== FLAG ACCOUNTS WHOSE TOKENS ALREADY EXPIRED =====
  // These fall outside the "expiring soon" window above, so without this the user is never told.
  let expiredAccounts = 0;
  try {
    expiredAccounts += await flagExpiredAccounts(dao, 'threadsTokens', 'threadsAccounts');
    expiredAccounts += await flagExpiredAccounts(dao, 'instagramTokens', 'instagramAccounts');
  } catch (expiredError) {
    logger.error('❌ Error flagging expired accounts:', expiredError);
    jobErrors.push(`Expired token check failed: ${expiredError instanceof Error ? expiredError.message : String(expiredError)}`);
  }

  const duration = ((Date.now() - startTime) / 1000).toFixed(2);
  logger.info('🏁 Token refresh job completed in', duration, 'seconds');
  logger.info('📊 Stats:', JSON.stringify(stats));

  // Log summary
  const totalRefreshed = stats.threadsRefreshed + stats.instagramRefreshed;
  const totalFailed = stats.threadsFailed + stats.instagramFailed;

  if (totalFailed > 0) {
    logger.warn(`⚠️ ${totalFailed} token refreshes failed - some accounts may need re-authentication`);
  }

  if (totalRefreshed > 0) {
    logger.info(`✅ Successfully refreshed ${totalRefreshed} tokens proactively`);
  }

  const alertMessage = buildRefreshAlert(stats, jobErrors, expiredAccounts);
  if (alertMessage) {
    try {
      await sendSlackAlert('AUTH_FAILED', { error: alertMessage, errorCode: 'TOKEN_REFRESH_JOB' });
    } catch (alertError) {
      logger.error('Failed to send token refresh alert:', alertError);
    }
  }
});
