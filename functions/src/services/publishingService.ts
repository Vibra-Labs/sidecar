/**
 * Publishing Service
 *
 * Shared logic for publishing posts to social platforms.
 * Used by both the scheduler and the publish-now endpoint.
 */

import { ThreadsAPIClient } from '../clients/threadsClient';
import { BlueskyClient } from '../clients/blueskyClient';
import { FacebookAPIClient } from '../clients/facebookClient';
import { InstagramAPIClient } from '../clients/instagramClient';
import { MastodonClient } from '../clients/mastodonClient';
import { TelegramClient } from '../clients/telegramClient';
import { buildTelegramMessageUrl } from '../utils/telegramLinks';
import { FirestoreDAO } from '../dao/firestore';
import { refreshAccessToken } from '../utils/oauth';
import logger from '../utils/logger';
import { ChannelType, BlueskySessionTokens } from '../types/channel';
import { createBlueskyCredentials } from '../clients/channelClientFactory';
import { formatFriendlyError } from '../utils/errorMessages';
import * as admin from 'firebase-admin';

// Channel clients (singleton instances)
const threadsClient = new ThreadsAPIClient();
const blueskyClient = new BlueskyClient();
const facebookClient = new FacebookAPIClient();
const instagramClient = new InstagramAPIClient();
const mastodonClient = new MastodonClient();
const telegramClient = new TelegramClient();

export interface PublishRequest {
  userId: string;
  accountId: string;
  channelType: ChannelType;
  content: string;
  media?: Array<{ url: string; type?: string }>;
}

export interface PublishResult {
  success: boolean;
  postId?: string;
  permalink?: string;
  error?: string;
  errorCode?: string;
}

/**
 * Publish a post immediately to the specified channel
 */
export async function publishPost(
  dao: FirestoreDAO,
  request: PublishRequest,
  clientSecret?: string
): Promise<PublishResult> {
  const { userId, accountId, channelType, content, media = [] } = request;

  logger.info(`📝 Publishing post to ${channelType} (accountId: ${accountId}, media: ${media.length} items)`);

  try {
    // ===== THREADS PUBLISHING =====
    if (channelType === 'threads') {
      return await publishToThreads(dao, userId, accountId, content, media, clientSecret);
    }

    // ===== BLUESKY PUBLISHING =====
    if (channelType === 'bluesky') {
      return await publishToBluesky(dao, userId, accountId, content, media);
    }

    // ===== FACEBOOK PUBLISHING =====
    if (channelType === 'facebook') {
      return await publishToFacebook(dao, userId, accountId, content, media);
    }

    // ===== INSTAGRAM PUBLISHING =====
    if (channelType === 'instagram') {
      return await publishToInstagram(dao, userId, accountId, content, media);
    }

    // ===== MASTODON PUBLISHING =====
    if (channelType === 'mastodon') {
      return await publishToMastodon(dao, userId, accountId, content, media);
    }

    // ===== TELEGRAM PUBLISHING =====
    if (channelType === 'telegram') {
      return await publishToTelegram(dao, userId, accountId, content, media);
    }

    // Unsupported channel
    return {
      success: false,
      error: `Unsupported channel type: ${channelType}`,
      errorCode: 'UNSUPPORTED_CHANNEL',
    };

  } catch (error: any) {
    logger.error(`Failed to publish to ${channelType}:`, error);
    return {
      success: false,
      error: String(error?.message || error).slice(0, 200),
      errorCode: 'PUBLISH_ERROR',
    };
  }
}

/**
 * Publish to Threads
 */
