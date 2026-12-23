/**
 * Telegram Bot API Client
 *
 * Implements Telegram Bot API for channel/group posting.
 * Uses bot tokens from @BotFather for authentication.
 *
 * API Documentation: https://core.telegram.org/bots/api
 */

import {
  IChannelClient,
  ChannelType,
  ChannelUser,
  ChannelPostWithMetrics,
  ChannelMetrics,
  ChannelCredentials,
  TelegramCredentials,
  PublishResult,
  isTelegramCredentials,
} from '../types/channel';
import {
  sanitizeTelegramBotInfo,
  sanitizeTelegramChannelInfo,
  sanitizeTelegramContent,
  validateBotTokenFormat,
  validateMediaUrl,
} from '../utils/inputSanitizer';
import logger from '../utils/logger';
import { buildTelegramMessageUrl } from '../utils/telegramLinks';

// Telegram-specific types
export interface TelegramBotInfo {
  id: number;
  is_bot: boolean;
  first_name: string;
  username: string;
  can_join_groups: boolean;
  can_read_all_group_messages: boolean;
  supports_inline_queries: boolean;
}

export interface TelegramChat {
  id: number;
  type: 'private' | 'group' | 'supergroup' | 'channel';
  title?: string;
  username?: string;
  photo?: {
    small_file_id: string;
    small_file_unique_id: string;
    big_file_id: string;
    big_file_unique_id: string;
  };
  description?: string;
  invite_link?: string;
}

export interface TelegramMessage {
  message_id: number;
  from?: {
    id: number;
    is_bot: boolean;
    first_name: string;
    username?: string;
  };
  chat: TelegramChat;
  date: number;
  text?: string;
  caption?: string;
  photo?: Array<{
    file_id: string;
    file_unique_id: string;
    file_size: number;
    width: number;
    height: number;
  }>;
  video?: {
    file_id: string;
    file_unique_id: string;
    width: number;
    height: number;
    duration: number;
    file_size?: number;
  };
}

export interface TelegramChatMember {
  user: {
    id: number;
    is_bot: boolean;
    first_name: string;
    username?: string;
  };
  status: 'creator' | 'administrator' | 'member' | 'restricted' | 'left' | 'kicked';
  custom_title?: string;
}

export class TelegramClient implements IChannelClient {
  readonly channelType: ChannelType = 'telegram';
  private readonly baseUrl = 'https://api.telegram.org';
  private readonly requestTimeout = 30000; // 30 seconds timeout for Telegram API requests

