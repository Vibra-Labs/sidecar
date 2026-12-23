/**
 * Domain types shared across the mobile app.
 * Shapes mirror the backend routes in functions/src/routes/*.ts after normalization.
 */

// ---------------------------------------------------------------------------
// Accounts & posts
// ---------------------------------------------------------------------------

export type Platform = 'threads' | 'instagram' | 'facebook' | 'bluesky' | 'mastodon';

export type AccountStatus = 'active' | 'invalid' | 'disconnected';

export interface UserProfile {
  id: string;
  email: string;
  displayName?: string;
  photoURL?: string;
  createdAt: string;
  subscriptionStatus?: string;
}

export interface ThreadsAccount {
  id: string;
  username: string;
  platform: Platform;
  status: AccountStatus;
  profilePictureUrl?: string;
  followersCount?: number;
  displayName?: string;
  /** True when the platform token expired and the user must reconnect. */
  needsReauth?: boolean;
  statusReason?: string | null;
  isPrimary?: boolean;
}

export interface PostMedia {
  url: string;
  type?: string;
  thumbnailUrl?: string;
}

export interface PostMetrics {
  likes: number;
  replies: number;
  reposts: number;
  views: number;
}

export interface Post {
  id: string;
  text: string;
  status: 'draft' | 'scheduled' | 'published' | 'failed';
  publishedAt?: string;
  scheduledFor?: string;
  metrics?: PostMetrics;
  accountId?: string;
  platform?: string;
  /** First media URL (kept for backward compatibility). */
  mediaUrl?: string;
  media?: PostMedia[];
  /** Permalink on the platform. */
  url?: string;
}

/** Backend status 'scheduled' is normalized to 'pending'. */
export type ScheduledPostStatus = 'pending' | 'publishing' | 'published' | 'failed';

export interface ScheduledPost {
  id: string;
  content: string;
  scheduledFor: string;
  status: ScheduledPostStatus;
  accountId: string;
  platform: string;
  createdAt: string;
  updatedAt?: string;
  media?: PostMedia[];
  accountHandle?: string | null;
  failureReason?: string | null;
  permalink?: string | null;
}

export interface PostsPage {
  posts: Post[];
  /** ISO date to pass as the next `cursor`; null when there are no more posts. */
  nextCursor: string | null;
}

export interface PublishResult {
  postId: string;
  permalink: string | null;
  internalId: string | null;
}

