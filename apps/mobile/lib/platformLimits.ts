/**
 * Static platform limits, mirroring functions/src/config/platformLimits.ts.
 * Used as a fallback until (or when) GET /posts/platform-limits is unavailable.
 */

import { Platform, PlatformLimitInfo, PlatformLimitsMap } from '../types';

export const PLATFORM_LIMITS: Record<Platform, PlatformLimitInfo> = {
  threads: {
    channelType: 'threads',
    name: 'Threads',
    charLimit: 500,
    maxImages: 10,
    supportsVideo: true,
    supportsLinks: true,
    requiresMedia: false,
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
    requiresMedia: false,
  },
  bluesky: {
    channelType: 'bluesky',
    name: 'Bluesky',
    charLimit: 300,
    maxImages: 4,
    maxImageSizeBytes: 1 * 1024 * 1024,
    supportsVideo: false,
    supportsLinks: true,
    requiresMedia: false,
  },
  mastodon: {
    channelType: 'mastodon',
    name: 'Mastodon',
    charLimit: 500,
    maxImages: 4,
    supportsVideo: true,
    supportsLinks: true,
    requiresMedia: false,
  },
};

function isKnownPlatform(platform: string): platform is Platform {
  return Object.prototype.hasOwnProperty.call(PLATFORM_LIMITS, platform);
}

/**
 * Limits for a platform: remote (from apiService.getPlatformLimits) first,
 * then the static map, then Threads as a last resort.
 */
export function getPlatformLimit(
  platform: string | null | undefined,
  remoteLimits?: PlatformLimitsMap | null
): PlatformLimitInfo {
  const key = platform || 'threads';
  const remote = remoteLimits?.[key];
  if (remote) return remote;
  return isKnownPlatform(key) ? PLATFORM_LIMITS[key] : PLATFORM_LIMITS.threads;
}

export function getCharLimit(
  platform: string | null | undefined,
  remoteLimits?: PlatformLimitsMap | null
): number {
  return getPlatformLimit(platform, remoteLimits).charLimit;
}
