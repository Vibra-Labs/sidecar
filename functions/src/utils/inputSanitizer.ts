/**
 * Input sanitization utility to prevent XSS attacks
 * Sanitizes user-provided input from external sources
 */

/**
 * Sanitize string input to prevent XSS attacks
 * Removes HTML tags, encodes special characters, and validates format
 */
export function sanitizeString(input: string | undefined | null): string {
  if (!input) return '';

  // Convert to string if needed
  let sanitized = String(input);

  // Remove any HTML tags
  sanitized = sanitized.replace(/<[^>]*>/g, '');

  // Encode special HTML characters
  sanitized = sanitized
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/\//g, '&#x2F;');

  // Remove null bytes
  sanitized = sanitized.replace(/\0/g, '');

  // Remove control characters except newlines and tabs
  sanitized = sanitized.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');

  // Trim whitespace
  sanitized = sanitized.trim();

  return sanitized;
}

/**
 * Sanitize Telegram bot username (should start with @, alphanumeric + underscores)
 */
export function sanitizeTelegramUsername(username: string | undefined | null): string {
  if (!username) return '';

  // Remove @ if present, we'll add it back
  let sanitized = String(username).replace(/^@/, '');

  // Only allow alphanumeric and underscores
  sanitized = sanitized.replace(/[^a-zA-Z0-9_]/g, '');

  // Trim and limit length (Telegram usernames are max 32 chars)
  sanitized = sanitized.slice(0, 32).trim();

  // Add @ back if there's content
  return sanitized ? `@${sanitized}` : '';
}

/**
 * Sanitize Telegram channel ID (numeric with optional @ prefix or - prefix)
 */
export function sanitizeTelegramChannelId(channelId: string | undefined | null): string {
  if (!channelId) return '';

  let sanitized = String(channelId).trim();

  // If it starts with @, validate as username
  if (sanitized.startsWith('@')) {
    return sanitizeTelegramUsername(sanitized);
  }

  // If numeric (may have negative sign), keep only digits and minus
  sanitized = sanitized.replace(/[^-0-9]/g, '');

  // Ensure minus is only at the beginning
  if (sanitized.startsWith('-')) {
    sanitized = '-' + sanitized.slice(1).replace(/-/g, '');
  } else {
    sanitized = sanitized.replace(/-/g, '');
  }

  return sanitized;
}

/**
 * Sanitize Telegram channel/group title (display name)
 */
export function sanitizeTelegramTitle(title: string | undefined | null): string {
  if (!title) return '';

  // Use basic sanitizeString but allow more characters for titles
  let sanitized = String(title);

  // Remove HTML tags
  sanitized = sanitized.replace(/<[^>]*>/g, '');

  // Encode dangerous characters but keep common punctuation
  sanitized = sanitized
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');

  // Remove null bytes and control characters
  sanitized = sanitized.replace(/\0/g, '');
  sanitized = sanitized.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');

  // Trim and limit length (reasonable display name length)
  sanitized = sanitized.slice(0, 255).trim();

  return sanitized;
}

/**
 * Sanitize numeric ID (bot ID, message ID, etc.)
 */
export function sanitizeNumericId(id: number | string | undefined | null): number {
  if (id === undefined || id === null) return 0;

  // Convert to number
  const numId = typeof id === 'number' ? id : parseInt(String(id), 10);

  // Validate it's a valid positive number
  if (isNaN(numId) || numId < 0) return 0;

  return numId;
}

/**
 * Sanitize bot token format (validate structure without exposing)
 * Returns true if format is valid
 */
export function validateBotTokenFormat(token: string | undefined | null): boolean {
  if (!token) return false;

  // Telegram bot token format: 123456789:ABCdefGHIjklMNOpqrsTUVwxyz-1234567890
  // Format: <bot_id>:<hash>
  const tokenPattern = /^\d{8,10}:[A-Za-z0-9_-]{35,}$/;

  return tokenPattern.test(String(token));
}

/**
 * Sanitize Telegram account data from API response
 */
export interface SanitizedTelegramBot {
  id: number;
  username: string;
}

export interface SanitizedTelegramChannel {
  id: string;
  title: string;
  username?: string;
}

export function sanitizeTelegramBotInfo(botInfo: any): SanitizedTelegramBot {
  return {
    id: sanitizeNumericId(botInfo?.id),
    username: sanitizeTelegramUsername(botInfo?.username),
  };
}

export function sanitizeTelegramChannelInfo(channelInfo: any): SanitizedTelegramChannel {
  const sanitized: SanitizedTelegramChannel = {
    id: sanitizeTelegramChannelId(channelInfo?.id),
    title: sanitizeTelegramTitle(channelInfo?.title),
  };

  if (channelInfo?.username) {
    sanitized.username = sanitizeTelegramUsername(channelInfo.username);
  }

  return sanitized;
}

/**
 * Sanitize text content for Telegram messages
 * Allows most characters but removes dangerous patterns
 * Enforces Telegram's character limits
 */
export function sanitizeTelegramContent(content: string | undefined | null, maxLength: number = 4096): string {
  if (!content) return '';

  let sanitized = String(content);

  // Remove null bytes
  sanitized = sanitized.replace(/\0/g, '');

  // Remove most control characters (keep newlines, tabs, carriage returns)
  sanitized = sanitized.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');

  // Trim leading/trailing whitespace
  sanitized = sanitized.trim();

  // Enforce Telegram's character limit (4096 for messages, 1024 for captions)
  if (sanitized.length > maxLength) {
    sanitized = sanitized.slice(0, maxLength);
  }

  return sanitized;
}

/**
 * Validate media URL format
 * Ensures URL is well-formed and uses secure protocols
 */
export function validateMediaUrl(url: string | undefined | null): boolean {
  if (!url) return false;

  try {
    const parsed = new URL(String(url));

    // Only allow https and http protocols
    if (!['https:', 'http:'].includes(parsed.protocol)) {
      return false;
    }

    // Ensure hostname exists and isn't localhost
    if (!parsed.hostname || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}