  /**
   * Create AbortSignal with timeout for fetch requests
   */
  private createTimeoutSignal(): AbortSignal {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), this.requestTimeout);
    return controller.signal;
  }

  /**
   * Get bot information using bot token
   */
  async getBotInfo(botToken: string): Promise<TelegramBotInfo> {
    const response = await fetch(`${this.baseUrl}/bot${botToken}/getMe`, {
      signal: this.createTimeoutSignal(),
    });

    if (!response.ok) {
      // Don't log error text as it may contain sensitive data
      logger.error('Telegram getMe failed:', response.status);

      if (response.status === 401) {
        throw new Error('TELEGRAM_INVALID_TOKEN');
      }

      throw new Error(`TELEGRAM_API_ERROR: ${response.status}`);
    }

    const data = await response.json() as { ok: boolean; result: TelegramBotInfo };

    if (!data.ok) {
      throw new Error('TELEGRAM_API_ERROR: Response not ok');
    }

    // Sanitize bot info to prevent XSS
    const sanitized = sanitizeTelegramBotInfo(data.result);
    return {
      ...data.result,
      id: sanitized.id,
      username: sanitized.username.replace(/^@/, ''), // Remove @ prefix for consistency with API
    };
  }

  /**
   * Get chat information (channel/group details)
   */
  async getChat(botToken: string, chatId: string): Promise<TelegramChat> {
    const response = await fetch(`${this.baseUrl}/bot${botToken}/getChat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        chat_id: chatId,
      }),
      signal: this.createTimeoutSignal(),
    });

    if (!response.ok) {
      // Don't log error text as it may contain sensitive data
      logger.error('Telegram getChat failed:', response.status);

      if (response.status === 400) {
        throw new Error('TELEGRAM_CHAT_NOT_FOUND');
      }

      throw new Error(`TELEGRAM_API_ERROR: ${response.status}`);
    }

    const data = await response.json() as { ok: boolean; result: TelegramChat };

    if (!data.ok) {
      throw new Error('TELEGRAM_API_ERROR: Response not ok');
    }

    // Sanitize channel info to prevent XSS
    const sanitized = sanitizeTelegramChannelInfo(data.result);
    return {
      ...data.result,
      title: sanitized.title,
      username: sanitized.username ? sanitized.username.replace(/^@/, '') : data.result.username,
    };
  }

  /**
   * Get bot's member status in a chat
   */
  async getChatMember(botToken: string, chatId: string, userId: number): Promise<TelegramChatMember> {
    const response = await fetch(`${this.baseUrl}/bot${botToken}/getChatMember`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        chat_id: chatId,
        user_id: userId,
      }),
      signal: this.createTimeoutSignal(),
    });

    if (!response.ok) {
      // Don't log error text as it may contain sensitive data
      logger.error('Telegram getChatMember failed:', response.status);
      throw new Error(`TELEGRAM_API_ERROR: ${response.status}`);
    }

    const data = await response.json() as { ok: boolean; result: TelegramChatMember };

    if (!data.ok) {
      throw new Error('TELEGRAM_API_ERROR: Response not ok');
    }

    return data.result;
  }

  /**
   * Test bot token and channel access
   * Verifies bot can post to the channel
   */
  async testConnection(botToken: string, channelId: string): Promise<{
    botInfo: TelegramBotInfo;
    chatInfo: TelegramChat;
    canPost: boolean;
  }> {
    // Get bot info
    const botInfo = await this.getBotInfo(botToken);

    // Get chat info
    const chatInfo = await this.getChat(botToken, channelId);

    // Check if bot is an administrator in the chat
    const member = await this.getChatMember(botToken, channelId, botInfo.id);
    const canPost = member.status === 'administrator' || member.status === 'creator';

    return {
      botInfo,
      chatInfo,
      canPost,
    };
  }

  /**
   * Send a text message to a channel/group
   */
  async sendMessage(
    botToken: string,
    chatId: string,
    text: string,
    options: {
      parseMode?: 'Markdown' | 'MarkdownV2' | 'HTML';
      disableWebPagePreview?: boolean;
      disableNotification?: boolean;
    } = {}
  ): Promise<TelegramMessage> {
    // Sanitize text content to remove control characters and null bytes
    const sanitizedText = sanitizeTelegramContent(text);

    const response = await fetch(`${this.baseUrl}/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        chat_id: chatId,
        text: sanitizedText,
        parse_mode: options.parseMode,
        disable_web_page_preview: options.disableWebPagePreview,
        disable_notification: options.disableNotification,
      }),
      signal: this.createTimeoutSignal(),
    });

    if (!response.ok) {
      // Don't log error text as it may contain sensitive data
      logger.error('Telegram sendMessage failed:', response.status);
      throw new Error(`TELEGRAM_SEND_FAILED: ${response.status}`);
    }

    const data = await response.json() as { ok: boolean; result: TelegramMessage };

    if (!data.ok) {
      throw new Error('TELEGRAM_SEND_FAILED: Response not ok');
    }

    return data.result;
  }

  /**
   * Send a photo to a channel/group
   */
  async sendPhoto(
    botToken: string,
    chatId: string,
    photoUrl: string,
    caption?: string,
    options: {
      parseMode?: 'Markdown' | 'MarkdownV2' | 'HTML';
      disableNotification?: boolean;
    } = {}
  ): Promise<TelegramMessage> {
    // Validate media URL
    if (!validateMediaUrl(photoUrl)) {
      throw new Error('INVALID_MEDIA_URL: Photo URL is invalid or insecure');
    }

    // Sanitize caption if provided (1024 char limit for captions)
    const sanitizedCaption = caption ? sanitizeTelegramContent(caption, 1024) : undefined;

    const response = await fetch(`${this.baseUrl}/bot${botToken}/sendPhoto`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        chat_id: chatId,
        photo: photoUrl,
        caption: sanitizedCaption,
        parse_mode: options.parseMode,
        disable_notification: options.disableNotification,
      }),
      signal: this.createTimeoutSignal(),
    });

    if (!response.ok) {
      // Don't log error text as it may contain sensitive data
      logger.error('Telegram sendPhoto failed:', response.status);
      throw new Error(`TELEGRAM_SEND_PHOTO_FAILED: ${response.status}`);
    }

    const data = await response.json() as { ok: boolean; result: TelegramMessage };

    if (!data.ok) {
      throw new Error('TELEGRAM_SEND_PHOTO_FAILED: Response not ok');
    }

    return data.result;
  }

  /**
   * Send a video to a channel/group
   */
  async sendVideo(
    botToken: string,
    chatId: string,
    videoUrl: string,
    caption?: string,
    options: {
      parseMode?: 'Markdown' | 'MarkdownV2' | 'HTML';
      disableNotification?: boolean;
    } = {}
  ): Promise<TelegramMessage> {
    // Validate media URL
    if (!validateMediaUrl(videoUrl)) {
      throw new Error('INVALID_MEDIA_URL: Video URL is invalid or insecure');
    }

    // Sanitize caption if provided (1024 char limit for captions)
    const sanitizedCaption = caption ? sanitizeTelegramContent(caption, 1024) : undefined;

    const response = await fetch(`${this.baseUrl}/bot${botToken}/sendVideo`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        chat_id: chatId,
        video: videoUrl,
        caption: sanitizedCaption,
        parse_mode: options.parseMode,
        disable_notification: options.disableNotification,
      }),
      signal: this.createTimeoutSignal(),
    });

    if (!response.ok) {
      // Don't log error text as it may contain sensitive data
      logger.error('Telegram sendVideo failed:', response.status);
      throw new Error(`TELEGRAM_SEND_VIDEO_FAILED: ${response.status}`);
    }

    const data = await response.json() as { ok: boolean; result: TelegramMessage };

    if (!data.ok) {
      throw new Error('TELEGRAM_SEND_VIDEO_FAILED: Response not ok');
    }

    return data.result;
  }

  /**
   * IChannelClient implementation: Get current user info
   */
  async getMe(credentials: ChannelCredentials): Promise<ChannelUser> {
    if (!isTelegramCredentials(credentials)) {
      throw new Error('Invalid credentials type for Telegram');
    }

    const botInfo = await this.getBotInfo(credentials.botToken);
    const chatInfo = await this.getChat(credentials.botToken, credentials.channelId);

    return {
      channelType: 'telegram',
      channelUserId: botInfo.id.toString(),
      handle: botInfo.username,
      displayName: chatInfo.title || botInfo.first_name,
      avatarUrl: undefined, // Telegram Bot API doesn't provide bot avatar URL easily
    };
  }

  /**
   * IChannelClient implementation: Get recent posts
   * Note: Telegram Bot API doesn't support reading channel history
   * This method returns empty array
   */
  async getRecentPosts(
    credentials: ChannelCredentials,
    since: Date,
    limit?: number
  ): Promise<ChannelPostWithMetrics[]> {
    // Telegram Bot API doesn't support reading channel message history
    // Would need MTProto client library for this
    return [];
  }

  /**
   * IChannelClient implementation: Publish text post
   */
  async publishText(
    credentials: ChannelCredentials,
    userId: string,
    text: string
  ): Promise<PublishResult> {
    if (!isTelegramCredentials(credentials)) {
      throw new Error('Invalid credentials type for Telegram');
    }

    try {
      const message = await this.sendMessage(
        credentials.botToken,
        credentials.channelId,
        text,
        { parseMode: 'Markdown' }
      );

      return {
        success: true,
        postId: message.message_id.toString(),
        permalink: this.getMessageUrl(credentials.channelId, message.message_id),
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Telegram publishText error:', errorMessage);
      return {
        success: false,
        error: errorMessage,
      };
    }
  }

  /**
   * Publish a post with media (additional method)
   */
  async publish(
    credentials: ChannelCredentials,
    content: string,
    media?: Array<{ url: string; type: 'photo' | 'video'; altText?: string }>
  ): Promise<PublishResult> {
    if (!isTelegramCredentials(credentials)) {
      throw new Error('Invalid credentials type for Telegram');
    }

    try {
      let message: TelegramMessage;
      const failedMedia: Array<{ index: number; type: string; error: string }> = [];

      if (media && media.length > 0) {
        // Send first media item with caption
        const firstMedia = media[0];
        if (firstMedia.type === 'photo') {
          message = await this.sendPhoto(
            credentials.botToken,
            credentials.channelId,
            firstMedia.url,
            content,
            { parseMode: 'Markdown' }
          );
        } else {
          message = await this.sendVideo(
            credentials.botToken,
            credentials.channelId,
            firstMedia.url,
            content,
            { parseMode: 'Markdown' }
          );
        }

        // Send additional media items if present
        for (let i = 1; i < media.length; i++) {
          const mediaItem = media[i];
          try {
            if (mediaItem.type === 'photo') {
              await this.sendPhoto(
                credentials.botToken,
                credentials.channelId,
                mediaItem.url
              );
            } else {
              await this.sendVideo(
                credentials.botToken,
                credentials.channelId,
                mediaItem.url
              );
            }
          } catch (mediaError) {
            const errorMessage = mediaError instanceof Error ? mediaError.message : 'Unknown error';
            logger.error(`Failed to upload media item ${i}:`, errorMessage);
            failedMedia.push({
              index: i,
              type: mediaItem.type,
              error: errorMessage,
            });
          }
        }
      } else {
        // Send text only
        message = await this.sendMessage(
          credentials.botToken,
          credentials.channelId,
          content,
          { parseMode: 'Markdown' }
        );
      }

      const result: PublishResult = {
        success: true,
        postId: message.message_id.toString(),
        permalink: this.getMessageUrl(credentials.channelId, message.message_id),
      };

      // Add warnings for failed media
      if (failedMedia.length > 0) {
        result.warnings = failedMedia.map(fm =>
          `Media item ${fm.index} (${fm.type}) failed: ${fm.error}`
        );
      }

      return result;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Telegram publish error:', errorMessage);
      return {
        success: false,
        error: errorMessage,
      };
    }
  }

  /**
   * IChannelClient implementation: Get account metrics
   */
  async getMetrics(credentials: ChannelCredentials): Promise<ChannelMetrics> {
    if (!isTelegramCredentials(credentials)) {
      throw new Error('Invalid credentials type for Telegram');
    }

    const chatInfo = await this.getChat(credentials.botToken, credentials.channelId);

    return {
      // Telegram Bot API doesn't provide channel metrics
      views: 0,
      likes: 0,
      replies: 0,
      reposts: 0,
      quotes: 0,
      impressions: 0,
      engagementRate: 0,
    };
  }

  /**
   * Helper: Get message URL
   */
  private getMessageUrl(chatId: string | number, messageId: number): string {
    return buildTelegramMessageUrl(chatId, messageId);
  }

  /**
   * Validate bot token format
   */
  static validateBotToken(token: string): boolean {
    // Telegram bot token format: 123456789:ABCdefGHIjklMNOpqrsTUVwxyz
    return /^\d{8,10}:[A-Za-z0-9_-]{35,}$/.test(token);
  }

  /**
   * Validate channel ID format
   */
  static validateChannelId(channelId: string): boolean {
    // @username or -100... or numeric
    return /^@[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(channelId) || /^-?\d+$/.test(channelId);
  }
}

export default TelegramClient;