async function publishToThreads(
  dao: FirestoreDAO,
  userId: string,
  accountId: string,
  content: string,
  media: Array<{ url: string; type?: string }>,
  clientSecret?: string
): Promise<PublishResult> {
  logger.info(`🧵 Fetching Threads account: ${accountId}`);
  const account = await dao.getThreadsAccount(accountId);

  if (!account) {
    logger.error(`❌ Threads account not found: ${accountId}`);
    return { success: false, error: 'Account not found', errorCode: 'ACCOUNT_NOT_FOUND' };
  }

  // Get or refresh token
  let token = await dao.getValidTokenForAccount(userId, accountId);

  if (!token) {
    logger.info(`⚠️ No valid token for Threads account ${accountId}. Attempting refresh...`);
    const tokenForRefresh = await dao.getTokenForRefresh(userId, accountId);

    if (!tokenForRefresh) {
      return { success: false, error: 'No token available. Please reconnect your account.', errorCode: 'NO_TOKEN' };
    }

    if (!clientSecret) {
      clientSecret = process.env.THREADS_CLIENT_SECRET;
    }

    if (!clientSecret) {
      return { success: false, error: 'Missing client secret for token refresh', errorCode: 'MISSING_CLIENT_SECRET' };
    }

    try {
      const refreshedToken = await refreshAccessToken({
        clientSecret,
        accessToken: tokenForRefresh.accessToken,
      });

      if (refreshedToken.accessToken) {
        const refreshExpiresAt = new Date(Date.now() + refreshedToken.expiresIn * 1000);
        await dao.saveThreadsToken(userId, accountId, refreshedToken.accessToken, ['threads_basic'], refreshExpiresAt);
        token = refreshedToken.accessToken;
        logger.info(`✅ Token refreshed successfully`);
      } else {
        return { success: false, error: 'Token refresh failed', errorCode: 'TOKEN_REFRESH_FAILED' };
      }
    } catch (refreshError) {
      logger.error(`❌ Token refresh error:`, refreshError);
      return { success: false, error: 'Token refresh failed', errorCode: 'TOKEN_REFRESH_ERROR' };
    }
  }

  // Publish based on media type
  // Using the new publish methods that properly wait for container readiness
  let postId: string;

  if (media.length === 0) {
    // Text-only post
    const result = await threadsClient.publishText(token, account.threadsUserId, content);
    postId = result.postId;
  } else if (media.length === 1) {
    // Single image post - uses proper container status waiting
    logger.info(`🖼️ Publishing single image to Threads`);
    const result = await threadsClient.publishImage(
      token,
      account.threadsUserId,
      media[0].url,
      content
    );
    postId = result.postId;
  } else {
    // Carousel post - waits for all containers to be ready
    logger.info(`🎠 Publishing carousel with ${media.length} images to Threads`);
    const imageUrls = media.map(item => item.url);
    const result = await threadsClient.publishCarousel(
      token,
      account.threadsUserId,
      imageUrls,
      content
    );
    postId = result.postId;
  }

  const permalink = await threadsClient.getPermalink(token, postId);

  return {
    success: true,
    postId,
    permalink: permalink || undefined,
  };
}

/**
 * Publish to Bluesky
 */
async function publishToBluesky(
  dao: FirestoreDAO,
  userId: string,
  accountId: string,
  content: string,
  media: Array<{ url: string; type?: string }>
): Promise<PublishResult> {
  const account = await dao.getBlueskyAccount(accountId);

  if (!account) {
    return { success: false, error: 'Account not found', errorCode: 'ACCOUNT_NOT_FOUND' };
  }

  const storedToken = await dao.getBlueskyToken(userId, accountId);

  if (!storedToken) {
    return { success: false, error: 'No token available. Please reconnect your account.', errorCode: 'NO_BLUESKY_TOKEN' };
  }

  const credentials = createBlueskyCredentials(account.handle, {
    did: account.blueskyDid,
    accessJwt: storedToken.accessJwt,
    refreshJwt: storedToken.refreshJwt,
    appPassword: storedToken.appPassword,
    onSessionUpdate: (tokens: BlueskySessionTokens) => dao.updateBlueskySession(userId, accountId, tokens),
  });

  let result;
  if (media.length > 0) {
    const imageUrls = media.slice(0, 4).map(m => m.url);
    logger.info(`🖼️ Publishing Bluesky post with ${imageUrls.length} images`);
    result = await blueskyClient.publishWithImages(credentials, account.blueskyDid, content, imageUrls);
  } else {
    result = await blueskyClient.publishText(credentials, account.blueskyDid, content);
  }

  if (!result.success) {
    return { success: false, error: result.error || 'Bluesky publish failed', errorCode: 'BLUESKY_PUBLISH_FAILED' };
  }

  return {
    success: true,
    postId: result.postId,
    permalink: result.permalink || undefined,
  };
}

/**
 * Publish to Facebook
 */
