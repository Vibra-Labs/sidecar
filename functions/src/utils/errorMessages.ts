/**
 * User-Friendly Error Messages
 *
 * Maps technical error codes and messages to human-readable descriptions.
 * Used to provide helpful feedback to users when operations fail.
 */

export interface FriendlyError {
  /** User-friendly message to display */
  message: string;
  /** Suggested action for the user */
  action?: string;
  /** Whether this is a temporary/transient issue */
  isTemporary: boolean;
  /** Whether the user should retry */
  shouldRetry: boolean;
}

/**
 * Platform-specific error patterns and their friendly messages
 */
const errorPatterns: Array<{
  pattern: RegExp;
  getFriendlyError: (match: RegExpMatchArray, platform?: string) => FriendlyError;
}> = [
  // Server errors (5xx)
  {
    pattern: /:\s*503$/,
    getFriendlyError: (_, platform) => ({
      message: `${platform || 'The service'} is temporarily unavailable.`,
      action: 'This is usually resolved within a few minutes. We\'ll retry automatically.',
      isTemporary: true,
      shouldRetry: true,
    }),
  },
  {
    pattern: /:\s*502$/,
    getFriendlyError: (_, platform) => ({
      message: `${platform || 'The service'} is experiencing connectivity issues.`,
      action: 'Please try again in a few minutes.',
      isTemporary: true,
      shouldRetry: true,
    }),
  },
  {
    pattern: /:\s*504$/,
    getFriendlyError: (_, platform) => ({
      message: `${platform || 'The service'} took too long to respond.`,
      action: 'This is often temporary. Please try again.',
      isTemporary: true,
      shouldRetry: true,
    }),
  },
  {
    pattern: /:\s*500$/,
    getFriendlyError: (_, platform) => ({
      message: `${platform || 'The service'} encountered an internal error.`,
      action: 'Please try again later.',
      isTemporary: true,
      shouldRetry: true,
    }),
  },
  {
    pattern: /:\s*429$/,
    getFriendlyError: (_, platform) => ({
      message: `Too many requests to ${platform || 'the service'}.`,
      action: 'Please wait a few minutes before trying again.',
      isTemporary: true,
      shouldRetry: true,
    }),
  },

  // Authentication errors
  {
    pattern: /TOKEN_INVALID|TOKEN_EXPIRED|INVALID_TOKEN|:\s*401$/,
    getFriendlyError: (_, platform) => ({
      message: `Your ${platform || 'account'} connection has expired.`,
      action: 'Please reconnect your account in Settings.',
      isTemporary: false,
      shouldRetry: false,
    }),
  },
  {
    pattern: /NO_TOKEN|NO_.*_TOKEN/,
    getFriendlyError: (_, platform) => ({
      message: `Your ${platform || 'account'} needs to be reconnected.`,
      action: 'Go to Settings and reconnect your account.',
      isTemporary: false,
      shouldRetry: false,
    }),
  },

  // Account errors
  {
    pattern: /ACCOUNT_NOT_FOUND/,
    getFriendlyError: (_, platform) => ({
      message: `The ${platform || ''} account could not be found.`,
      action: 'Please check your account connection in Settings.',
      isTemporary: false,
      shouldRetry: false,
    }),
  },
  {
    pattern: /ACCOUNT_INACTIVE/,
    getFriendlyError: (_, platform) => ({
      message: `Your ${platform || ''} account is no longer active.`,
      action: 'Please reconnect your account in Settings.',
      isTemporary: false,
      shouldRetry: false,
    }),
  },

  // Content errors
  {
    pattern: /POST_TOO_LONG|CONTENT_TOO_LONG/,
    getFriendlyError: (_, platform) => ({
      message: `Your post exceeds ${platform || 'the platform'}'s character limit.`,
      action: 'Please shorten your message and try again.',
      isTemporary: false,
      shouldRetry: false,
    }),
  },
  {
    pattern: /VALIDATION_ERROR|:\s*422$/,
    getFriendlyError: (_, platform) => ({
      message: `${platform || 'The service'} rejected the post content.`,
      action: 'Please check your post content and try again.',
      isTemporary: false,
      shouldRetry: false,
    }),
  },
  {
    pattern: /MEDIA_REQUIRED/,
    getFriendlyError: (_, platform) => ({
      message: `${platform || 'This platform'} requires at least one image or video.`,
      action: 'Please add media to your post.',
      isTemporary: false,
      shouldRetry: false,
    }),
  },

  // Media errors
  {
    pattern: /MEDIA_UPLOAD_FAILED|IMAGE_DOWNLOAD_FAILED/,
    getFriendlyError: () => ({
      message: 'Failed to upload media.',
      action: 'Please check your images and try again.',
      isTemporary: true,
      shouldRetry: true,
    }),
  },

  // Rate limiting
  {
    pattern: /RATE_LIMIT|rate.?limit/i,
    getFriendlyError: (_, platform) => ({
      message: `${platform || 'The service'} has temporarily limited your account.`,
      action: 'Please wait before posting again.',
      isTemporary: true,
      shouldRetry: true,
    }),
  },

  // Network errors
  {
    pattern: /ECONNRESET|ETIMEDOUT|ENOTFOUND|ECONNREFUSED|network.?error|fetch.?failed/i,
    getFriendlyError: () => ({
      message: 'Network connection issue.',
      action: 'Please check your internet connection and try again.',
      isTemporary: true,
      shouldRetry: true,
    }),
  },

  // Quota/subscription errors
  {
    pattern: /QUOTA_EXCEEDED/,
    getFriendlyError: () => ({
      message: 'You\'ve reached your plan\'s account limit.',
      action: 'Please upgrade your plan or disconnect unused accounts.',
      isTemporary: false,
      shouldRetry: false,
    }),
  },
];

