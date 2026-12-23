/**
 * Telegram Error Handling Utility
 * Standardizes error responses and reduces code duplication
 */

import { Response } from 'express';
import logger from './logger';

export interface TelegramError {
  code: string;
  message: string;
  statusCode: number;
}

/**
 * Map Telegram client errors to standardized error responses
 */
export function mapTelegramError(error: Error): TelegramError {
  const errorMessage = error.message;

  // Token validation errors
  if (errorMessage.includes('INVALID_TOKEN') || errorMessage.includes('TELEGRAM_INVALID_TOKEN')) {
    return {
      code: 'INVALID_TOKEN',
      message: 'Invalid bot token. Please check your bot token from @BotFather.',
      statusCode: 401,
    };
  }

  // Channel/chat errors
  if (errorMessage.includes('CHAT_NOT_FOUND') || errorMessage.includes('TELEGRAM_CHAT_NOT_FOUND')) {
    return {
      code: 'CHANNEL_NOT_FOUND',
      message: 'Channel not found. Make sure the channel ID is correct.',
      statusCode: 404,
    };
  }

  // Permission errors
  if (errorMessage.includes('BOT_NOT_ADMIN')) {
    return {
      code: 'BOT_NOT_ADMIN',
      message: 'Bot is not an administrator in the channel. Please add the bot as an admin with posting permissions.',
      statusCode: 403,
    };
  }

  // Media errors
  if (errorMessage.includes('INVALID_MEDIA_URL')) {
    return {
      code: 'INVALID_MEDIA_URL',
      message: 'Invalid or insecure media URL provided.',
      statusCode: 400,
    };
  }

  if (errorMessage.includes('SEND_PHOTO_FAILED') || errorMessage.includes('TELEGRAM_SEND_PHOTO_FAILED')) {
    return {
      code: 'MEDIA_UPLOAD_FAILED',
      message: 'Failed to upload photo to Telegram.',
      statusCode: 500,
    };
  }

  if (errorMessage.includes('SEND_VIDEO_FAILED') || errorMessage.includes('TELEGRAM_SEND_VIDEO_FAILED')) {
    return {
      code: 'MEDIA_UPLOAD_FAILED',
      message: 'Failed to upload video to Telegram.',
      statusCode: 500,
    };
  }

  if (errorMessage.includes('SEND_FAILED') || errorMessage.includes('TELEGRAM_SEND_FAILED')) {
    return {
      code: 'PUBLISH_FAILED',
      message: 'Failed to send message to Telegram.',
      statusCode: 500,
    };
  }

  // API errors
  if (errorMessage.includes('TELEGRAM_API_ERROR')) {
    return {
      code: 'TELEGRAM_API_ERROR',
      message: 'Telegram API error. Please try again later.',
      statusCode: 500,
    };
  }

  // Timeout errors
  if (errorMessage.includes('timeout') || errorMessage.includes('AbortError')) {
    return {
      code: 'REQUEST_TIMEOUT',
      message: 'Request to Telegram API timed out. Please try again.',
      statusCode: 504,
    };
  }

  // Generic connection errors
  if (errorMessage.includes('CONNECTION_FAILED')) {
    return {
      code: 'CONNECTION_FAILED',
      message: 'Failed to connect to Telegram. Please check your credentials.',
      statusCode: 400,
    };
  }

  // Network errors
  if (errorMessage.includes('fetch failed') || errorMessage.includes('ECONNREFUSED')) {
    return {
      code: 'NETWORK_ERROR',
      message: 'Network error connecting to Telegram. Please check your connection.',
      statusCode: 503,
    };
  }

  // Default to internal error
  return {
    code: 'INTERNAL_ERROR',
    message: 'An unexpected error occurred.',
    statusCode: 500,
  };
}

/**
 * Send standardized error response
 */
export function sendTelegramError(res: Response, error: Error | TelegramError): void {
  const mappedError = error instanceof Error ? mapTelegramError(error) : error;

  logger.error(`Telegram error [${mappedError.code}]:`, error instanceof Error ? error.message : mappedError.message);

  res.status(mappedError.statusCode).json({
    code: mappedError.code,
    message: mappedError.message,
  });
}

/**
 * Validation error responses
 */
export const ValidationErrors = {
  MISSING_CREDENTIALS: {
    code: 'MISSING_CREDENTIALS',
    message: 'Both botToken and channelId are required',
    statusCode: 400,
  },
  INVALID_BOT_TOKEN: {
    code: 'INVALID_BOT_TOKEN',
    message: 'Invalid bot token format. Please check your token from @BotFather.',
    statusCode: 400,
  },
  INVALID_CHANNEL_ID: {
    code: 'INVALID_CHANNEL_ID',
    message: 'Invalid channel ID format. Use @username or numeric chat ID.',
    statusCode: 400,
  },
  MISSING_ACCOUNT_ID: {
    code: 'MISSING_ACCOUNT_ID',
    message: 'Account ID is required',
    statusCode: 400,
  },
  INVALID_ACCOUNT_ID: {
    code: 'INVALID_ACCOUNT_ID',
    message: 'Invalid account ID format',
    statusCode: 400,
  },
  MISSING_PARAMETERS: {
    code: 'MISSING_PARAMETERS',
    message: 'Required parameters are missing',
    statusCode: 400,
  },
  ACCOUNT_NOT_FOUND: {
    code: 'ACCOUNT_NOT_FOUND',
    message: 'Account not found or access denied',
    statusCode: 404,
  },
  TOKEN_NOT_FOUND: {
    code: 'TOKEN_NOT_FOUND',
    message: 'Bot token not found. Please reconnect your account.',
    statusCode: 401,
  },
  ACCESS_DENIED: {
    code: 'ACCESS_DENIED',
    message: 'Access denied',
    statusCode: 403,
  },
  ACCOUNT_LIMIT_REACHED: (limit: number): TelegramError => ({
    code: 'ACCOUNT_LIMIT_REACHED',
    message: `You've reached your account limit (${limit}). ${limit === 1 ? 'Upgrade to Premium for multiple bots.' : ''}`,
    statusCode: 400,
  }),
  QUOTA_EXCEEDED: {
    code: 'QUOTA_EXCEEDED',
    message: 'This action exceeds your current plan limits. Please upgrade to continue.',
    statusCode: 403,
  },
} as const;
