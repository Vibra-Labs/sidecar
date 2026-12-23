/** True when content with the given publish date (YYYY-MM-DD, UTC) is live. Content with no date is always live. */
export const isPublished = (publishDate?: string, now: Date = new Date()): boolean =>
  !publishDate || new Date(publishDate).getTime() <= now.getTime();