async function publishToFacebook(
  dao: FirestoreDAO,
  userId: string,
  accountId: string,
  content: string,
  media: Array<{ url: string; type?: string }>
): Promise<PublishResult> {
  // For Facebook, accountId format is userId_pageId
  const pageId = accountId.includes('_') ? accountId.split('_').pop() : accountId;

  if (!pageId) {
    return { success: false, error: 'Invalid Facebook page ID', errorCode: 'INVALID_PAGE_ID' };
  }

  logger.info(`📘 Fetching Facebook page: ${pageId} for user ${userId}`);
  const page = await dao.getFacebookPage(userId, pageId);

  if (!page) {
    logger.error(`❌ Facebook page not found: ${pageId}`);
    return { success: false, error: 'Facebook page not found', errorCode: 'PAGE_NOT_FOUND' };
  }

  if (!page.accessToken) {
    return { success: false, error: 'No access token for Facebook page. Please reconnect.', errorCode: 'NO_PAGE_TOKEN' };
  }

  try {
    let postId: string;

    if (media.length === 0) {
      // Text-only post
      logger.info(`📝 Publishing text-only post to Facebook page ${page.name}`);
      const result = await facebookClient.publishPost(pageId, page.accessToken, content);
      postId = result.postId;
    } else if (media.length === 1) {
      // Single photo post
      logger.info(`🖼️ Publishing single photo post to Facebook page ${page.name}`);
      const result = await facebookClient.publishPhoto(pageId, page.accessToken, media[0].url, content);
      postId = result.postId;
    } else {
      // Multiple photos - publish first one with caption for now
      logger.info(`🖼️ Publishing photo post to Facebook page ${page.name} (first of ${media.length} images)`);
      const result = await facebookClient.publishPhoto(pageId, page.accessToken, media[0].url, content);
      postId = result.postId;
    }

    // Generate permalink
    const permalink = `https://www.facebook.com/${postId.replace('_', '/posts/')}`;

    logger.info(`✅ Successfully published to Facebook: ${postId}`);

    return {
      success: true,
      postId,
      permalink,
    };
  } catch (error: any) {
    logger.error(`❌ Facebook publish error:`, error);

    if (error.message?.includes('FACEBOOK_PUBLISH_FAILED')) {
      return {
        success: false,
        error: 'Failed to publish to Facebook. Please check your page permissions.',
        errorCode: 'FACEBOOK_API_ERROR',
      };
    }

    return {
      success: false,
      error: error.message || 'Facebook publish failed',
      errorCode: 'FACEBOOK_PUBLISH_FAILED',
    };
  }
}

/**
 * Publish to Instagram
 */
async function publishToInstagram(
  dao: FirestoreDAO,
  userId: string,
  accountId: string,
  content: string,
  media: Array<{ url: string; type?: string }>
): Promise<PublishResult> {
  logger.info(`📸 Fetching Instagram account: ${accountId}`);
  const account = await dao.getInstagramAccount(accountId);

  if (!account) {
    logger.error(`❌ Instagram account not found: ${accountId}`);
    return { success: false, error: 'Account not found', errorCode: 'ACCOUNT_NOT_FOUND' };
  }

  if (account.status !== 'active') {
    return { success: false, error: 'Account is not active', errorCode: 'ACCOUNT_INACTIVE' };
  }

  // Instagram requires at least one media item
  if (!media || media.length === 0) {
    return { success: false, error: 'Instagram requires at least one image or video', errorCode: 'MEDIA_REQUIRED' };
  }

  // Get or refresh token
  let accessToken = await dao.getValidInstagramToken(userId, accountId);

  if (!accessToken) {
    logger.info(`⚠️ No valid token for Instagram account ${accountId}. Attempting refresh...`);
    const tokenData = await dao.getInstagramToken(userId, accountId);

    if (!tokenData?.accessToken) {
      return { success: false, error: 'No token available. Please reconnect your account.', errorCode: 'NO_TOKEN' };
    }

    try {
      const refreshedToken = await instagramClient.refreshLongLivedToken(tokenData.accessToken);
      const newExpiresAt = new Date(Date.now() + refreshedToken.expires_in * 1000);
      await dao.updateInstagramToken(userId, accountId, refreshedToken.access_token, newExpiresAt);
      accessToken = refreshedToken.access_token;
      logger.info(`✅ Instagram token refreshed successfully`);
    } catch (refreshError) {
      logger.error(`❌ Instagram token refresh error:`, refreshError);
      return { success: false, error: 'Token refresh failed. Please reconnect your account.', errorCode: 'TOKEN_REFRESH_ERROR' };
    }
  }

  // Publish based on media type and count
  let result;

  if (media.length === 1) {
    const item = media[0];
    const isVideo = item.type?.toUpperCase() === 'VIDEO' || item.type?.toUpperCase() === 'REELS';

    if (isVideo) {
      logger.info(`🎬 Publishing Instagram video`);
      result = await instagramClient.publishVideo(
        accessToken,
        account.instagramUserId,
        item.url,
        content
      );
    } else {
      logger.info(`🖼️ Publishing Instagram image`);
      result = await instagramClient.publishImage(
        accessToken,
        account.instagramUserId,
        item.url,
        content
      );
    }
  } else {
    // Carousel post (2-10 items)
    logger.info(`🎠 Publishing Instagram carousel with ${media.length} items`);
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
    return { success: false, error: result.error || 'Instagram publish failed', errorCode: 'INSTAGRAM_PUBLISH_FAILED' };
  }

  return {
    success: true,
    postId: result.postId,
    permalink: result.permalink || undefined,
  };
}

