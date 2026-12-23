/**
 * Helpers for paginating synced post lists (archive browsing).
 *
 * Contract used by GET /posts, /bluesky/posts and /mastodon/posts:
 * - `limit`: default 50 (or route-specific default), capped at MAX_POSTS_PAGE_LIMIT
 * - `before`: ISO date; only posts with publishedAt strictly older are returned
 * - `nextCursor`: ISO publishedAt of the oldest returned post when the page is full,
 *   otherwise null (no more posts)
 */

export const MAX_POSTS_PAGE_LIMIT: number = 500;

export function parsePostsLimit(rawLimit: unknown, defaultLimit: number = 50): number {
  const parsed: number = parseInt(String(rawLimit), 10);
  const limit: number = Number.isNaN(parsed) || parsed <= 0 ? defaultLimit : parsed;
  return Math.min(limit, MAX_POSTS_PAGE_LIMIT);
}

/**
 * Parse the `before` cursor. Returns undefined when absent, null when invalid.
 */
export function parseBeforeParam(rawBefore: unknown): Date | undefined | null {
  if (rawBefore === undefined || rawBefore === null || rawBefore === '') {
    return undefined;
  }
  if (typeof rawBefore !== 'string') {
    return null;
  }
  const date: Date = new Date(rawBefore);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  const maybeTimestamp = value as { toDate?: () => Date };
  if (typeof maybeTimestamp.toDate === 'function') return maybeTimestamp.toDate();
  const date: Date = new Date(value as string);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Build the cursor for the next (older) page. Posts must be sorted newest first.
 */
export function buildNextCursor(posts: Array<{ publishedAt?: unknown }>, limit: number): string | null {
  if (posts.length === 0 || posts.length < limit) {
    return null;
  }
  const oldest: Date | null = toDate(posts[posts.length - 1].publishedAt);
  return oldest ? oldest.toISOString() : null;
}
