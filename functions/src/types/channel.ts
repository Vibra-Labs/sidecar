/**
 * Channel Types - Abstract interfaces for multi-platform support
 *
 * These interfaces provide a unified abstraction layer for different social media platforms.
 * Each platform (Threads, Bluesky, Twitter, etc.) implements these interfaces.
 */

// Supported channel types
export type ChannelType = 'threads' | 'bluesky' | 'twitter' | 'linkedin' | 'instagram' | 'facebook' | 'mastodon' | 'telegram';

// Base user profile returned from any channel
export interface ChannelUser {
  channelType: ChannelType;
  channelUserId: string;
  handle: string;
  displayName: string;
  avatarUrl?: string;
}

// Base post structure for any channel
export interface ChannelPost {
  id: string;
  text?: string;
  permalink: string;
  timestamp: string;
  mediaType?: string;
  mediaUrl?: string;
  thumbnailUrl?: string;
  isReply?: boolean;
  replyToId?: string;
}

// Unified metrics interface (platforms may have different metrics)
export interface ChannelMetrics {
  views?: number;
  likes?: number;
  replies?: number;
  reposts?: number;  // retweets, reskeets, etc.
  quotes?: number;
  impressions?: number;
  engagementRate?: number;
}

export interface ChannelPostWithMetrics extends ChannelPost {
  metrics?: ChannelMetrics;
}

// Channel account stored in Firestore
export interface ChannelAccount {
  userId: string;
  channelType: ChannelType;
  channelUserId: string;
  handle: string;
  displayName: string;
  avatarUrl?: string;
  status: 'active' | 'invalid' | 'disconnected';
  tokenExpiresAt?: Date;  // Optional - Bluesky tokens don't expire the same way
  isPrimary: boolean;
  connectedAt: Date;
  lastSyncedAt?: Date;
  followersCount?: number;
  // Channel-specific data (e.g., Bluesky DID, Twitter user ID)
  channelSpecificData?: Record<string, any>;
  // Brand set assignment (null for free users, or setId for pro users)
  brandSetId?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// Brand Set - bundles one slot per channel type
// Path: users/{userId}/brandSets/{setId}
export interface BrandSet {
  id: string;
  userId: string;
  name: string;                    // "My Personal Brand", "Client: Nike"
  description?: string;
  color?: string;                  // For UI differentiation (hex color)
  createdAt: Date;
  updatedAt: Date;

  // Slot assignments (one per channel type, stores accountId)
  slots: {
    threads?: string | null;
    bluesky?: string | null;
    instagram?: string | null;
    facebook?: string | null;
    mastodon?: string | null;
    twitter?: string | null;
    linkedin?: string | null;
  };
}

// Brand set slot type for type safety
export type BrandSetSlots = BrandSet['slots'];
export type BrandSetSlotChannel = keyof BrandSetSlots;

// Channel token stored in Firestore
export interface ChannelToken {
  userId: string;
  accountId: string;
  channelType: ChannelType;
  // For OAuth tokens (Threads, Twitter, LinkedIn)
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: Date;
  // For app password tokens (Bluesky)
  appPassword?: string;
  // Bluesky-specific session data
  did?: string;
  sessionJwt?: string;
  sessionRefreshJwt?: string;
  // Common fields
  permissions: string[];
  createdAt: Date;
  updatedAt: Date;
}

// Channel post document in Firestore
export interface ChannelPostDoc {
  userId: string;
  accountId: string;
  channelType: ChannelType;
  channelPostId: string;
  url: string;
  publishedAt: Date;
  text?: string;
  media: {
    type?: string;
    url?: string;
    thumbnailUrl?: string;
  }[];
  metrics: ChannelMetrics;
  postType: 'user_post' | 'scheduled_post' | 'generated_post';
  creationMethod: 'channel_sync' | 'manual_entry' | 'ai_generated' | 'scheduled';
  ingestedAt: Date;
  updatedAt: Date;
}

// Scheduled post that works across channels
export interface ScheduledPost {
  id?: string;
  userId: string;
  accountId: string;
  channelType: ChannelType;
  content: string;
  scheduledFor: Date;
  status: 'scheduled' | 'publishing' | 'published' | 'failed';
  publishedAt?: Date;
  channelPostId?: string;
  permalink?: string;
  failureReason?: string;
  generatedByAI?: boolean;
  topics?: string[];
  embedding?: number[];
  createdAt: Date;
  updatedAt: Date;
  // Recycling metadata (present when this is a recycled post)
  recycling?: {
    isRecycledPost: boolean;
    sourceEvergreenId: string;
    cycleNumber: number;
  };
}

// Recycling configuration for an evergreen post
export interface RecyclingConfig {
  enabled: boolean;
  minIntervalDays: number;      // Minimum days between recycles (default: 28)
  maxCycles: number;            // Maximum recycles (0 = unlimited)
  cyclesCompleted: number;      // Current count of completed cycles
  useAIVariations: boolean;     // Generate AI rephrases when recycling
  platforms: ChannelType[];     // Which platforms to recycle to
}

// History entry for a recycled post
export interface RecyclingHistoryEntry {
  recycledAt: Date;
  scheduledPostId: string;
  variationUsed: string;
  channelType: ChannelType;
}

// Engagement metrics snapshot at qualification time
export interface EngagementSnapshot {
  likes: number;
  replies: number;
  reposts: number;
  quotes?: number;
  views?: number;
}

// Evergreen post that can be recycled
export interface EvergreenPost {
  id: string;
  userId: string;
  accountId: string;
  channelType: ChannelType;