/**
 * Publish to Mastodon
 */
async function publishToMastodon(
  dao: FirestoreDAO,
  userId: string,
  accountId: string,
  content: string,
  media: Array<{ url: string; type?: string }>
): Promise<PublishResult> {
  logger.info(`🐘 Fetching Mastodon account: ${accountId}`);
  const account = await dao.getMastodonAccount(accountId);

  if (!account) {
    logger.error(`❌ Mastodon account not found: ${accountId}`);
    return { success: false, error: 'Account not found', errorCode: 'ACCOUNT_NOT_FOUND' };
  }

  // Check account status
  if (account.status && account.status !== 'active') {
    logger.error(`❌ Mastodon account not active: ${accountId} (status: ${account.status})`);
    return { success: false, error: 'Account is not active. Please reconnect.', errorCode: 'ACCOUNT_INACTIVE' };
  }

  // Get token
  const tokenData = await dao.getMastodonToken(userId, accountId);
  if (!tokenData?.accessToken) {
    logger.error(`❌ No token for Mastodon account ${accountId}`);
    return { success: false, error: 'Account credentials not found. Please reconnect.', errorCode: 'NO_TOKEN' };
  }

  try {
    // Upload media if provided
    let mediaIds: string[] = [];
    if (media && media.length > 0) {
      logger.info(`📷 Uploading ${media.length} media items to Mastodon`);
      for (const item of media.slice(0, 4)) { // Max 4 images for Mastodon
        try {
          const uploaded = await mastodonClient.uploadMedia(
            account.instance,
            tokenData.accessToken,
            item.url
          );
          mediaIds.push(uploaded.id);
          logger.info(`✅ Uploaded media: ${uploaded.id}`);
        } catch (uploadError) {
          logger.error(`⚠️ Failed to upload media:`, uploadError);
          // Continue without this media item
        }
      }
    }

    // Post status
    logger.info(`📝 Posting to Mastodon: ${content.substring(0, 50)}...`);
    const status = await mastodonClient.postStatus(
      account.instance,
      tokenData.accessToken,
      {
        status: content,
        visibility: 'public',
        mediaIds: mediaIds.length > 0 ? mediaIds : undefined,
      }
    );

    logger.info(`✅ Published Mastodon post: ${status.id}`);

    return {
      success: true,
      postId: status.id,
      permalink: status.url || undefined,
    };
  } catch (error: any) {
    logger.error(`❌ Mastodon publish error:`, error);
    const technicalError = error.message || 'Failed to publish to Mastodon';
    return {
      success: false,
      error: formatFriendlyError(technicalError, 'mastodon'),
      errorCode: 'MASTODON_PUBLISH_FAILED',
    };
  }
}

/**
 * Publish to Telegram
 */
