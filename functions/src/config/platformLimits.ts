/**
 * Platform Limits Configuration
 *
 * Defines character limits, media limits, and other constraints for each social media platform.
 * Used for validating posts BEFORE scheduling to prevent publish-time failures.
 */

import { ChannelType } from '../types/channel';

export interface PlatformLimit {
  channelType: ChannelType;
  name: string;
  charLimit: number;
  maxImages: number;
  maxImageSizeBytes?: number;  // Optional, per-image size limit
  supportsVideo: boolean;
  supportsLinks: boolean;
  requiresMedia?: boolean;     // e.g., Instagram requires media
}

export const PLATFORM_LIMITS: Record<ChannelType, PlatformLimit> = {
  threads: {
    channelType: 'threads',
    name: 'Threads',
    charLimit: 500,
    maxImages: 10,
    supportsVideo: true,
    supportsLinks: true,
  },
  bluesky: {
    channelType: 'bluesky',
    name: 'Bluesky',
    charLimit: 300,
    maxImages: 4,
    maxImageSizeBytes: 1 * 1024 * 1024, // 1MB per image
    supportsVideo: false,
    supportsLinks: true,
  },
  twitter: {
    channelType: 'twitter',
    name: 'Twitter/X',
    charLimit: 280,
    maxImages: 4,
    supportsVideo: true,
    supportsLinks: true,
  },
  linkedin: {
    channelType: 'linkedin',
    name: 'LinkedIn',
    charLimit: 3000,
    maxImages: 9,
    supportsVideo: true,
    supportsLinks: true,
  },
  instagram: {
    channelType: 'instagram',
    name: 'Instagram',
    charLimit: 2200,
    maxImages: 10,
    supportsVideo: true,
    supportsLinks: false,
    requiresMedia: true,
  },
  facebook: {
    channelType: 'facebook',
    name: 'Facebook',
    charLimit: 63206,
    maxImages: 10,
    supportsVideo: true,
    supportsLinks: true,
  },
  mastodon: {
    channelType: 'mastodon',
    name: 'Mastodon',
    charLimit: 500,  // Default limit, may vary by instance
    maxImages: 4,
    supportsVideo: true,
    supportsLinks: true,
  },
  telegram: {
    channelType: 'telegram',
    name: 'Telegram',
    charLimit: 4096,  // Telegram message limit
    maxImages: 10,
    supportsVideo: true,
    supportsLinks: true,
  },
};

export interface LimitViolation {
  channelType: ChannelType;
  platformName: string;
  violationType: 'POST_TOO_LONG' | 'TOO_MANY_IMAGES' | 'IMAGE_TOO_LARGE' | 'MEDIA_REQUIRED' | 'VIDEO_NOT_SUPPORTED';
  limit: number;
  actual: number;
  message: string;
  // For POST_TOO_LONG violations, include truncation suggestion
  suggestedContent?: string;
  originalContent?: string;
}

/**
 * Smart truncate content to fit within character limit
 * Tries to break at word boundaries and adds ellipsis
 */
export function truncateContent(content: string, maxLength: number): string {
  if (!content || content.length <= maxLength) {
    return content;
  }

  // Reserve space for ellipsis
  const targetLength = maxLength - 3;
  if (targetLength <= 0) {
    return content.substring(0, maxLength);
  }

  // Try to break at a word boundary
  let truncated = content.substring(0, targetLength);
  const lastSpace = truncated.lastIndexOf(' ');

  // If we found a space and it's not too far back, break there
  if (lastSpace > targetLength * 0.7) {
    truncated = truncated.substring(0, lastSpace);
  }

  return truncated.trimEnd() + '...';
}

/**
 * Get platform limits for a specific channel type
 */
export function getPlatformLimits(channelType: ChannelType): PlatformLimit | undefined {
  return PLATFORM_LIMITS[channelType];
}

/**
 * Get all platform limits
 */
export function getAllPlatformLimits(): Record<ChannelType, PlatformLimit> {
  return PLATFORM_LIMITS;
}

/**
 * Validate a post against platform limits
 * Returns array of violations (empty if valid)
 */
export function validatePostAgainstLimits(
  channelType: ChannelType,
  content: string,
  media?: Array<{ type?: string; url?: string; size?: number }>
): LimitViolation[] {
  const limits = PLATFORM_LIMITS[channelType];
  if (!limits) {
    return []; // Unknown platform, skip validation
  }

  const violations: LimitViolation[] = [];
  const contentLength = content?.length || 0;
  const mediaCount = media?.length || 0;

  // Check character limit
  if (contentLength > limits.charLimit) {
    violations.push({
      channelType,
      platformName: limits.name,
      violationType: 'POST_TOO_LONG',
      limit: limits.charLimit,
      actual: contentLength,
      message: `Post exceeds ${limits.name} character limit (${contentLength}/${limits.charLimit} characters)`,
      originalContent: content,
      suggestedContent: truncateContent(content, limits.charLimit),
    });
  }

  // Check image count limit
  if (mediaCount > limits.maxImages) {
    violations.push({
      channelType,
      platformName: limits.name,
      violationType: 'TOO_MANY_IMAGES',
      limit: limits.maxImages,
      actual: mediaCount,
      message: `Too many images for ${limits.name} (${mediaCount}/${limits.maxImages} max)`,
    });
  }

  // Check if media is required but not provided
  if (limits.requiresMedia && mediaCount === 0) {
    violations.push({
      channelType,
      platformName: limits.name,
      violationType: 'MEDIA_REQUIRED',
      limit: 1,
      actual: 0,
      message: `${limits.name} requires at least one image or video`,
    });
  }

  // Check for video when not supported
  if (!limits.supportsVideo && media?.some(m => m.type?.startsWith('video/'))) {
    violations.push({
      channelType,
      platformName: limits.name,
      violationType: 'VIDEO_NOT_SUPPORTED',
      limit: 0,
      actual: 1,
      message: `${limits.name} does not support video posts`,
    });
  }

  // Check individual image sizes if limit is specified
  if (limits.maxImageSizeBytes && media) {
    for (let i = 0; i < media.length; i++) {
      const m = media[i];
      if (m.size && m.size > limits.maxImageSizeBytes) {
        violations.push({
          channelType,
          platformName: limits.name,
          violationType: 'IMAGE_TOO_LARGE',
          limit: limits.maxImageSizeBytes,
          actual: m.size,
          message: `Image ${i + 1} exceeds ${limits.name} size limit (${Math.round(m.size / 1024)}KB / ${Math.round(limits.maxImageSizeBytes / 1024)}KB max)`,
        });
      }
    }
  }

  return violations;
}