/**
 * Platform display names for user-friendly messages
 */
const platformDisplayNames: Record<string, string> = {
  threads: 'Threads',
  instagram: 'Instagram',
  facebook: 'Facebook',
  bluesky: 'Bluesky',
  mastodon: 'Mastodon',
  telegram: 'Telegram',
};

/**
 * Get a user-friendly error message from a technical error.
 *
 * @param error - The technical error message or Error object
 * @param platform - Optional platform name for context
 * @returns FriendlyError with user-friendly message and action
 *
 * @example
 * ```typescript
 * const friendly = getFriendlyErrorMessage('MASTODON_POST_FAILED: 503', 'mastodon');
 * // Returns:
 * // {
 * //   message: "Mastodon is temporarily unavailable.",
 * //   action: "This is usually resolved within a few minutes. We'll retry automatically.",
 * //   isTemporary: true,
 * //   shouldRetry: true
 * // }
 * ```
 */
export function getFriendlyErrorMessage(
  error: string | Error,
  platform?: string
): FriendlyError {
  const errorMessage = error instanceof Error ? error.message : error;
  const displayPlatform = platform ? platformDisplayNames[platform] || platform : undefined;

  // Try to match against known patterns
  for (const { pattern, getFriendlyError } of errorPatterns) {
    const match = errorMessage.match(pattern);
    if (match) {
      return getFriendlyError(match, displayPlatform);
    }
  }

  // Default fallback for unknown errors
  return {
    message: `Failed to publish${displayPlatform ? ` to ${displayPlatform}` : ''}.`,
    action: 'Please try again later. If the problem persists, contact support.',
    isTemporary: false,
    shouldRetry: false,
  };
}

/**
 * Format a friendly error for display to the user.
 * Combines message and action into a single string.
 */
export function formatFriendlyError(
  error: string | Error,
  platform?: string
): string {
  const friendly = getFriendlyErrorMessage(error, platform);

  if (friendly.action) {
    return `${friendly.message} ${friendly.action}`;
  }

  return friendly.message;
}

/**
 * Check if an error represents a temporary/transient issue.
 */
export function isTemporaryError(error: string | Error): boolean {
  const friendly = getFriendlyErrorMessage(error);
  return friendly.isTemporary;
}

/**
 * Check if an error warrants automatic retry.
 */
export function shouldRetryError(error: string | Error): boolean {
  const friendly = getFriendlyErrorMessage(error);
  return friendly.shouldRetry;
}
