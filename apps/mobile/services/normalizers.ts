/**
 * API Response Normalizers
 * Turn untrusted backend JSON (`unknown`) into typed domain objects.
 */

import {
  AccountStatus,
  BestTimeSlot,
  BestTimesResult,
  DashboardStats,
  DataQuality,
  EmailPreferences,
  EngagementTrendPoint,
  FollowerHistory,
  FollowerHistoryPoint,
  LimitViolation,
  PerformanceBenchmark,
  Platform,
  PlatformLimitInfo,
  PlatformLimitsMap,
  Post,
  PostingRecommendation,
  PostingRecommendations,
  PostMedia,
  PostMetrics,
  PredictionsSummary,
  QueueStatus,
  ScheduledPost,
  ScheduledPostStatus,
  ThreadsAccount,
  TrendDirection,
  WeeklyForecast,
} from '../types';
import { formatSlotLabel, getNextSlotOccurrence } from '../lib/utils';

// ---------------------------------------------------------------------------
// Primitive helpers
// ---------------------------------------------------------------------------

export type UnknownRecord = Record<string, unknown>;

export function asRecord(value: unknown): UnknownRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : {};
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** First non-empty string among values */
export function asString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

/** First finite number among values (numeric strings accepted) */
export function asNumber(...values: unknown[]): number | undefined {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
      return Number(value);
    }
  }
  return undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

const PLATFORMS: readonly Platform[] = ['threads', 'instagram', 'facebook', 'bluesky', 'mastodon'];
const ACCOUNT_STATUSES: readonly AccountStatus[] = ['active', 'invalid', 'disconnected'];

export function normalizePlatform(value: unknown): Platform {
  return oneOf(value, PLATFORMS, 'threads');
}

// ---------------------------------------------------------------------------
// Accounts & posts
// ---------------------------------------------------------------------------

export function normalizeAccount(raw: unknown): ThreadsAccount {
  const r = asRecord(raw);
  return {
    id: asString(r.accountId, r.id) ?? '',
    username: asString(r.handle, r.username, r.displayName) ?? '',
    platform: normalizePlatform(r.platform ?? r.channelType),
    status: oneOf(r.status, ACCOUNT_STATUSES, r.status === undefined ? 'active' : 'invalid'),
    profilePictureUrl: asString(r.avatarUrl, r.profilePictureUrl, r.profilePicture, r.avatar),
    followersCount: asNumber(r.followersCount, r.followers) ?? 0,
    displayName: asString(r.displayName),
    needsReauth: asBoolean(r.needsReauth),
    statusReason: asString(r.statusReason) ?? null,
    isPrimary: asBoolean(r.isPrimary),
  };
}

export function normalizeMedia(raw: unknown): PostMedia[] {
  const media: PostMedia[] = [];
  for (const item of asArray(raw)) {
    const r = asRecord(item);
    const url = asString(r.url, r.thumbnailUrl);
    if (!url) continue;
    media.push({ url, type: asString(r.type, r.mediaType), thumbnailUrl: asString(r.thumbnailUrl) });
  }
  return media;
}

export function normalizeMetrics(raw: unknown): PostMetrics | undefined {
  if (raw === undefined || raw === null) return undefined;
  const r = asRecord(raw);
  return {
    likes: asNumber(r.likes, r.likeCount) ?? 0,
    replies: asNumber(r.replies, r.replyCount) ?? 0,
    reposts: asNumber(r.reposts, r.repostCount, r.quotes) ?? 0,
    views: asNumber(r.views, r.viewCount, r.impressions) ?? 0,
  };
}

const POST_STATUSES: readonly Post['status'][] = ['draft', 'scheduled', 'published', 'failed'];

export function normalizePost(raw: unknown): Post {
  const r = asRecord(raw);
  const media = normalizeMedia(r.media);
  return {
    id: asString(r.id, r.postId) ?? '',
    text: asString(r.text, r.content, r.caption, r.message) ?? '',
    status: oneOf(r.status, POST_STATUSES, 'published'),
    publishedAt: asString(r.publishedAt, r.createdAt),
    scheduledFor: asString(r.scheduledFor),
    accountId: asString(r.accountId),
    platform: asString(r.platform, r.channelType),
    metrics: normalizeMetrics(r.metrics),
    media,
    mediaUrl: asString(r.mediaUrl) ?? media[0]?.url,
    url: asString(r.url, r.permalink),
  };
}

const SCHEDULED_STATUSES: readonly ScheduledPostStatus[] = ['pending', 'publishing', 'published', 'failed'];