  // Source information
  sourceType: 'published' | 'manual';
  sourcePostId?: string;              // Original channelPostId if from published post
  originalContent: string;
  originalMedia?: Array<{ url: string; type?: string }>;

  // Qualification
  qualificationMethod: 'auto_engagement' | 'manual';
  engagementScore?: number;           // Score at qualification time
  engagementMetrics?: EngagementSnapshot;

  // Recycling configuration
  recyclingConfig: RecyclingConfig;

  // Recycling history
  recyclingHistory: RecyclingHistoryEntry[];

  // Scheduling
  nextRecycleEligibleAt: Date | null; // When it can be recycled next
  lastRecycledAt: Date | null;

  // Metadata
  topics?: string[];
  isActive: boolean;                  // Soft delete flag
  createdAt: Date;
  updatedAt: Date;
}

// User's global recycling settings
export interface RecyclingSettings {
  enabled: boolean;                   // Global recycling on/off
  autoQualifyEnabled: boolean;        // Auto-detect top performers
  engagementThreshold: {
    type: 'percentile' | 'absolute';  // Top X% or minimum score
    value: number;                    // e.g., 10 (top 10%) or 50 (min score)
  };
  defaultMinIntervalDays: number;     // Default: 28
  defaultMaxCycles: number;           // Default: 3
  defaultUseAIVariations: boolean;    // Default: true
  blacklistedTopics: string[];        // Topics to never auto-qualify
  updatedAt: Date;
}

// Publishing result from any channel
export interface PublishResult {
  success: boolean;
  postId?: string;
  permalink?: string;
  error?: string;
  warnings?: string[];
}

// Abstract client interface that all channel clients must implement
export interface IChannelClient {
  readonly channelType: ChannelType;

  // Get authenticated user profile
  getMe(credentials: ChannelCredentials): Promise<ChannelUser>;

  // Get recent posts with optional metrics
  getRecentPosts(
    credentials: ChannelCredentials,
    since: Date,
    limit?: number
  ): Promise<ChannelPostWithMetrics[]>;

  // Publish a text post
  publishText(
    credentials: ChannelCredentials,
    userId: string,
    text: string
  ): Promise<PublishResult>;

  // Get post permalink (if not returned in publish)
  getPermalink?(
    credentials: ChannelCredentials,
    postId: string
  ): Promise<string | null>;

  // Get metrics for a specific post
  getPostMetrics?(
    credentials: ChannelCredentials,
    postId: string
  ): Promise<ChannelMetrics>;

  // Get follower count
  getFollowersCount?(
    credentials: ChannelCredentials,
    userId: string
  ): Promise<number>;

