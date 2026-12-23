/**
 * Telegram Routes
 *
 * Handles Telegram bot connection, disconnection, and publishing.
 * Uses Bot API with bot tokens from @BotFather.
 */

import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO } from '../dao/firestore';
import { TelegramClient } from '../clients/telegramClient';
import { buildTelegramMessageUrl } from '../utils/telegramLinks';
import { strictRateLimit, standardRateLimit, lenientRateLimit } from '../middleware/rateLimiter';
import { validateBotTokenFormat, sanitizeTelegramChannelId } from '../utils/inputSanitizer';
import { sendTelegramError, ValidationErrors } from '../utils/telegramErrorHandler';
import logger from '../utils/logger';

export function createTelegramRoutes(dao: FirestoreDAO): Router {
  const router = Router();
  const telegramClient = new TelegramClient();

  /**
   * POST /telegram/connect
   *
   * Connect a Telegram bot using bot token and channel ID.
   * Telegram uses bot tokens from @BotFather for API access.
   *
   * Body: { botToken: string, channelId: string, isPrimary?: boolean }
   */
  router.post('/connect', strictRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const { botToken, channelId, isPrimary } = req.body;
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      // Validate input
      if (!botToken || !channelId) {
        return sendTelegramError(res, ValidationErrors.MISSING_CREDENTIALS);
      }

      // Validate bot token format
      if (!validateBotTokenFormat(botToken)) {
        return sendTelegramError(res, ValidationErrors.INVALID_BOT_TOKEN);
      }

      // Sanitize channel ID
      const sanitizedChannelId = sanitizeTelegramChannelId(channelId);
      if (!sanitizedChannelId) {
        return sendTelegramError(res, ValidationErrors.INVALID_CHANNEL_ID);
      }

      // Check account limits
      const limits = await dao.getChannelAccountLimits(userId, 'telegram');
      if (!limits.canAddMore) {
        return sendTelegramError(res, ValidationErrors.ACCOUNT_LIMIT_REACHED(limits.limit));
      }

      // Test bot token and channel access
      logger.info(`Connecting Telegram bot for user [REDACTED]`);
      let connectionTest;
      try {
        connectionTest = await telegramClient.testConnection(botToken, sanitizedChannelId);
      } catch (error) {
        logger.error('Telegram connection test failed');
        return sendTelegramError(res, error as Error);
      }

      // Check if bot can post to the channel
      if (!connectionTest.canPost) {
        return sendTelegramError(res, {
          code: 'BOT_NOT_ADMIN',
          message: 'Bot is not an administrator in the channel. Please add the bot as an admin with posting permissions.',
          statusCode: 403,
        });
      }

      // Save account to Firestore
      const accountId = await dao.addTelegramAccount(userId, {
        id: connectionTest.botInfo.id,
        username: connectionTest.botInfo.username,
      }, {
        id: sanitizedChannelId,
        title: connectionTest.chatInfo.title,
        username: connectionTest.chatInfo.username,
      }, {
        botToken,
      }, {
        isPrimary: isPrimary === true,
      });

      logger.info(`Telegram bot connected successfully`);

      res.json({
        success: true,
        account: {
          id: accountId,
          accountId: accountId,
          handle: connectionTest.botInfo.username,
          botUsername: connectionTest.botInfo.username,
          channelId: sanitizedChannelId,
          channelTitle: connectionTest.chatInfo.title,
          channelUsername: connectionTest.chatInfo.username,
          channelType: 'telegram',
          isPrimary: isPrimary === true,
        },
      });
    } catch (error) {
      sendTelegramError(res, error as Error);
    }
  });

  /**
   * POST /telegram/disconnect
   *
   * Disconnect a Telegram bot
   * Body: { accountId: string }
   */
  router.post('/disconnect', standardRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const { accountId } = req.body;
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      if (!accountId) {
        return sendTelegramError(res, ValidationErrors.MISSING_ACCOUNT_ID);
      }

      // Extract userId from accountId format: userId_botId_channelId
      const sep = accountId.indexOf('_');
      if (sep === -1) {
        return sendTelegramError(res, ValidationErrors.INVALID_ACCOUNT_ID);
      }

      const userIdFromAccount = accountId.slice(0, sep);

      // Validate extracted userId format (Firebase UIDs are 28 chars alphanumeric)
      if (!userIdFromAccount || userIdFromAccount.length < 20) {
        return sendTelegramError(res, ValidationErrors.INVALID_ACCOUNT_ID);
      }

      // Verify account belongs to authenticated user
      if (userIdFromAccount !== userId) {
        logger.warn(`Unauthorized Telegram disconnect attempt detected`);
        return sendTelegramError(res, ValidationErrors.ACCESS_DENIED);
      }

      await dao.removeTelegramAccount(userId, accountId);

      res.json({ success: true });
    } catch (error) {
      logger.error('Telegram disconnect error:', error);
      sendTelegramError(res, error as Error);
    }
  });

  /**
   * GET /telegram/accounts
   *
   * List all connected Telegram bots for the user
   */
  router.get('/accounts', lenientRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      const allAccounts = await dao.getUserTelegramAccounts(userId);
      const accounts = allAccounts.filter(account => account.status !== 'disconnected');
      const limits = await dao.getChannelAccountLimits(userId, 'telegram');

      res.json({
        accounts: accounts.map(account => {
          const accountId = `${userId}_${account.botId}_${account.channelId}`;
          return {
            id: accountId,
            accountId: accountId,
            handle: account.botUsername,
            botUsername: account.botUsername,
            channelId: account.channelId,
            channelTitle: account.channelTitle,
            channelUsername: account.channelUsername,
            status: account.status,
            isPrimary: account.isPrimary,
            channelType: 'telegram',
            connectedAt: account.connectedAt,
            lastSyncedAt: account.lastSyncedAt,
          };
        }),
        limits,
      });
    } catch (error) {
      logger.error('Telegram accounts list error:', error);
      sendTelegramError(res, error as Error);
    }
  });

  /**
   * POST /telegram/publish
   *
   * Publish a message to Telegram channel
   * Body: {
   *   accountId: string,
   *   text: string,
   *   media?: Array<{ url: string, type: 'photo' | 'video' }>,
   *   parseMode?: 'Markdown' | 'HTML',
   *   disableWebPagePreview?: boolean,
   *   disableNotification?: boolean
   * }
   */
  router.post('/publish', strictRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const {
        accountId,
        text,
        media = [],
        parseMode = 'Markdown',
        disableWebPagePreview = false,
        disableNotification = false,
      } = req.body;
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      if (!accountId || !text) {
        return sendTelegramError(res, {
          ...ValidationErrors.MISSING_PARAMETERS,
          message: 'accountId and text are required',
        });
      }

      // Get account and token
      const account = await dao.getTelegramAccount(accountId);
      if (!account || account.userId !== userId) {
        return sendTelegramError(res, ValidationErrors.ACCOUNT_NOT_FOUND);
      }

      // Verify subscription allows using this account
      // Free users can only use 1 account, Premium users can use up to 3
      const limits = await dao.getChannelAccountLimits(userId, 'telegram');
      const userAccounts = await dao.getUserTelegramAccounts(userId);
      const activeAccounts = userAccounts.filter(acc => acc.status === 'active');

      // Check if this account is within the user's allowed quota
      // Sort by connectedAt to determine which accounts are within quota
      const sortedAccounts = activeAccounts.sort((a, b) =>
        new Date(a.connectedAt).getTime() - new Date(b.connectedAt).getTime()
      );
      const allowedAccountIds = sortedAccounts.slice(0, limits.limit).map(acc => acc.accountId);

      if (!allowedAccountIds.includes(accountId)) {
        return sendTelegramError(res, {
          ...ValidationErrors.QUOTA_EXCEEDED,
          message: 'This account exceeds your plan limit. Please upgrade to Premium or disconnect unused accounts.',
        });
      }

      const botToken = await dao.getTelegramToken(userId, accountId);
      if (!botToken) {
        return sendTelegramError(res, ValidationErrors.TOKEN_NOT_FOUND);
      }

      // Publish message
      let message;
      const failedMedia: Array<{ index: number; url: string; type: string; error: string }> = [];

      if (media && media.length > 0) {
        // Send first media with caption
        const firstMedia = media[0];
        if (firstMedia.type === 'photo') {
          message = await telegramClient.sendPhoto(
            botToken,
            account.channelId,
            firstMedia.url,
            text,
            { parseMode, disableNotification }
          );
        } else {
          message = await telegramClient.sendVideo(
            botToken,
            account.channelId,
            firstMedia.url,
            text,
            { parseMode, disableNotification }
          );
        }

        // Send additional media if present
        for (let i = 1; i < media.length; i++) {
          const mediaItem = media[i];
          try {
            if (mediaItem.type === 'photo') {
              await telegramClient.sendPhoto(botToken, account.channelId, mediaItem.url);
            } else {
              await telegramClient.sendVideo(botToken, account.channelId, mediaItem.url);
            }
          } catch (mediaError) {
            const errorMessage = mediaError instanceof Error ? mediaError.message : 'Unknown error';
            logger.error(`Failed to upload media item ${i}:`, errorMessage);
            failedMedia.push({
              index: i,
              url: '[REDACTED]',
              type: mediaItem.type,
              error: errorMessage,
            });
          }
        }
      } else {
        // Send text only
        message = await telegramClient.sendMessage(
          botToken,
          account.channelId,
          text,
          { parseMode, disableWebPagePreview, disableNotification }
        );
      }

      // Update sync time
      await dao.updateTelegramAccountSyncTime(userId, accountId);

      // Construct message URL, ensuring proper type handling for channelId
      const messageUrl = buildTelegramMessageUrl(account.channelId, message.message_id, account.channelUsername);

      const response: any = {
        success: true,
        message: {
          id: message.message_id.toString(),
          url: messageUrl,
          postedAt: new Date(message.date * 1000),
        },
      };

      // Include failed media information if any
      if (failedMedia.length > 0) {
        response.warnings = {
          failedMedia: failedMedia.length,
          details: failedMedia.map(fm => ({
            index: fm.index,
            type: fm.type,
            error: fm.error,
          })),
          message: `Primary content published successfully, but ${failedMedia.length} additional media item(s) failed to upload.`,
        };
      }

      res.json(response);
    } catch (error) {
      logger.error('Telegram publish error:', error);
      sendTelegramError(res, error as Error);
    }
  });

  /**
   * POST /telegram/test-connection
   *
   * Test bot token and channel access without saving
   * Body: { botToken: string, channelId: string }
   */
  router.post('/test-connection', strictRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const { botToken, channelId } = req.body;

      if (!botToken || !channelId) {
        return sendTelegramError(res, {
          ...ValidationErrors.MISSING_PARAMETERS,
          message: 'Both botToken and channelId are required',
        });
      }

      // Validate bot token format
      if (!validateBotTokenFormat(botToken)) {
        return sendTelegramError(res, ValidationErrors.INVALID_BOT_TOKEN);
      }

      // Sanitize channel ID
      const sanitizedChannelId = sanitizeTelegramChannelId(channelId);
      if (!sanitizedChannelId) {
        return sendTelegramError(res, ValidationErrors.INVALID_CHANNEL_ID);
      }

      const connectionTest = await telegramClient.testConnection(botToken, sanitizedChannelId);

      res.json({
        success: true,
        botInfo: connectionTest.botInfo,
        chatInfo: connectionTest.chatInfo,
        canPost: connectionTest.canPost,
      });
    } catch (error) {
      logger.error('Telegram test connection error');
      sendTelegramError(res, error as Error);
    }
  });

  /**
   * POST /telegram/set-primary
   *
   * Set a Telegram bot as primary
   * Body: { accountId: string }
   */
  router.post('/set-primary', standardRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const { accountId } = req.body;
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      if (!accountId) {
        return sendTelegramError(res, ValidationErrors.MISSING_ACCOUNT_ID);
      }

      // Verify account belongs to user
      const account = await dao.getTelegramAccount(accountId);
      if (!account || account.userId !== userId) {
        return sendTelegramError(res, ValidationErrors.ACCOUNT_NOT_FOUND);
      }

      await dao.setPrimaryTelegramAccount(userId, accountId);

      res.json({ success: true });
    } catch (error) {
      logger.error('Telegram set primary error:', error);
      sendTelegramError(res, error as Error);
    }
  });

  return router;
}

export default createTelegramRoutes;