export function normalizeScheduledPost(raw: unknown): ScheduledPost {
  const r = asRecord(raw);
  // Backend stores queued posts as 'scheduled'; the app has always called that 'pending'
  const status = r.status === 'scheduled' ? 'pending' : oneOf(r.status, SCHEDULED_STATUSES, 'pending');
  return {
    id: asString(r.id, r.postId) ?? '',
    content: asString(r.content, r.text) ?? '',
    scheduledFor: asString(r.scheduledFor, r.scheduledAt) ?? '',
    status,
    accountId: asString(r.accountId) ?? '',
    platform: asString(r.channelType, r.platform) ?? 'threads',
    createdAt: asString(r.createdAt) ?? new Date().toISOString(),
    updatedAt: asString(r.updatedAt),
    media: normalizeMedia(r.media),
    accountHandle: asString(r.accountHandle) ?? null,
    failureReason: asString(r.failureReason) ?? null,
    permalink: asString(r.permalink) ?? null,
  };
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

export function normalizeFollowerHistory(raw: unknown): FollowerHistory {
  const r = asRecord(raw);
  const history: FollowerHistoryPoint[] = [];
  for (const item of asArray(r.history)) {
    const point = asRecord(item);
    const date = asString(point.date);
    const count = asNumber(point.count);
    if (date && count !== undefined) history.push({ date, count });
  }
  // Backend returns newest first; charts want oldest first
  history.sort((a, b) => a.date.localeCompare(b.date));

  return {
    current: asNumber(r.current) ?? 0,
    history,
    change: asNumber(r.change) ?? 0,
    percentChange: asNumber(r.percentChange) ?? 0,
    needsSync: r.needsSync === true || r.error === 'FOLLOWER_COUNT_NOT_AVAILABLE',
  };
}

export interface EngagementTrend {
  trend: EngagementTrendPoint[];
  sparkline: number[];
  avgEngagementRate: number;
  totalEngagement: number;
  totalViews: number;
  totalPosts: number;
  erChange: number;
  erTrend: TrendDirection;
}

export function normalizeEngagementTrend(raw: unknown): EngagementTrend {
  const r = asRecord(raw);
  const summary = asRecord(r.summary);
  const trend: EngagementTrendPoint[] = asArray(r.trend).map((item) => {
    const p = asRecord(item);
    return {
      date: asString(p.date) ?? '',
      engagementRate: asNumber(p.engagementRate) ?? 0,
      totalEngagement: asNumber(p.totalEngagement) ?? 0,
      totalViews: asNumber(p.totalViews) ?? 0,
      postCount: asNumber(p.postCount) ?? 0,
    };
  });
  const sparklineRaw = asArray(r.sparkline);
  const sparkline: number[] =
    sparklineRaw.length > 0
      ? sparklineRaw.map((v) => asNumber(v) ?? 0)
      : trend.map((p) => p.engagementRate);

  return {
    trend,
    sparkline,
    avgEngagementRate: asNumber(summary.avgEngagementRate) ?? 0,
    totalEngagement: asNumber(summary.totalEngagement) ?? 0,
    totalViews: asNumber(summary.totalViews) ?? 0,
    totalPosts: asNumber(summary.totalPosts) ?? 0,
    erChange: asNumber(summary.erChange) ?? 0,
    erTrend: oneOf(summary.erTrend, ['up', 'down', 'stable'] as const, 'stable'),
  };
}

/**
 * Combine follower history + engagement trend into DashboardStats.
 * Either input may be null when that request failed.
 */
export function buildDashboardStats(
  followers: FollowerHistory | null,
  engagement: EngagementTrend | null,
  periodDays: number
): DashboardStats {
  return {
    totalFollowers: followers?.current ?? 0,
    followerGrowth: followers?.percentChange ?? 0,
    followerHistory: followers?.history ?? [],
    followerChange: followers?.change ?? 0,
    followerPercentChange: followers?.percentChange ?? 0,
    followerNeedsSync: followers?.needsSync ?? false,
    periodDays,
    totalPosts: engagement?.totalPosts ?? 0,
    totalEngagement: engagement?.totalEngagement ?? 0,
    engagementRate: engagement?.avgEngagementRate ?? 0,
    engagementTrend: engagement?.trend ?? [],
    engagementSparkline: engagement?.sparkline ?? [],
    totalViews: engagement?.totalViews ?? 0,
    erChange: engagement?.erChange ?? 0,
    erTrend: engagement?.erTrend ?? 'stable',
    hasFollowerData: followers !== null,
    hasEngagementData: engagement !== null,
  };
}

/**
 * Normalize a flat/legacy dashboard stats object (e.g. from cache).
 */
export function normalizeDashboardStats(raw: unknown): DashboardStats {
  const r = asRecord(raw);
  const base = buildDashboardStats(null, null, asNumber(r.periodDays) ?? 30);
  const history = normalizeFollowerHistory({ history: r.followerHistory }).history;
  return {
    ...base,
    totalFollowers: asNumber(r.totalFollowers, r.followers, r.followerCount) ?? 0,
    followerGrowth: asNumber(r.followerGrowth, r.growth) ?? 0,
    totalPosts: asNumber(r.totalPosts, r.postCount) ?? 0,
    totalEngagement: asNumber(r.totalEngagement, r.engagement) ?? 0,
    engagementRate: asNumber(r.engagementRate, r.rate) ?? 0,
    followerHistory: history,
    followerChange: asNumber(r.followerChange) ?? 0,
    followerPercentChange: asNumber(r.followerPercentChange, r.followerGrowth) ?? 0,
    engagementSparkline: asArray(r.engagementSparkline).map((v) => asNumber(v) ?? 0),
    totalViews: asNumber(r.totalViews) ?? 0,
    erChange: asNumber(r.erChange) ?? 0,
    erTrend: oneOf(r.erTrend, ['up', 'down', 'stable'] as const, 'stable'),
    hasFollowerData: r.hasFollowerData !== false,
    hasEngagementData: r.hasEngagementData !== false,
  };
}

// ---------------------------------------------------------------------------
// Predictions
// ---------------------------------------------------------------------------

const DATA_QUALITIES: readonly DataQuality[] = ['excellent', 'good', 'limited', 'insufficient'];

/** Returns null when the slot has no valid day/hour. */
export function normalizeBestTimeSlot(raw: unknown, now: Date = new Date()): BestTimeSlot | null {
  const r = asRecord(raw);
  const dayOfWeek = asNumber(r.dayOfWeek);
  const hour = asNumber(r.hour);
  if (dayOfWeek === undefined || hour === undefined || dayOfWeek < 0 || dayOfWeek > 6 || hour < 0 || hour > 23) {
    return null;
  }
  const nextOccurrence = getNextSlotOccurrence(dayOfWeek, hour, now, 'utc');
  return {
    dayOfWeek,
    hour,
    score: asNumber(r.predictedEngagement, r.score) ?? 0,
    confidence: asNumber(r.confidence) ?? 0,
    basedOnPosts: asNumber(r.basedOnPosts) ?? 0,
    label: formatSlotLabel(nextOccurrence),
    nextOccurrence,
  };
}

function normalizeSlots(raw: unknown, now: Date): BestTimeSlot[] {
  return asArray(raw)
    .map((item) => normalizeBestTimeSlot(item, now))
    .filter((slot): slot is BestTimeSlot => slot !== null);
}

export function normalizeBestTimes(raw: unknown, now: Date = new Date()): BestTimesResult {
  const r = asRecord(raw);
  return {
    slots: normalizeSlots(r.predictions, now),
    nextBestSlot: r.nextBestSlot ? normalizeBestTimeSlot(r.nextBestSlot, now) : null,
    basedOnPosts: asNumber(r.basedOnPosts) ?? 0,
    dataQuality: oneOf(r.dataQuality, DATA_QUALITIES, 'insufficient'),
  };
}

function normalizeForecast(raw: unknown): WeeklyForecast[] {
  return asArray(raw).map((item) => {
    const f = asRecord(item);
    return {
      week: asString(f.week) ?? '',
      predictedPosts: asNumber(f.predictedPosts) ?? 0,
      predictedEngagement: asNumber(f.predictedEngagement) ?? 0,
      predictedFollowerGrowth: asNumber(f.predictedFollowerGrowth) ?? 0,
      trend: oneOf(f.trend, ['up', 'stable', 'down'] as const, 'stable'),
      confidence: asNumber(f.confidence) ?? 0,
    };
  });
}

const PERFORMANCE_TRENDS = ['improving', 'stable', 'declining'] as const;

function normalizeBenchmark(raw: unknown): PerformanceBenchmark {
  const b = asRecord(raw);
  return {
    yourAvgEngagement: asNumber(b.yourAvgEngagement) ?? 0,
    yourAvgViews: asNumber(b.yourAvgViews) ?? 0,
    yourPostingFrequency: asNumber(b.yourPostingFrequency) ?? 0,
    trend: oneOf(b.trend, PERFORMANCE_TRENDS, 'stable'),
    topPerformingContent: asArray(b.topPerformingContent).map((item) => {
      const c = asRecord(item);
      return { type: asString(c.type) ?? '', avgEngagement: asNumber(c.avgEngagement) ?? 0 };
    }),
    recommendations: asArray(b.recommendations).filter((s): s is string => typeof s === 'string'),
  };
}

export function normalizePredictionsSummary(raw: unknown, now: Date = new Date()): PredictionsSummary {
  const r = asRecord(raw);
  const summary = asRecord(r.summary);
  return {
    nextBestTime: summary.nextBestTime ? normalizeBestTimeSlot(summary.nextBestTime, now) : null,
    dataQuality: oneOf(summary.dataQuality, DATA_QUALITIES, 'insufficient'),
    weeklyTrend: oneOf(summary.weeklyTrend, ['growing', 'stable', 'declining'] as const, 'stable'),
    weeklyGrowthRate: asNumber(summary.weeklyGrowthRate) ?? 0,
    performanceTrend: oneOf(summary.performanceTrend, PERFORMANCE_TRENDS, 'stable'),
    avgEngagement: asNumber(summary.avgEngagement) ?? 0,
    topRecommendation: asString(summary.topRecommendation) ?? null,
    bestTimes: normalizeSlots(r.bestTimes, now),
    forecast: normalizeForecast(r.forecast),
    benchmark: normalizeBenchmark(r.benchmark),
  };
}

export function normalizePostingRecommendations(raw: unknown, now: Date = new Date()): PostingRecommendations {
  const r = asRecord(raw);
  const recommendations: PostingRecommendation[] = [];
  for (const item of asArray(r.recommendations)) {
    const slot = normalizeBestTimeSlot(item, now);
    if (!slot) continue;
    const rec = asRecord(item);
    recommendations.push({
      dayOfWeek: slot.dayOfWeek,
      hour: slot.hour,
      score: asNumber(rec.score) ?? 0,
      confidence: oneOf(rec.confidence, ['low', 'medium', 'high'] as const, 'low'),
      reason: asString(rec.reason) ?? '',
      label: slot.label,
      nextOccurrence: slot.nextOccurrence,
    });
  }
  return {
    recommendations,
    basedOnPosts: asNumber(r.basedOnPosts) ?? 0,
    confidence: asString(r.confidence) ?? 'low',
  };
}

// ---------------------------------------------------------------------------
// Limits, validation, settings
// ---------------------------------------------------------------------------

export function normalizePlatformLimits(raw: unknown): PlatformLimitsMap {
  const map: PlatformLimitsMap = {};
  for (const item of asArray(asRecord(raw).platforms)) {
    const p = asRecord(item);
    const channelType = asString(p.channelType);
    const charLimit = asNumber(p.charLimit);
    if (!channelType || charLimit === undefined) continue;
    const info: PlatformLimitInfo = {
      channelType,
      name: asString(p.name) ?? channelType,
      charLimit,
      maxImages: asNumber(p.maxImages) ?? 0,
      maxImageSizeBytes: asNumber(p.maxImageSizeBytes),
      supportsVideo: p.supportsVideo === true,
      supportsLinks: p.supportsLinks !== false,
      requiresMedia: p.requiresMedia === true,
    };
    map[channelType] = info;
  }
  return map;
}

export function normalizeViolations(raw: unknown): LimitViolation[] {
  return asArray(raw).map((item) => {
    const v = asRecord(item);
    return {
      channelType: asString(v.channelType) ?? '',
      platformName: asString(v.platformName) ?? '',
      violationType: asString(v.violationType) ?? '',
      limit: asNumber(v.limit) ?? 0,
      actual: asNumber(v.actual) ?? 0,
      message: asString(v.message) ?? '',
      suggestedContent: asString(v.suggestedContent),
    };
  });
}

export function normalizeQueueStatus(raw: unknown): QueueStatus {
  const r = asRecord(raw);
  return {
    paused: r.paused === true,
    pausedAt: asString(r.pausedAt) ?? null,
    resumedAt: asString(r.resumedAt) ?? null,
    pendingPostsCount: asNumber(r.pendingPostsCount) ?? 0,
  };
}

export function normalizeEmailPreferences(raw: unknown): EmailPreferences {
  const r = asRecord(raw);
  const prefs = asRecord(r.preferences);
  const sequence = asRecord(r.emailSequence);
  return {
    welcomeEmails: prefs.welcomeEmails !== false && sequence.unsubscribed !== true,
    digestEmails: prefs.emailDigestFrequency !== 'never',
    alertEmails: prefs.emailAlerts !== false,
  };
}

/**
 * Normalize an array of items using a normalizer function
 */
export function normalizeArray<T>(items: unknown, normalizer: (item: unknown) => T): T[] {
  return asArray(items).map(normalizer);
}
