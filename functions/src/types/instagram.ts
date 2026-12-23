/**
 * Instagram Types
 *
 * Type definitions for Instagram Graph API and Instagram Platform API.
 * Supports Business and Creator accounts only (personal accounts deprecated Dec 2024).
 */

// Instagram account types (personal no longer supported via API)
export type InstagramAccountType = 'BUSINESS' | 'MEDIA_CREATOR';

// Instagram user profile from Graph API
export interface InstagramUser {
  instagramUserId: string;
  username: string;
  name?: string;
  profilePictureUrl?: string;
  accountType: InstagramAccountType;
  followersCount?: number;
  followsCount?: number;
  mediaCount?: number;
  biography?: string;
  website?: string;
}

// Instagram media types
export type InstagramMediaType = 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM' | 'REELS';

// Instagram post/media object
export interface InstagramPost {
  id: string;
  caption?: string;
  mediaType: InstagramMediaType;
  mediaUrl?: string;
  thumbnailUrl?: string;
  permalink: string;
  timestamp: string;
  username?: string;
  children?: InstagramMediaChild[];
}

// Carousel child media
export interface InstagramMediaChild {
  id: string;
  mediaType: 'IMAGE' | 'VIDEO';
  mediaUrl?: string;
}

// Instagram post metrics/insights
export interface InstagramPostMetrics {
  impressions?: number;
  reach?: number;
  engagement?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  saved?: number;
  plays?: number; // For videos/reels
}

// Post with metrics combined
export interface InstagramPostWithMetrics extends InstagramPost {
  metrics?: InstagramPostMetrics;
}

// Media container status when publishing
export type MediaContainerStatus = 'EXPIRED' | 'ERROR' | 'FINISHED' | 'IN_PROGRESS' | 'PUBLISHED';

// Media container for publishing workflow
export interface MediaContainer {
  id: string;
  status: MediaContainerStatus;
  statusCode?: string;
}

// Publishing request for single media
export interface InstagramPublishRequest {
  caption?: string;
  imageUrl?: string;
  videoUrl?: string;
  mediaType: 'IMAGE' | 'VIDEO' | 'REELS';
  coverUrl?: string; // For reels
  shareToFeed?: boolean; // For reels
  locationId?: string;
  userTags?: Array<{
    username: string;
    x: number; // 0-1 position
    y: number; // 0-1 position
  }>;
}

// Publishing request for carousel
export interface InstagramCarouselPublishRequest {
  caption?: string;
  children: Array<{
    imageUrl?: string;
    videoUrl?: string;
    mediaType: 'IMAGE' | 'VIDEO';
  }>;
  locationId?: string;
}

// Instagram API error response
export interface InstagramApiError {
  error: {
    message: string;
    type: string;
    code: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
}

// Instagram token info
export interface InstagramTokenInfo {
  accessToken: string;
  tokenType: string;
  expiresIn: number; // Seconds until expiration
  permissions?: string[];
}

// Long-lived token response
export interface InstagramLongLivedToken {
  access_token: string;
  token_type: string;
  expires_in: number;
}

// Firestore stored account
export interface InstagramAccountDoc {
  userId: string;
  instagramUserId: string;
  username: string;
  name?: string;
  profilePictureUrl?: string;
  accountType: InstagramAccountType;
  pageId?: string; // Facebook Page ID (for token refresh)
  pageName?: string; // Facebook Page name (for display)
  status: 'active' | 'invalid' | 'disconnected';
  isPrimary: boolean;
  connectedAt: Date;
  lastSyncedAt?: Date;
  followersCount?: number;
  tokenExpiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

// Firestore stored token
export interface InstagramTokenDoc {
  userId: string;
  accountId: string;
  accessToken: string;
  permissions: string[];
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

// Media requirements for Instagram
export const INSTAGRAM_MEDIA_REQUIREMENTS = {
  image: {
    formats: ['JPEG', 'PNG'],
    maxSizeBytes: 8 * 1024 * 1024, // 8MB
    minAspectRatio: 0.8, // 4:5
    maxAspectRatio: 1.91, // 1.91:1
    minDimension: 320,
    maxDimension: 1440,
  },
  video: {
    formats: ['MP4', 'MOV'],
    maxSizeBytes: 100 * 1024 * 1024, // 100MB
    minDuration: 3, // seconds
    maxDuration: 60, // seconds (60 for feed, 90 for reels)
    minAspectRatio: 0.8,
    maxAspectRatio: 1.91,
  },
  carousel: {
    minItems: 2,
    maxItems: 10,
  },
  caption: {
    maxLength: 2200,
    maxHashtags: 30,
    maxMentions: 20,
  },
} as const;