  // Validate credentials/permissions
  validateCredentials?(credentials: ChannelCredentials): Promise<boolean>;
}

// Credentials can be OAuth tokens or app passwords
export type ChannelCredentials =
  | OAuthCredentials
  | BlueskyCredentials
  | TelegramCredentials;

export interface OAuthCredentials {
  type: 'oauth';
  accessToken: string;
  refreshToken?: string;
}

export interface BlueskyCredentials {
  type: 'bluesky';
  identifier: string;  // handle or DID
  appPassword?: string;
  // Session tokens (after authentication)
  did?: string;
  accessJwt?: string;
  refreshJwt?: string;
  // Called with new tokens after a refresh or re-login so they can be persisted.
  // Bluesky rotates refreshJwt on every refresh, so the old one stops working.
  onSessionUpdate?: (session: BlueskySessionTokens) => Promise<void>;
}

export interface BlueskySessionTokens {
  accessJwt: string;
  refreshJwt: string;
}

export interface TelegramCredentials {
  type: 'telegram';
  botToken: string;
  channelId: string;  // @username or numeric chat ID
}

// Helper to check credential type
export function isOAuthCredentials(creds: ChannelCredentials): creds is OAuthCredentials {
  return creds.type === 'oauth';
}

export function isBlueskyCredentials(creds: ChannelCredentials): creds is BlueskyCredentials {
  return creds.type === 'bluesky';
}

export function isTelegramCredentials(creds: ChannelCredentials): creds is TelegramCredentials {
  return creds.type === 'telegram';
}

// Channel configuration (for OAuth setup)
export interface ChannelConfig {
  channelType: ChannelType;
  displayName: string;
  icon: string;
  authType: 'oauth' | 'app_password';
  // OAuth-specific config
  clientId?: string;
  authorizationUrl?: string;
  tokenUrl?: string;
  scopes?: string[];
  // Feature flags
  supportsScheduling: boolean;
  supportsMetrics: boolean;
  supportsMediaUpload: boolean;
  maxPostLength: number;
}

// Channel configurations
export const CHANNEL_CONFIGS: Record<ChannelType, ChannelConfig> = {
  threads: {
    channelType: 'threads',
    displayName: 'Threads',
    icon: 'threads',
    authType: 'oauth',
    authorizationUrl: 'https://threads.net/oauth/authorize',
    tokenUrl: 'https://graph.threads.net/oauth/access_token',
    scopes: ['threads_basic', 'threads_content_publish', 'threads_manage_insights'],
    supportsScheduling: true,
    supportsMetrics: true,
    supportsMediaUpload: true,
    maxPostLength: 500,
  },
  bluesky: {
    channelType: 'bluesky',
    displayName: 'Bluesky',
    icon: 'bluesky',
    authType: 'app_password',
    supportsScheduling: true,
    supportsMetrics: true,
    supportsMediaUpload: true,
    maxPostLength: 300,
  },
  twitter: {
    channelType: 'twitter',
    displayName: 'X (Twitter)',
    icon: 'twitter',
    authType: 'oauth',
    authorizationUrl: 'https://twitter.com/i/oauth2/authorize',
    tokenUrl: 'https://api.twitter.com/2/oauth2/token',
    scopes: ['tweet.read', 'tweet.write', 'users.read', 'offline.access'],
    supportsScheduling: true,
    supportsMetrics: true,
    supportsMediaUpload: true,
    maxPostLength: 280,
  },
  linkedin: {
    channelType: 'linkedin',
    displayName: 'LinkedIn',
    icon: 'linkedin',
    authType: 'oauth',
    authorizationUrl: 'https://www.linkedin.com/oauth/v2/authorization',
    tokenUrl: 'https://www.linkedin.com/oauth/v2/accessToken',
    scopes: ['r_liteprofile', 'w_member_social'],
    supportsScheduling: true,
    supportsMetrics: true,
    supportsMediaUpload: true,
    maxPostLength: 3000,
  },
  instagram: {
    channelType: 'instagram',
    displayName: 'Instagram',
    icon: 'instagram',
    authType: 'oauth',
    authorizationUrl: 'https://api.instagram.com/oauth/authorize',
    tokenUrl: 'https://api.instagram.com/oauth/access_token',
    scopes: ['user_profile', 'user_media'],
    supportsScheduling: true,
    supportsMetrics: true,
    supportsMediaUpload: true,
    maxPostLength: 2200,
  },
  facebook: {
    channelType: 'facebook',
    displayName: 'Facebook Pages',
    icon: 'facebook',
    authType: 'oauth',
    authorizationUrl: 'https://www.facebook.com/v21.0/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v21.0/oauth/access_token',
    scopes: ['pages_manage_posts', 'pages_read_engagement', 'pages_show_list'],
    supportsScheduling: true,
    supportsMetrics: true,
    supportsMediaUpload: true,
    maxPostLength: 63206, // Facebook's character limit
  },
  mastodon: {
    channelType: 'mastodon',
    displayName: 'Mastodon',
    icon: 'mastodon',
    authType: 'oauth',
    // Note: Mastodon is federated, so these URLs are per-instance
    // The actual URLs are constructed dynamically: https://{instance}/oauth/authorize
    supportsScheduling: true,
    supportsMetrics: true,
    supportsMediaUpload: true,
    maxPostLength: 500,
  },
  telegram: {
    channelType: 'telegram',
    displayName: 'Telegram',
    icon: 'telegram',
    authType: 'app_password',  // Uses bot tokens
    supportsScheduling: true,
    supportsMetrics: false,  // Bot API has limited metrics
    supportsMediaUpload: true,
    maxPostLength: 4096,  // Telegram message limit
  },
};