/**
 * Validate multiple posts and return categorized results
 * Separates posts into valid and invalid groups
 */
export interface ValidationResult {
  valid: boolean;
  violations: LimitViolation[];
  postId?: string;
  accountId?: string;
}

export interface BatchValidationResult {
  allValid: boolean;
  validPosts: ValidationResult[];
  invalidPosts: ValidationResult[];
  platformSummary: Record<ChannelType, {
    valid: boolean;
    violations: LimitViolation[];
  }>;
}

export function validatePosts(
  posts: Array<{
    id?: string;
    accountId: string;
    channelType: ChannelType;
    content: string;
    media?: Array<{ type?: string; url?: string; size?: number }>;
  }>
): BatchValidationResult {
  const validPosts: ValidationResult[] = [];
  const invalidPosts: ValidationResult[] = [];
  const platformSummary: Record<string, { valid: boolean; violations: LimitViolation[] }> = {};

  for (const post of posts) {
    const violations = validatePostAgainstLimits(post.channelType, post.content, post.media);
    const result: ValidationResult = {
      valid: violations.length === 0,
      violations,
      postId: post.id,
      accountId: post.accountId,
    };

    if (result.valid) {
      validPosts.push(result);
    } else {
      invalidPosts.push(result);
    }

    // Update platform summary
    if (!platformSummary[post.channelType]) {
      platformSummary[post.channelType] = { valid: true, violations: [] };
    }
    if (violations.length > 0) {
      platformSummary[post.channelType].valid = false;
      platformSummary[post.channelType].violations.push(...violations);
    }
  }

  return {
    allValid: invalidPosts.length === 0,
    validPosts,
    invalidPosts,
    platformSummary: platformSummary as Record<ChannelType, { valid: boolean; violations: LimitViolation[] }>,
  };
}

/**
 * Result for cross-platform content validation
 */
export interface CrossPlatformValidationResult {
  content: string;
  contentLength: number;
  platforms: Record<ChannelType, {
    valid: boolean;
    charLimit: number;
    charsRemaining: number;  // Positive = under limit, negative = over limit
    exceededBy?: number;     // How many chars over limit (only if invalid)
    suggestedContent?: string;  // Truncated version if over limit
    violations: LimitViolation[];
  }>;
  allValid: boolean;
  validPlatforms: ChannelType[];
  invalidPlatforms: ChannelType[];
}

/**
 * Validate a single piece of content against multiple platforms
 * Useful for cross-posting scenarios where the same content goes to multiple platforms
 * Returns detailed info for each platform including truncation suggestions
 */
export function validateContentForPlatforms(
  content: string,
  channelTypes: ChannelType[],
  media?: Array<{ type?: string; url?: string; size?: number }>
): CrossPlatformValidationResult {
  const contentLength = content?.length || 0;
  const platforms: CrossPlatformValidationResult['platforms'] = {} as any;
  const validPlatforms: ChannelType[] = [];
  const invalidPlatforms: ChannelType[] = [];

  for (const channelType of channelTypes) {
    const limits = PLATFORM_LIMITS[channelType];
    if (!limits) continue;

    const violations = validatePostAgainstLimits(channelType, content, media);
    const isValid = violations.length === 0;
    const charsRemaining = limits.charLimit - contentLength;

    platforms[channelType] = {
      valid: isValid,
      charLimit: limits.charLimit,
      charsRemaining,
      violations,
    };

    if (!isValid) {
      invalidPlatforms.push(channelType);

      // Add truncation suggestion for character limit violations
      if (contentLength > limits.charLimit) {
        platforms[channelType].exceededBy = contentLength - limits.charLimit;
        platforms[channelType].suggestedContent = truncateContent(content, limits.charLimit);
      }
    } else {
      validPlatforms.push(channelType);
    }
  }

  return {
    content,
    contentLength,
    platforms,
    allValid: invalidPlatforms.length === 0,
    validPlatforms,
    invalidPlatforms,
  };
}

/**
 * Validate posts with platform-specific content overrides
 * Allows users to specify different content for specific platforms
 */
export interface PostWithOverrides {
  id?: string;
  accountId: string;
  channelType: ChannelType;
  content: string;
  platformContent?: Partial<Record<ChannelType, string>>;  // Platform-specific content overrides
  media?: Array<{ type?: string; url?: string; size?: number }>;
}

export function validatePostsWithOverrides(
  posts: PostWithOverrides[]
): BatchValidationResult {
  // Transform posts to use platform-specific content where available
  const transformedPosts = posts.map(post => ({
    id: post.id,
    accountId: post.accountId,
    channelType: post.channelType,
    // Use platform-specific content if available, otherwise use default content
    content: post.platformContent?.[post.channelType] ?? post.content,
    media: post.media,
  }));

  return validatePosts(transformedPosts);
}
