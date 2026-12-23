import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret } from 'firebase-functions/params';
import * as admin from 'firebase-admin';
import { Firestore } from 'firebase-admin/firestore';
import { ThreadsAPIClient } from '../clients/threadsClient';
import { BlueskyClient } from '../clients/blueskyClient';
import { FacebookAPIClient } from '../clients/facebookClient';
import { InstagramAPIClient } from '../clients/instagramClient';
import { MastodonClient } from '../clients/mastodonClient';
import { FirestoreDAO } from '../dao/firestore';
import { refreshAccessToken } from '../utils/oauth';
import { ChannelType, BlueskySessionTokens } from '../types/channel';
import { createOAuthCredentials, createBlueskyCredentials } from '../clients/channelClientFactory';
import { alertPublishFailed } from '../services/slackAlerts';
// TODO: Enable notifyPostPublished when ready
import { notifyPostFailure } from '../services/notificationService';
import { initializeEmailService } from '../services/emailService';
import logger from '../utils/logger';
import { formatFriendlyError } from '../utils/errorMessages';
import { buildTelegramMessageUrl } from '../utils/telegramLinks';

// Define secrets
const threadsClientSecret = defineSecret('THREADS_CLIENT_SECRET');
const slackAlertWebhookUrl = defineSecret('SLACK_ALERT_WEBHOOK_URL');
// Needed to decrypt stored account tokens and to send failure emails
const sessionKey = defineSecret('SESSION_KEY');
const resendApiKey = defineSecret('RESEND_API_KEY');

// Channel clients
const threadsClient = new ThreadsAPIClient();
const blueskyClient = new BlueskyClient();
const facebookClient = new FacebookAPIClient();
const instagramClient = new InstagramAPIClient();
const mastodonClient = new MastodonClient();

// Lazily get DAO after admin.initializeApp() has run in index.ts
let cachedDao: FirestoreDAO | null = null;
function getDao(): FirestoreDAO {
  if (!cachedDao) {
    const db = admin.firestore() as Firestore;
    cachedDao = new FirestoreDAO(db);
  }
  return cachedDao;
}