export interface ScheduledPostPatch {
  text?: string;
  scheduledTime?: Date | string;
  /** Set to 'scheduled' to re-queue a failed post. */
  status?: 'scheduled';
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

export interface FollowerHistoryPoint {
  /** ISO date string */
  date: string;
  count: number;
}

export interface FollowerHistory {
  current: number;
  /** Sorted oldest -> newest */
  history: FollowerHistoryPoint[];
  /** Absolute change over the window */
  change: number;
  percentChange: number;
  /** True when the backend has never synced a follower count for this account */
  needsSync: boolean;
}

export type TrendDirection = 'up' | 'down' | 'stable';

export interface EngagementTrendPoint {
  date: string;
  engagementRate: number;
  totalEngagement: number;
  totalViews: number;
  postCount: number;
}

export interface DashboardStats {
  totalFollowers: number;
  /** Follower percent change over periodDays (kept for backward compatibility). */
  followerGrowth: number;
  totalPosts: number;
  totalEngagement: number;
  /** Average engagement rate (%) over periodDays */
  engagementRate: number;
  followerHistory: FollowerHistoryPoint[];
  /** Absolute follower change over periodDays */
  followerChange: number;
  followerPercentChange: number;
  followerNeedsSync: boolean;
  periodDays: number;
  engagementTrend: EngagementTrendPoint[];
  /** Daily engagement rates, oldest -> newest */
  engagementSparkline: number[];
  totalViews: number;
  /** Engagement-rate change (percentage points) between first and second half of period */
  erChange: number;
  erTrend: TrendDirection;
  /** False when that half of the dashboard failed to load */
  hasFollowerData: boolean;
  hasEngagementData: boolean;
}

// ---------------------------------------------------------------------------
// Predictions / best times
// ---------------------------------------------------------------------------

export type DataQuality = 'excellent' | 'good' | 'limited' | 'insufficient';

export interface BestTimeSlot {
  /** 0 = Sunday. Backend computes this in server time (UTC). */
  dayOfWeek: number;
  /** 0-23, backend server time (UTC). */
  hour: number;
  /** Predicted engagement / recommendation score */
  score: number;
  confidence: number;
  basedOnPosts: number;
  /** Local-time label of the next occurrence, e.g. "Tue 7 PM" */
  label: string;
  nextOccurrence: Date;
}

export interface BestTimesResult {
  slots: BestTimeSlot[];
  nextBestSlot: BestTimeSlot | null;
  basedOnPosts: number;
  dataQuality: DataQuality;
}

export interface WeeklyForecast {
  week: string;
  predictedPosts: number;
  predictedEngagement: number;
  predictedFollowerGrowth: number;
  trend: 'up' | 'stable' | 'down';
  confidence: number;
}

export interface PerformanceBenchmark {
  yourAvgEngagement: number;
  yourAvgViews: number;
  yourPostingFrequency: number;
  trend: 'improving' | 'stable' | 'declining';
  topPerformingContent: { type: string; avgEngagement: number }[];
  recommendations: string[];
}

export interface PredictionsSummary {
  nextBestTime: BestTimeSlot | null;
  dataQuality: DataQuality;
  weeklyTrend: 'growing' | 'stable' | 'declining';
  weeklyGrowthRate: number;
  performanceTrend: 'improving' | 'stable' | 'declining';
  avgEngagement: number;
  topRecommendation: string | null;
  bestTimes: BestTimeSlot[];
  forecast: WeeklyForecast[];
  benchmark: PerformanceBenchmark;
}

export interface PostingRecommendation {
  dayOfWeek: number;
  hour: number;
  score: number;
  confidence: 'low' | 'medium' | 'high';
  reason: string;
  label: string;
  nextOccurrence: Date;
}

export interface PostingRecommendations {
  recommendations: PostingRecommendation[];
  basedOnPosts: number;
  confidence: string;
}

// ---------------------------------------------------------------------------
// AI
// ---------------------------------------------------------------------------

export interface GeneratePostParams {
  accountId: string;
  platform: Platform;
  prompt?: string;
  tone?: string;
  maxLength?: number;
  includeEmojis?: boolean;
  includeHashtags?: boolean;
}

export interface GeneratedPost {
  text: string;
  postsRemaining: number;
  contentLimit: number;
  isFreeTier: boolean;
  billingPeriodEnd: string | null;
}

export interface ImproveTextParams {
  originalText: string;
  improvements?: string[];
  tone?: string;
  maxLength?: number;
  platform?: Platform;
}

export interface ImproveTextResult {
  suggestions: string[];
  /** -1 when unknown (e.g. admin impersonation) */
  improvementsRemaining: number;
  improvementLimit: number;
  isFreeTier: boolean;
}

// ---------------------------------------------------------------------------
// Platform limits & validation
// ---------------------------------------------------------------------------

export interface PlatformLimitInfo {
  channelType: string;
  name: string;
  charLimit: number;
  maxImages: number;
  maxImageSizeBytes?: number;
  supportsVideo: boolean;
  supportsLinks: boolean;
  requiresMedia: boolean;
}

export type PlatformLimitsMap = Partial<Record<string, PlatformLimitInfo>>;

export type LimitViolationType =
  | 'POST_TOO_LONG'
  | 'TOO_MANY_IMAGES'
  | 'IMAGE_TOO_LARGE'
  | 'MEDIA_REQUIRED'
  | 'VIDEO_NOT_SUPPORTED';

export interface LimitViolation {
  channelType: string;
  platformName: string;
  violationType: LimitViolationType | string;
  limit: number;
  actual: number;
  message: string;
  suggestedContent?: string;
}

export interface ValidatePostParams {
  accountId: string;
  platform: Platform;
  content: string;
  media?: PostMedia[];
}

export interface PostValidationResult {
  valid: boolean;
  violations: LimitViolation[];
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export interface BrandSetupStatus {
  setupCompleted: boolean;
}

export interface QueueStatus {
  paused: boolean;
  pausedAt: string | null;
  resumedAt: string | null;
  pendingPostsCount: number;
}

export interface EmailPreferences {
  welcomeEmails: boolean;
  digestEmails: boolean;
  alertEmails: boolean;
}

export type EmailPreferencesUpdate = Partial<EmailPreferences>;

// ---------------------------------------------------------------------------
// Drafts (local only)
// ---------------------------------------------------------------------------

export interface Draft {
  id: string;
  text: string;
  mediaUris: string[];
  accountId: string | null;
  platform: Platform | null;
  /** ISO date string */
  updatedAt: string;
}

export interface SaveDraftInput {
  id?: string;
  text: string;
  mediaUris: string[];
  accountId: string | null;
  platform: Platform | null;
  updatedAt?: string;
}
