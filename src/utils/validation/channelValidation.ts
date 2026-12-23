/**
 * Channel Connection Validation Utilities
 * Shared validation functions for all channel types
 */

/**
 * Validate Telegram bot token format
 * Format: 123456789:ABCdefGHIjklMNOpqrsTUVwxyz-1234567890
 */
export function validateTelegramBotToken(token: string | null | undefined): string {
  if (!token || !token.trim()) {
    return 'Bot token is required';
  }

  const trimmed = token.trim();
  const tokenPattern = /^\d{8,10}:[A-Za-z0-9_-]{35,}$/;

  if (!tokenPattern.test(trimmed)) {
    return 'Invalid bot token format (e.g., 123456:ABC-DEF1234ghIkl)';
  }

  return '';
}

/**
 * Parse Telegram channel input from various formats
 * Accepts: @username, t.me/username, https://t.me/username, or numeric ID
 * Returns the cleaned channel identifier
 */
export function parseTelegramChannelInput(input: string | null | undefined): string {
  if (!input || !input.trim()) {
    return '';
  }

  let cleaned = input.trim();

  // Remove protocol if present
  cleaned = cleaned.replace(/^https?:\/\//, '');

  // Extract from t.me/ link
  if (cleaned.includes('t.me/')) {
    const match = cleaned.match(/t\.me\/([a-zA-Z0-9_]+)/);
    if (match) {
      return '@' + match[1];
    }
  }

  // Already has @ prefix
  if (cleaned.startsWith('@')) {
    return cleaned;
  }

  // Numeric ID (negative or positive)
  if (/^-?\d+$/.test(cleaned)) {
    return cleaned;
  }

  // Plain username without @
  if (/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(cleaned)) {
    return '@' + cleaned;
  }

  return cleaned;
}

/**
 * Validate Telegram channel ID format
 * Supports: @username or numeric ID (-1001234567890)
 */
export function validateTelegramChannelId(channelId: string | null | undefined): string {
  if (!channelId || !channelId.trim()) {
    return 'Channel @username or link is required';
  }

  const trimmed = channelId.trim();

  // Username format: @channel_name
  const usernamePattern = /^@[a-zA-Z][a-zA-Z0-9_]{4,31}$/;
  if (usernamePattern.test(trimmed)) {
    return '';
  }

  // Numeric ID format: -100... or just numbers
  const numericPattern = /^-?\d+$/;
  if (numericPattern.test(trimmed)) {
    return '';
  }

  return 'Enter @username, t.me/username link, or numeric ID';
}

/**
 * Validate Bluesky handle format
 * Format: username.bsky.social or custom domain
 */
export function validateBlueskyHandle(handle: string | null | undefined): string {
  if (!handle || !handle.trim()) {
    return 'Handle is required';
  }

  const trimmed = handle.trim();

  // Must contain at least one dot and be a valid domain format
  if (!trimmed.includes('.')) {
    return 'Please enter your full handle (e.g., username.bsky.social)';
  }

  return '';
}

/**
 * Validate Bluesky app password
 */
export function validateBlueskyAppPassword(password: string | null | undefined): string {
  if (!password || !password.trim()) {
    return 'App password is required';
  }

  return '';
}

/**
 * Validate Mastodon instance URL
 * Format: mastodon.social (domain only, no protocol or path)
 */
export function validateMastodonInstance(instance: string | null | undefined): string {
  if (!instance || !instance.trim()) {
    return 'Instance URL is required';
  }

  const trimmed = instance.trim();

  // Check if user included @ symbol (common mistake)
  if (trimmed.includes('@')) {
    return 'Enter only the server (e.g., mastodon.social), not your username';
  }

  // Remove protocol if present
  const cleaned = trimmed.replace(/^https?:\/\//, '').replace(/\/$/, '');

  // Basic domain validation
  const domainRegex = /^[a-zA-Z0-9][a-zA-Z0-9-]*[a-zA-Z0-9]*\.[a-zA-Z]{2,}$/;
  if (!domainRegex.test(cleaned) && !cleaned.includes('.')) {
    return 'Please enter a valid instance domain (e.g., mastodon.social)';
  }

  return '';
}

/**
 * Clean Mastodon instance URL
 * Removes protocol and trailing slash
 */
export function cleanMastodonInstance(instance: string | null | undefined): string {
  if (!instance) return '';
  return instance.replace(/^https?:\/\//, '').replace(/\/$/, '');
}
