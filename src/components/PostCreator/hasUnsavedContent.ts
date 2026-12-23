import type { PostData } from '../../hooks/useMediaManager';

/**
 * Returns true when the composer holds content the user would lose on close.
 */
export function hasUnsavedContent(postData: Partial<PostData> | null | undefined): boolean {
  if (!postData) return false;
  const hasText = Boolean(postData.text && postData.text.trim());
  const hasImages = Array.isArray(postData.images) && postData.images.length > 0;
  const hasVideo = Boolean(postData.video);
  return hasText || hasImages || hasVideo;
}