async function publishToTelegram(
  dao: FirestoreDAO,
  userId: string,
  accountId: string,
  content: string,
  media: Array<{ url: string; type?: string }>
): Promise<PublishResult> {
  logger.info(`📱 Fetching Telegram account: ${accountId}`);
  const account = await dao.getTelegramAccount(accountId);

  if (!account) {
    logger.error(`❌ Telegram account not found: ${accountId}`);
    return { success: false, error: 'Account not found', errorCode: 'ACCOUNT_NOT_FOUND' };
  }

  // Check account status
  if (account.status && account.status !== 'active') {
    logger.error(`❌ Telegram account not active: ${accountId} (status: ${account.status})`);
    return { success: false, error: 'Account is not active. Please reconnect.', errorCode: 'ACCOUNT_INACTIVE' };
  }

  // Verify subscription allows using this account (prevents bypassing limits via scheduler)
  const limits = await dao.getChannelAccountLimits(userId, 'telegram');
  const userAccounts = await dao.getUserTelegramAccounts(userId);
  const activeAccounts = userAccounts.filter(acc => acc.status === 'active');

  // Sort by connectedAt to determine which accounts are within quota
  const sortedAccounts = activeAccounts.sort((a, b) => {
    const aTime = a.connectedAt ? new Date(a.connectedAt).getTime() : 0;
    const bTime = b.connectedAt ? new Date(b.connectedAt).getTime() : 0;
    return aTime - bTime;
  });
  const allowedAccountIds = sortedAccounts.slice(0, limits.limit).map(acc => acc.accountId);

  if (!allowedAccountIds.includes(accountId)) {
    logger.error(`❌ Account ${accountId} exceeds user's plan limit (${limits.limit})`);
    return {
      success: false,
      error: 'This account exceeds your plan limit. Please upgrade or disconnect unused accounts.',
      errorCode: 'QUOTA_EXCEEDED',
    };
  }

  // Get bot token
  const botToken = await dao.getTelegramToken(userId, accountId);
  if (!botToken) {
    logger.error(`❌ No token for Telegram account ${accountId}`);
    return { success: false, error: 'Bot token not found. Please reconnect.', errorCode: 'NO_TOKEN' };
  }

  try {
    let result;

    if (media && media.length > 0) {
      // Send first media with caption
      const firstMedia = media[0];
      const isVideo = firstMedia.type?.toLowerCase() === 'video';

      if (isVideo) {
        logger.info(`🎬 Publishing Telegram video with caption`);
        const message = await telegramClient.sendVideo(
          botToken,
          account.channelId,
          firstMedia.url,
          content,
          { parseMode: 'Markdown' }
        );
        result = { postId: message.message_id.toString() };
      } else {
        logger.info(`🖼️ Publishing Telegram photo with caption`);
        const message = await telegramClient.sendPhoto(
          botToken,
          account.channelId,
          firstMedia.url,
          content,
          { parseMode: 'Markdown' }
        );
        result = { postId: message.message_id.toString() };
      }

      // Send additional media items if present
      for (let i = 1; i < media.length; i++) {
        const mediaItem = media[i];
        const isVideo = mediaItem.type?.toLowerCase() === 'video';

        try {
          if (isVideo) {
            await telegramClient.sendVideo(botToken, account.channelId, mediaItem.url);
          } else {
            await telegramClient.sendPhoto(botToken, account.channelId, mediaItem.url);
          }
        } catch (mediaError) {
          logger.error(`⚠️ Failed to send additional media item ${i}:`, mediaError);
          // Continue - main post already sent
        }
      }
    } else {
      // Text-only post
      logger.info(`📝 Publishing text-only post to Telegram`);
      const message = await telegramClient.sendMessage(
        botToken,
        account.channelId,
        content,
        { parseMode: 'Markdown' }
      );
      result = { postId: message.message_id.toString() };
    }

    // Update sync time
    await dao.updateTelegramAccountSyncTime(userId, accountId);

    // Generate permalink
    const permalink = buildTelegramMessageUrl(account.channelId, result.postId, account.channelUsername);

    logger.info(`✅ Published Telegram post: ${result.postId}`);

    return {
      success: true,
      postId: result.postId,
      permalink,
    };
  } catch (error: any) {
    logger.error(`❌ Telegram publish error:`, error);
    return {
      success: false,
      error: error.message || 'Failed to publish to Telegram',
      errorCode: 'TELEGRAM_PUBLISH_FAILED',
    };
  }
}

/**
 * Track a published post in user's progress
 */
export async function trackPublishedPost(db: admin.firestore.Firestore, userId: string): Promise<void> {
  try {
    const progressRef = db.collection('progress').doc(userId);
    await progressRef.set({
      appUsageStats: {
        totalPostedBySidecar: admin.firestore.FieldValue.increment(1),
        lastActiveDate: admin.firestore.FieldValue.serverTimestamp(),
      }
    }, { merge: true });
  } catch (error) {
    logger.error('Failed to track published post:', error);
  }
}