// Runs every 2 minutes to publish due scheduled posts
export const publishScheduledPosts = onSchedule({
  schedule: 'every 2 minutes',
  timeZone: 'Etc/UTC',
  timeoutSeconds: 300,
  secrets: [threadsClientSecret, slackAlertWebhookUrl, sessionKey, resendApiKey],
}, async () => {
  initializeEmailService(resendApiKey.value());
  const now = new Date();
  const batchSize = 20; // limit per run

  const dao = getDao();

  // Collection group queries working correctly

  // Query across all users' scheduled posts due now via DAO
  const duePosts = await dao.queryDueScheduledPosts(now, batchSize);

  if (duePosts.length === 0) {
    logger.info('No due posts to publish at', now.toISOString());
    return;
  }

  logger.info(`Found ${duePosts.length} due posts to publish`);

  // Cache for user pause states to avoid repeated Firestore reads
  const pauseStateCache: Map<string, boolean> = new Map();

  for (const doc of duePosts) {
    const ref = doc.ref;
    const userRef = ref.parent.parent; // users/{uid}
    const uid = userRef?.id;
    const data = doc.data() as any;

    if (!uid) continue;

    try {
      // Check if user's queue is paused (with caching)
      let isPaused = pauseStateCache.get(uid);
      if (isPaused === undefined) {
        const queueSettings = await dao.getUserQueueSettings(uid);
        isPaused = queueSettings?.paused === true;
        pauseStateCache.set(uid, isPaused);
      }

      if (isPaused) {
        logger.info(`⏸️ Skipping post ${ref.id} - user ${uid}'s queue is paused`);
        continue;
      }

      // Claim the job transactionally via DAO
      const claimed = await dao.runTransaction(async (tx) => {
        const fresh = await tx.get(ref);
        const d = fresh.data() as any;
        if (!d || d.status !== 'scheduled' || d.scheduledFor.toDate() > now) {
          return false;
        }
        tx.update(ref, { status: 'publishing', updatedAt: new Date(), publishAttemptedAt: new Date() });
        return true;
      });
      if (!claimed) continue;

      // Determine channel type (default to 'threads' for backwards compatibility)
      const channelType: ChannelType = data.channelType || 'threads';
      const accountId: string = data.accountId;
      const content: string = data.content || '';
      const media: Array<{ url: string; type?: string }> = data.media || [];

      logger.info(`📝 Publishing post ${ref.id} to ${channelType} (accountId: ${accountId}, media: ${media.length} items)`);

      let postId: string;
      let permalink: string | null = null;

      // ===== THREADS PUBLISHING =====
      if (channelType === 'threads') {
        logger.info(`🧵 Fetching Threads account: ${accountId}`);
        const account = await dao.getThreadsAccount(accountId);
        if (!account) {
          logger.error(`❌ Threads account not found: ${accountId}`);
          await ref.update({ status: 'failed', failureReason: 'ACCOUNT_NOT_FOUND', updatedAt: new Date() });
          await alertPublishFailed({
            userId: uid,
            accountId,
            postId: ref.id,
            channelType: 'threads',
            error: 'Threads account not found',
            errorCode: 'ACCOUNT_NOT_FOUND',
            isScheduled: true,
          });
          continue;
        }
        const threadsHandle = account.handle;
        const threadsDisplayName = account.displayName;
        logger.info(`✅ Found Threads account for user ${account.userId} (@${threadsHandle})`);

        let token = await dao.getValidTokenForAccount(uid, accountId);
        if (!token) {
          logger.info(`⚠️ No valid token for Threads account ${accountId} (user ${uid}). Attempting refresh...`);
          const tokenForRefresh = await dao.getTokenForRefresh(uid, accountId);
          if (tokenForRefresh) {
            try {
              const clientSecret = process.env.THREADS_CLIENT_SECRET;
              if (!clientSecret) {
                logger.error(`❌ MISSING_CLIENT_SECRET for post ${ref.id}`);
                await ref.update({ status: 'failed', failureReason: 'MISSING_CLIENT_SECRET', updatedAt: new Date() });
                await alertPublishFailed({
                  userId: uid, accountId, accountHandle: threadsHandle, displayName: threadsDisplayName,
                  postId: ref.id, channelType: 'threads',
                  error: 'Missing client secret for token refresh', errorCode: 'MISSING_CLIENT_SECRET', isScheduled: true,
                });
                continue;
              }

              logger.info(`🔄 Attempting to refresh expired token for post ${ref.id}...`);
              const refreshedToken = await refreshAccessToken({
                clientSecret,
                accessToken: tokenForRefresh.accessToken,
              });

              if (refreshedToken.accessToken) {
                const refreshExpiresAt = new Date(Date.now() + refreshedToken.expiresIn * 1000);
                await dao.saveThreadsToken(uid, accountId, refreshedToken.accessToken, ['threads_basic'], refreshExpiresAt);
                token = refreshedToken.accessToken;
                logger.info(`✅ Token refreshed successfully for post ${ref.id}`);
              } else {
                logger.error(`❌ TOKEN_REFRESH_FAILED for post ${ref.id}`);
                await ref.update({ status: 'failed', failureReason: 'TOKEN_REFRESH_FAILED', updatedAt: new Date() });
                await alertPublishFailed({
                  userId: uid, accountId, accountHandle: threadsHandle, displayName: threadsDisplayName,
                  postId: ref.id, channelType: 'threads',
                  error: 'Token refresh failed - no new token returned', errorCode: 'TOKEN_REFRESH_FAILED', isScheduled: true,
                });
                continue;
              }
            } catch (refreshError) {
              logger.error(`❌ TOKEN_REFRESH_ERROR for post ${ref.id}:`, refreshError);
              await ref.update({ status: 'failed', failureReason: 'TOKEN_REFRESH_ERROR', updatedAt: new Date() });
              await alertPublishFailed({
                userId: uid, accountId, accountHandle: threadsHandle, displayName: threadsDisplayName,
                postId: ref.id, channelType: 'threads',
                error: `Token refresh error: ${String(refreshError)}`, errorCode: 'TOKEN_REFRESH_ERROR', isScheduled: true,
              });
              continue;
            }
          } else {
            logger.error(`❌ NO_TOKEN_FOR_REFRESH for post ${ref.id}. Account needs reconnection.`);
            await ref.update({ status: 'failed', failureReason: 'NO_TOKEN_FOR_REFRESH', updatedAt: new Date() });
            await alertPublishFailed({
              userId: uid, accountId, accountHandle: threadsHandle, displayName: threadsDisplayName,
              postId: ref.id, channelType: 'threads',
              error: 'No token available - account needs reconnection', errorCode: 'NO_TOKEN_FOR_REFRESH', isScheduled: true,
            });
            continue;
          }
        }

        // Publish to Threads - handle text-only, single image, or carousel
        // Using the new publish methods that properly wait for container readiness

        if (media.length === 0) {
          // Text-only post
          const result = await threadsClient.publishText(token, account.threadsUserId, content);
          postId = result.postId;
        } else if (media.length === 1) {
          // Single image post - uses proper container status waiting
          logger.info(`🖼️ Publishing single image for post ${ref.id}`);
          const result = await threadsClient.publishImage(
            token,
            account.threadsUserId,
            media[0].url,
            content
          );
          postId = result.postId;
        } else {
          // Carousel post (multiple images) - waits for all containers to be ready
          logger.info(`🎠 Publishing carousel with ${media.length} images for post ${ref.id}`);
          const imageUrls = media.map(item => item.url);
          const result = await threadsClient.publishCarousel(
            token,
            account.threadsUserId,
            imageUrls,
            content
          );
          postId = result.postId;
        }
        permalink = await threadsClient.getPermalink(token, postId);

      // ===== BLUESKY PUBLISHING =====
      } else if (channelType === 'bluesky') {
        const account = await dao.getBlueskyAccount(accountId);
        if (!account) {
          await ref.update({ status: 'failed', failureReason: 'ACCOUNT_NOT_FOUND', updatedAt: new Date() });
          await alertPublishFailed({
            userId: uid, accountId, postId: ref.id, channelType: 'bluesky',
            error: 'Bluesky account not found', errorCode: 'ACCOUNT_NOT_FOUND', isScheduled: true,
          });
          continue;
        }
        const blueskyHandle = account.handle;
        const blueskyDisplayName = account.displayName;

        // Get Bluesky credentials
        const storedToken = await dao.getBlueskyToken(uid, accountId);
        if (!storedToken) {
          logger.error(`❌ NO_BLUESKY_TOKEN for post ${ref.id}. Account needs reconnection.`);
          await ref.update({ status: 'failed', failureReason: 'NO_BLUESKY_TOKEN', updatedAt: new Date() });
          await alertPublishFailed({
            userId: uid, accountId, accountHandle: blueskyHandle, displayName: blueskyDisplayName,
            postId: ref.id, channelType: 'bluesky',
            error: 'No Bluesky token - account needs reconnection', errorCode: 'NO_BLUESKY_TOKEN', isScheduled: true,
          });
          continue;
        }

        // Create credentials and publish
        const credentials = createBlueskyCredentials(account.handle, {
          did: account.blueskyDid,
          accessJwt: storedToken.accessJwt,
          refreshJwt: storedToken.refreshJwt,
          appPassword: storedToken.appPassword,
          onSessionUpdate: (tokens: BlueskySessionTokens) => dao.updateBlueskySession(uid, accountId, tokens),
        });

        let result;
        if (media.length > 0) {
          // Publish with images (Bluesky supports up to 4 images)
          const imageUrls = media.slice(0, 4).map(m => m.url);
          logger.info(`🖼️ Publishing Bluesky post with ${imageUrls.length} images for post ${ref.id}`);
          result = await blueskyClient.publishWithImages(credentials, account.blueskyDid, content, imageUrls);
        } else {
          // Text-only post
          result = await blueskyClient.publishText(credentials, account.blueskyDid, content);
        }

        if (!result.success) {
          logger.error(`❌ BLUESKY_PUBLISH_FAILED for post ${ref.id}:`, result.error);
          await ref.update({ status: 'failed', failureReason: result.error || 'BLUESKY_PUBLISH_FAILED', updatedAt: new Date() });
          await alertPublishFailed({
            userId: uid, accountId, accountHandle: blueskyHandle, displayName: blueskyDisplayName,
            postId: ref.id, channelType: 'bluesky',
            error: result.error || 'Bluesky publish failed', errorCode: 'BLUESKY_PUBLISH_FAILED', isScheduled: true,
          });
          continue;
        }

        postId = result.postId!;
        permalink = result.permalink || null;

      // ===== FACEBOOK PUBLISHING =====
      } else if (channelType === 'facebook') {
        logger.info(`📘 Fetching Facebook page: ${accountId}`);

        // Extract pageId from accountId (format: userId_pageId)
        const parts = accountId.split('_');
        const pageId = parts.length > 1 ? parts.slice(1).join('_') : accountId;

        const page = await dao.getFacebookPage(uid, pageId);
        if (!page) {
          logger.error(`❌ Facebook page not found: ${pageId}`);
          await ref.update({ status: 'failed', failureReason: 'PAGE_NOT_FOUND', updatedAt: new Date() });
          continue;
        }
        logger.info(`✅ Found Facebook page: ${page.name}`);

        const pageToken = page.accessToken;
        if (!pageToken) {
          logger.error(`❌ NO_FACEBOOK_TOKEN for post ${ref.id}. Page needs reconnection.`);
          await ref.update({ status: 'failed', failureReason: 'NO_FACEBOOK_TOKEN', updatedAt: new Date() });
          continue;
        }

        // Determine post type and publish accordingly
        // Use the shared `media` array (already extracted from data.media at line 112)
        const link: string | undefined = data.link;

        logger.info(`📘 Facebook publishing - media count: ${media.length}, media: ${JSON.stringify(media.slice(0, 2))}`);

        try {
          let result: { postId: string } | { videoId: string };

          if (media.length > 0) {
            const firstMedia = media[0];
            const isVideo = firstMedia.type?.toLowerCase() === 'video';

            if (isVideo) {
              // Video post
              logger.info(`🎬 Publishing video post to Facebook page ${page.name}`);
              result = await facebookClient.publishVideo(pageId, pageToken, firstMedia.url, {
                title: data.title,
                description: content,
              });
              postId = (result as { videoId: string }).videoId;
            } else {
              // Photo post (single image for now - can extend to multi-photo later)
              logger.info(`🖼️ Publishing photo post to Facebook page ${page.name} (url: ${firstMedia.url.substring(0, 50)}...)`);
              result = await facebookClient.publishPhoto(pageId, pageToken, firstMedia.url, content);
              postId = (result as { postId: string }).postId;
            }
          } else {
            // Text post (with optional link)
            logger.info(`📝 Publishing text post to Facebook page ${page.name}`);
            result = await facebookClient.publishPost(pageId, pageToken, content, { link });
            postId = (result as { postId: string }).postId;
          }

          // Facebook posts don't have a separate permalink API, construct it
          permalink = `https://www.facebook.com/${postId.replace('_', '/posts/')}`;
          logger.info(`✅ Facebook post published: ${postId}`);

        } catch (fbError: any) {
          const errorMsg = fbError?.message || String(fbError);
          logger.error(`❌ FACEBOOK_PUBLISH_FAILED for post ${ref.id}:`, errorMsg);
          await ref.update({ status: 'failed', failureReason: errorMsg.slice(0, 200), updatedAt: new Date() });
          continue;
        }

      // ===== MASTODON PUBLISHING =====
      } else if (channelType === 'mastodon') {
        logger.info(`🐘 Fetching Mastodon account: ${accountId}`);

        const account = await dao.getMastodonAccount(accountId);
        if (!account) {
          logger.error(`❌ Mastodon account not found: ${accountId}`);
          const friendlyError = formatFriendlyError('ACCOUNT_NOT_FOUND', 'mastodon');
          await ref.update({
            status: 'failed',
            failureReason: friendlyError.slice(0, 200),
            failureReasonTechnical: 'ACCOUNT_NOT_FOUND',
            updatedAt: new Date(),
          });
          await alertPublishFailed({
            userId: uid, accountId, postId: ref.id, channelType: 'mastodon',
            error: 'Mastodon account not found', errorCode: 'ACCOUNT_NOT_FOUND', isScheduled: true,
          });
          try {
            await notifyPostFailure(uid, 'Mastodon', content, friendlyError, data.scheduledFor?.toDate?.());
          } catch (notifyErr) {
            logger.error('Failed to send failure notification:', notifyErr);
          }
          continue;
        }

        const mastodonHandle = account.handle;
        const mastodonInstance = account.instance;

        // Get Mastodon token
        const storedToken = await dao.getMastodonToken(uid, accountId);
        if (!storedToken?.accessToken) {
          logger.error(`❌ NO_MASTODON_TOKEN for post ${ref.id}. Account needs reconnection.`);
          const friendlyError = formatFriendlyError('NO_MASTODON_TOKEN', 'mastodon');
          await ref.update({
            status: 'failed',
            failureReason: friendlyError.slice(0, 200),
            failureReasonTechnical: 'NO_MASTODON_TOKEN',
            updatedAt: new Date(),
          });
          await alertPublishFailed({
            userId: uid, accountId, accountHandle: mastodonHandle,
            postId: ref.id, channelType: 'mastodon',
            error: 'No Mastodon token - account needs reconnection', errorCode: 'NO_MASTODON_TOKEN', isScheduled: true,
          });
          // Send email/in-app notification to user
          try {
            await notifyPostFailure(uid, 'Mastodon', content, friendlyError, data.scheduledFor?.toDate?.());
          } catch (notifyErr) {
            logger.error('Failed to send failure notification:', notifyErr);
          }
          continue;
        }

        try {
          // Upload media first if present
          const mediaIds: string[] = [];
          if (media.length > 0) {
            logger.info(`🖼️ Uploading ${media.length} media files to Mastodon...`);
            for (const m of media.slice(0, 4)) { // Mastodon supports up to 4 attachments
              try {
                const uploadResult = await mastodonClient.uploadMedia(
                  mastodonInstance,
                  storedToken.accessToken,
                  m.url
                );
                if (uploadResult.id) {
                  mediaIds.push(uploadResult.id);
                }
              } catch (uploadErr) {
                logger.warn(`⚠️ Failed to upload media ${m.url}:`, uploadErr);
              }
            }
            logger.info(`✅ Uploaded ${mediaIds.length} media files`);
          }

          // Publish to Mastodon
          const result = await mastodonClient.postStatus(
            mastodonInstance,
            storedToken.accessToken,
            {
              status: content,
              mediaIds: mediaIds.length > 0 ? mediaIds : undefined,
              visibility: 'public', // Default visibility for scheduled posts
            }
          );

          if (!result.id) {
            throw new Error('No post ID returned from Mastodon');
          }

          postId = result.id;
          permalink = result.url || `https://${mastodonInstance}/@${mastodonHandle}/${postId}`;
          logger.info(`✅ Mastodon post published: ${postId}`);

        } catch (mastodonError: any) {
          const technicalError = mastodonError?.message || String(mastodonError);
          const friendlyError = formatFriendlyError(technicalError, 'mastodon');
          logger.error(`❌ MASTODON_PUBLISH_FAILED for post ${ref.id}:`, technicalError);
          // Store friendly message for user display, but keep technical details for debugging
          await ref.update({
            status: 'failed',
            failureReason: friendlyError.slice(0, 200),
            failureReasonTechnical: technicalError.slice(0, 200),
            updatedAt: new Date(),
          });
          await alertPublishFailed({
            userId: uid, accountId, accountHandle: mastodonHandle,
            postId: ref.id, channelType: 'mastodon',
            error: technicalError, errorCode: 'MASTODON_PUBLISH_FAILED', isScheduled: true,
          });
          // Send email/in-app notification to user
          try {
            await notifyPostFailure(uid, 'Mastodon', content, friendlyError, data.scheduledFor?.toDate?.());
          } catch (notifyErr) {
            logger.error('Failed to send failure notification:', notifyErr);
          }
          continue;
        }

      // ===== INSTAGRAM PUBLISHING =====
      } else if (channelType === 'instagram') {
        logger.info(`📸 Fetching Instagram account: ${accountId}`);

        const account = await dao.getInstagramAccount(accountId);
        if (!account) {
          logger.error(`❌ Instagram account not found: ${accountId}`);
          await ref.update({ status: 'failed', failureReason: 'ACCOUNT_NOT_FOUND', updatedAt: new Date() });
          await alertPublishFailed({
            userId: uid, accountId, postId: ref.id, channelType: 'instagram',
            error: 'Instagram account not found', errorCode: 'ACCOUNT_NOT_FOUND', isScheduled: true,
          });
          continue;
        }

        const instagramHandle = account.username;

        // Check account status
        if (account.status !== 'active') {
          logger.error(`❌ Instagram account not active: ${accountId} (status: ${account.status})`);
          await ref.update({ status: 'failed', failureReason: 'ACCOUNT_INACTIVE', updatedAt: new Date() });
          await alertPublishFailed({
            userId: uid, accountId, accountHandle: instagramHandle,
            postId: ref.id, channelType: 'instagram',
            error: 'Account is not active', errorCode: 'ACCOUNT_INACTIVE', isScheduled: true,
          });
          continue;
        }

        // Instagram requires at least one media item
        if (!media || media.length === 0) {
          logger.error(`❌ Instagram post ${ref.id} has no media - Instagram requires at least one image or video`);
          await ref.update({ status: 'failed', failureReason: 'MEDIA_REQUIRED', updatedAt: new Date() });
          await alertPublishFailed({
            userId: uid, accountId, accountHandle: instagramHandle,
            postId: ref.id, channelType: 'instagram',
            error: 'Instagram requires at least one image or video', errorCode: 'MEDIA_REQUIRED', isScheduled: true,
          });
          continue;
        }

        // Get or refresh token
        let accessToken = await dao.getValidInstagramToken(uid, accountId);

        if (!accessToken) {
          logger.info(`⚠️ No valid token for Instagram account ${accountId}. Attempting refresh...`);
          const tokenData = await dao.getInstagramToken(uid, accountId);

          if (!tokenData?.accessToken) {
            logger.error(`❌ NO_INSTAGRAM_TOKEN for post ${ref.id}. Account needs reconnection.`);
            await ref.update({ status: 'failed', failureReason: 'NO_INSTAGRAM_TOKEN', updatedAt: new Date() });
            await alertPublishFailed({
              userId: uid, accountId, accountHandle: instagramHandle,
              postId: ref.id, channelType: 'instagram',
              error: 'No token available - account needs reconnection', errorCode: 'NO_INSTAGRAM_TOKEN', isScheduled: true,
            });
            continue;
          }

          try {
            const refreshedToken = await instagramClient.refreshLongLivedToken(tokenData.accessToken);
            const newExpiresAt = new Date(Date.now() + refreshedToken.expires_in * 1000);
            await dao.updateInstagramToken(uid, accountId, refreshedToken.access_token, newExpiresAt);
            accessToken = refreshedToken.access_token;
            logger.info(`✅ Instagram token refreshed successfully for post ${ref.id}`);
          } catch (refreshError) {
            logger.error(`❌ Instagram token refresh error for post ${ref.id}:`, refreshError);
            await ref.update({ status: 'failed', failureReason: 'TOKEN_REFRESH_ERROR', updatedAt: new Date() });
            await alertPublishFailed({
              userId: uid, accountId, accountHandle: instagramHandle,
              postId: ref.id, channelType: 'instagram',
              error: 'Token refresh failed - account needs reconnection', errorCode: 'TOKEN_REFRESH_ERROR', isScheduled: true,
            });
            continue;
          }
        }

        try {
          // Publish based on media type and count
          let result;

          if (media.length === 1) {
            const item = media[0];
            const isVideo = item.type?.toUpperCase() === 'VIDEO' || item.type?.toUpperCase() === 'REELS';

            if (isVideo) {
              logger.info(`🎬 Publishing Instagram video for post ${ref.id}`);
              result = await instagramClient.publishVideo(
                accessToken,
                account.instagramUserId,
                item.url,
                content
              );
            } else {
              logger.info(`🖼️ Publishing Instagram image for post ${ref.id}`);
              result = await instagramClient.publishImage(
                accessToken,
                account.instagramUserId,
                item.url,
                content
              );
            }
          } else {
            // Carousel post (2-10 items)
            logger.info(`🎠 Publishing Instagram carousel with ${media.length} items for post ${ref.id}`);
            const carouselItems = media.slice(0, 10).map(m => ({
              url: m.url,
              type: (m.type?.toUpperCase() === 'VIDEO' ? 'VIDEO' : 'IMAGE') as 'IMAGE' | 'VIDEO',
            }));

            result = await instagramClient.publishCarousel(
              accessToken,
              account.instagramUserId,
              carouselItems,
              content
            );
          }

          if (!result.success) {
            logger.error(`❌ INSTAGRAM_PUBLISH_FAILED for post ${ref.id}:`, result.error);
            await ref.update({ status: 'failed', failureReason: result.error || 'INSTAGRAM_PUBLISH_FAILED', updatedAt: new Date() });
            await alertPublishFailed({
              userId: uid, accountId, accountHandle: instagramHandle,
              postId: ref.id, channelType: 'instagram',
              error: result.error || 'Instagram publish failed', errorCode: 'INSTAGRAM_PUBLISH_FAILED', isScheduled: true,
            });
            continue;
          }

          postId = result.postId!;
          permalink = result.permalink || null;
          logger.info(`✅ Instagram post published: ${postId}`);

        } catch (instagramError: any) {
          const errorMsg = instagramError?.message || String(instagramError);
          logger.error(`❌ INSTAGRAM_PUBLISH_FAILED for post ${ref.id}:`, errorMsg);
          await ref.update({ status: 'failed', failureReason: errorMsg.slice(0, 200), updatedAt: new Date() });
          await alertPublishFailed({
            userId: uid, accountId, accountHandle: instagramHandle,
            postId: ref.id, channelType: 'instagram',
            error: errorMsg, errorCode: 'INSTAGRAM_PUBLISH_FAILED', isScheduled: true,
          });
          continue;
        }

      } else if (channelType === 'telegram') {
        // ===== TELEGRAM PUBLISHING =====
        logger.info(`📱 Publishing to Telegram for post ${ref.id}`);

        const account = await dao.getTelegramAccount(accountId);
        if (!account) {
          logger.error(`❌ TELEGRAM_ACCOUNT_NOT_FOUND for post ${ref.id}`);
          await ref.update({ status: 'failed', failureReason: 'TELEGRAM_ACCOUNT_NOT_FOUND', updatedAt: new Date() });
          await alertPublishFailed({
            userId: uid, accountId, postId: ref.id, channelType: 'telegram',
            error: 'Telegram account not found', errorCode: 'TELEGRAM_ACCOUNT_NOT_FOUND', isScheduled: true,
          });
          continue;
        }

        const botToken = await dao.getTelegramToken(uid, accountId);
        if (!botToken) {
          logger.error(`❌ TELEGRAM_TOKEN_NOT_FOUND for post ${ref.id}`);
          await ref.update({ status: 'failed', failureReason: 'TELEGRAM_TOKEN_NOT_FOUND', updatedAt: new Date() });
          await alertPublishFailed({
            userId: uid, accountId, accountHandle: account.botUsername || 'Telegram',
            postId: ref.id, channelType: 'telegram',
            error: 'Telegram bot token not found - reconnection required', errorCode: 'TELEGRAM_TOKEN_NOT_FOUND', isScheduled: true,
          });
          continue;
        }

        try {
          const telegramClient = new (await import('../clients/telegramClient')).TelegramClient();
          let result;

          if (media.length > 0) {
            // Send first media with caption
            const firstMedia = media[0];
            if (firstMedia.type === 'video') {
              result = await telegramClient.sendVideo(botToken, account.channelId, firstMedia.url, content);
            } else {
              result = await telegramClient.sendPhoto(botToken, account.channelId, firstMedia.url, content);
            }

            // Send additional media if present
            for (let i = 1; i < media.length; i++) {
              try {
                const mediaItem = media[i];
                if (mediaItem.type === 'video') {
                  await telegramClient.sendVideo(botToken, account.channelId, mediaItem.url);
                } else {
                  await telegramClient.sendPhoto(botToken, account.channelId, mediaItem.url);
                }
              } catch (additionalMediaError) {
                logger.error(`Failed to send additional Telegram media ${i}:`, additionalMediaError);
              }
            }
          } else {
            // Text only
            result = await telegramClient.sendMessage(botToken, account.channelId, content);
          }

          postId = result.message_id.toString();
          permalink = buildTelegramMessageUrl(account.channelId, result.message_id, account.channelUsername);

          logger.info(`✅ Telegram post published: ${postId}`);

        } catch (telegramError: any) {
          const errorMsg = telegramError?.message || String(telegramError);
          logger.error(`❌ TELEGRAM_PUBLISH_FAILED for post ${ref.id}:`, errorMsg);
          await ref.update({ status: 'failed', failureReason: errorMsg.slice(0, 200), updatedAt: new Date() });
          await alertPublishFailed({
            userId: uid, accountId, accountHandle: account.botUsername || 'Telegram',
            postId: ref.id, channelType: 'telegram',
            error: errorMsg, errorCode: 'TELEGRAM_PUBLISH_FAILED', isScheduled: true,
          });
          continue;
        }

      } else {
        logger.error(`❌ UNSUPPORTED_CHANNEL for post ${ref.id}: ${channelType}`);
        await ref.update({ status: 'failed', failureReason: `UNSUPPORTED_CHANNEL: ${channelType}`, updatedAt: new Date() });
        await alertPublishFailed({
          userId: uid, accountId, postId: ref.id, channelType,
          error: `Unsupported channel type: ${channelType}`, errorCode: 'UNSUPPORTED_CHANNEL', isScheduled: true,
        });
        continue;
      }

      // Mark as published (channel-agnostic)
      await ref.update({
        status: 'published',
        publishedAt: new Date(),
        channelPostId: postId,
        permalink: permalink || null,
        updatedAt: new Date(),
      });

      // Track this published post in progress tracking via DAO
      try {
        await dao.updateProgressDoc(uid, {
          appUsageStats: {
            totalPostedBySidecar: admin.firestore.FieldValue.increment(1),
            lastActiveDate: admin.firestore.FieldValue.serverTimestamp(),
          }
        });
      } catch (trackingError) {
        logger.error('Failed to track published post:', trackingError);
      }

      // TODO: Enable when ready to send notifications
      // try {
      //   await notifyPostPublished(uid, channelType, content || '');
      // } catch (notifyError) {
      //   logger.error('Failed to send publish notification:', notifyError);
      // }

      logger.info(`Published scheduled ${channelType} post ${ref.id} for user ${uid}`);
    } catch (err) {
      const reason = String((err as Error)?.message || err).slice(0, 200);
      logger.error('Failed to publish scheduled post', ref.path, reason);
      await ref.update({ status: 'failed', failureReason: reason, updatedAt: new Date() });
      await alertPublishFailed({
        userId: uid,
        accountId: data.accountId || 'unknown',
        postId: ref.id,
        channelType: data.channelType || 'threads',
        error: reason,
        errorCode: 'UNEXPECTED_ERROR',
        isScheduled: true,
      });
      // Send in-app + email notification for failure
      try {
        await notifyPostFailure(
          uid,
          data.channelType || 'threads',
          data.content || '',
          reason,
          data.scheduledFor?.toDate?.() || new Date()
        );
      } catch (notifyError) {
        logger.error('Failed to send failure notification:', notifyError);
      }
    }
  }
});
