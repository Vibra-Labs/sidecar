/**
 * Predictive Analytics Service v2.0
 *
 * IMPROVED with proper statistical methods:
 * - Recency-weighted historical data (exponential decay)
 * - Learned engagement weights from user data
 * - Additive feature coefficients (not multiplicative)
 * - Exponential smoothing for forecasting (not linear regression)
 * - Robust statistics (median, IQR) for outlier resistance
 * - Proper confidence intervals
 * - Bayesian priors for cold-start users
 * - Minimum sample size enforcement
 *
 * No external ML APIs required.
 */

import { FirestoreDAO } from '../dao/firestore';
import {
  predictionCache,
  makePredictionKey,
  getCachedPrediction,
  cachePrediction,
} from './predictionCache';
import logger from '../utils/logger';

// ============================================================================
// TYPES
// ============================================================================

export type ChannelType = 'threads' | 'bluesky' | 'instagram' | 'facebook' | 'mastodon' | 'telegram';

interface PostMetrics {
  likes?: number;
  replies?: number;
  reposts?: number;
  quotes?: number;
  views?: number;
}

interface HistoricalPost {
  publishedAt: Date;
  text?: string;
  metrics: PostMetrics;
  mediaType?: string;
}

interface EngagementWeights {
  likes: number;
  replies: number;
  reposts: number;
  quotes: number;
}

interface LearnedMultipliers {
  videoBoost: number;
  imageBoost: number;
  optimalLengthBoost: number;
  peakHourBoost: number;
  peakDayBoost: number;
  hashtagBoost: number;
  optimalLengthRange: [number, number];
}

interface TimeSlotPrediction {
  hour: number;
  dayOfWeek: number;
  predictedEngagement: number;
  confidence: number;
  confidenceInterval: [number, number];
  basedOnPosts: number;
  formattedTime: string;
  dayName: string;
}

interface EngagementPrediction {
  predictedLikes: { min: number; expected: number; max: number };
  predictedReplies: { min: number; expected: number; max: number };
  predictedReposts: { min: number; expected: number; max: number };
  predictedViews: { min: number; expected: number; max: number };
  engagementScore: number;
  viralPotential: 'low' | 'medium' | 'high';
  confidence: number;
  factors: string[];
}

interface WeeklyForecast {
  week: string;
  predictedPosts: number;
  predictedEngagement: number;
  predictedFollowerGrowth: number;
  trend: 'up' | 'stable' | 'down';
  confidence: number;
  confidenceInterval: [number, number];
}

interface ContentScore {
  overallScore: number;
  factors: {
    length: { score: number; feedback: string };
    timing: { score: number; feedback: string };
    hashtags: { score: number; feedback: string };
    media: { score: number; feedback: string };
    historicalPerformance: { score: number; feedback: string };
  };
  suggestions: string[];
}

// ============================================================================
// CONSTANTS
// ============================================================================

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Minimum sample sizes for statistical validity
const MIN_POSTS_FOR_PREDICTION = 10;
const MIN_POSTS_PER_TIME_SLOT = 3;
const MIN_WEEKS_FOR_FORECAST = 4;

// Recency weighting: half-life in days
const RECENCY_HALF_LIFE_DAYS = 30;

// Industry-wide Bayesian priors (used for cold-start)
const INDUSTRY_PRIORS = {
  bestHours: [9, 10, 11, 12, 17, 18, 19, 20],
  bestDays: [1, 2, 3, 4], // Mon-Thu
  avgEngagementRate: 2.5, // 2.5% is typical
  defaultWeights: { likes: 0.4, replies: 0.3, reposts: 0.2, quotes: 0.1 },
  defaultMultipliers: {
    videoBoost: 0.25,
    imageBoost: 0.12,
    optimalLengthBoost: 0.10,
    peakHourBoost: 0.15,
    peakDayBoost: 0.08,
    hashtagBoost: 0.05,
    optimalLengthRange: [100, 280] as [number, number],
  },
  priorWeight: 20, // Equivalent to 20 samples
};

// ============================================================================
// PLATFORM METRIC NORMALIZATION
// ============================================================================

/**
 * Normalize platform-specific metrics to a common schema.
 * Different platforms use different field names for similar concepts.
 *
 * Mapping:
 * | Normalized | Threads   | Instagram    | Bluesky    | Facebook                      | Mastodon         |
 * |------------|-----------|--------------|------------|-------------------------------|------------------|
 * | likes      | likes     | likeCount    | likeCount  | reactions.total_count         | favouritesCount  |
 * | replies    | replies   | commentsCount| replyCount | comments.summary.total_count  | repliesCount     |
 * | reposts    | reposts   | N/A          | repostCount| shares.count                  | reblogsCount     |
 * | views      | views     | reach        | N/A        | impressions                   | N/A              |
 */
function normalizeMetrics(post: any, channelType: ChannelType): PostMetrics {
  switch (channelType) {
    case 'threads':
      return {
        likes: post.likes ?? post.metrics?.likes ?? 0,
        replies: post.replies ?? post.metrics?.replies ?? 0,
        reposts: post.reposts ?? post.metrics?.reposts ?? 0,
        quotes: post.quotes ?? post.metrics?.quotes ?? 0,
        views: post.views ?? post.metrics?.views ?? 0,
      };

    case 'instagram':
      return {
        likes: post.likeCount ?? 0,
        replies: post.commentsCount ?? 0,
        reposts: 0, // Instagram doesn't have native reposts
        quotes: 0,
        views: post.reach ?? post.impressionsCount ?? 0,
      };

    case 'bluesky':
      return {
        likes: post.likeCount ?? 0,
        replies: post.replyCount ?? 0,
        reposts: post.repostCount ?? 0,
        quotes: post.quoteCount ?? 0,
        views: 0, // Bluesky doesn't expose view counts
      };

    case 'facebook':
      return {
        likes: post.reactions?.total_count ?? post.likesCount ?? 0,
        replies: post.comments?.summary?.total_count ?? post.commentsCount ?? 0,
        reposts: post.shares?.count ?? post.sharesCount ?? 0,
        quotes: 0,
        views: post.impressions ?? 0,
      };

    case 'mastodon':
      // Mastodon stores metrics in a nested object: post.metrics.favourites, etc.
      return {
        likes: post.metrics?.favourites ?? post.favouritesCount ?? 0,
        replies: post.metrics?.replies ?? post.repliesCount ?? 0,
        reposts: post.metrics?.reblogs ?? post.reblogsCount ?? 0,
        quotes: 0,
        views: 0, // Mastodon doesn't expose view counts
      };

    default:
      // Fallback: try to find common field names
      return {
        likes: post.likes ?? post.likeCount ?? 0,
        replies: post.replies ?? post.replyCount ?? post.commentsCount ?? 0,
        reposts: post.reposts ?? post.repostCount ?? post.sharesCount ?? 0,
        quotes: post.quotes ?? 0,
        views: post.views ?? post.impressions ?? 0,
      };
  }
}

/**
 * Transform posts to HistoricalPost format with normalized metrics
 */
function transformPostsForAnalysis(posts: any[], channelType: ChannelType): HistoricalPost[] {
  return posts.map(post => ({
    publishedAt: post.publishedAt instanceof Date ? post.publishedAt : new Date(post.publishedAt),
    text: post.text ?? post.content ?? post.caption ?? '',
    metrics: normalizeMetrics(post, channelType),
    mediaType: post.mediaType ?? (post.media?.length ? 'image' : undefined),
  }));
}

// ============================================================================
// STATISTICAL UTILITIES
// ============================================================================

function formatHour(hour: number): string {
  if (hour === 0) return '12:00 AM';
  if (hour === 12) return '12:00 PM';
  if (hour < 12) return `${hour}:00 AM`;
  return `${hour - 12}:00 PM`;
}

/**
 * Calculate recency weight using exponential decay
 * Recent posts matter more than old ones
 */
function getRecencyWeight(publishedAt: Date, halfLifeDays: number = RECENCY_HALF_LIFE_DAYS): number {
  const ageMs = Date.now() - new Date(publishedAt).getTime();
  const ageDays = ageMs / (1000 * 60 * 60 * 24);
  return Math.exp(-ageDays * Math.log(2) / halfLifeDays);
}

/**
 * Calculate weighted mean with recency weights
 */
function weightedMean(values: number[], weights: number[]): number {
  if (values.length === 0) return 0;
  let weightedSum = 0;
  let totalWeight = 0;
  for (let i = 0; i < values.length; i++) {
    weightedSum += values[i] * weights[i];
    totalWeight += weights[i];
  }
  return totalWeight > 0 ? weightedSum / totalWeight : 0;
}

/**
 * Calculate median (robust to outliers)
 */
function median(data: number[]): number {
  if (data.length === 0) return 0;
  const sorted = [...data].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Calculate percentile
 */
function percentile(data: number[], p: number): number {
  if (data.length === 0) return 0;
  const sorted = [...data].sort((a, b) => a - b);
  const index = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
}

/**
 * Calculate Interquartile Range (IQR) for outlier-resistant spread
 */
function iqr(data: number[]): { q1: number; median: number; q3: number; iqr: number } {
  const q1 = percentile(data, 25);
  const med = percentile(data, 50);
  const q3 = percentile(data, 75);
  return { q1, median: med, q3, iqr: q3 - q1 };
}

/**
 * Remove outliers using IQR method
 */
function removeOutliers(data: number[]): number[] {
  if (data.length < 4) return data;
  const { q1, q3, iqr: iqrVal } = iqr(data);
  const lowerBound = q1 - 1.5 * iqrVal;
  const upperBound = q3 + 1.5 * iqrVal;
  return data.filter(x => x >= lowerBound && x <= upperBound);
}

/**
 * Calculate standard deviation
 */
function standardDeviation(data: number[]): number {
  if (data.length < 2) return 0;
  const mean = data.reduce((a, b) => a + b, 0) / data.length;
  const squaredDiffs = data.map(x => (x - mean) ** 2);
  return Math.sqrt(squaredDiffs.reduce((a, b) => a + b, 0) / data.length);
}

/**
 * Calculate standard error of the mean
 */
function standardError(data: number[]): number {
  if (data.length < 2) return 0;
  return standardDeviation(data) / Math.sqrt(data.length);
}

/**
 * Calculate confidence interval (95%)
 */
function confidenceInterval(data: number[], level: number = 0.95): [number, number] {
  if (data.length === 0) {
    return [0, 0];
  }
  if (data.length === 1) {
    const val = data[0];
    return [val, val];
  }
  const mean = data.reduce((a, b) => a + b, 0) / data.length;
  const se = standardError(data);
  // z-score for 95% CI is 1.96
  const z = level === 0.95 ? 1.96 : 1.645; // 90% = 1.645
  const margin = z * se;
  return [Math.max(0, mean - margin), mean + margin];
}

/**
 * Bayesian update: blend prior with observed data
 */
function bayesianUpdate(prior: number, observed: number, sampleSize: number, priorWeight: number = INDUSTRY_PRIORS.priorWeight): number {
  const totalWeight = priorWeight + sampleSize;
  return (prior * priorWeight + observed * sampleSize) / totalWeight;
}

/**
 * Calculate correlation between two arrays
 */
function correlation(x: number[], y: number[]): number {
  if (x.length !== y.length || x.length < 2) return 0;
  const n = x.length;
  const xMean = x.reduce((a, b) => a + b, 0) / n;
  const yMean = y.reduce((a, b) => a + b, 0) / n;

  let num = 0, xDenom = 0, yDenom = 0;
  for (let i = 0; i < n; i++) {
    num += (x[i] - xMean) * (y[i] - yMean);
    xDenom += (x[i] - xMean) ** 2;
    yDenom += (y[i] - yMean) ** 2;
  }

  const denom = Math.sqrt(xDenom * yDenom);
  return denom > 0 ? num / denom : 0;
}

/**
 * Holt's Linear Exponential Smoothing for trend forecasting
 * Better than linear regression for non-linear time series
 */
function holtExponentialSmoothing(
  data: number[],
  alpha: number = 0.3,
  beta: number = 0.1,
  periodsAhead: number = 4
): { forecasts: number[]; level: number; trend: number } {
  if (data.length < 2) {
    return { forecasts: Array(periodsAhead).fill(data[0] || 0), level: data[0] || 0, trend: 0 };
  }

  let level = data[0];
  let trend = data[1] - data[0];

  // Smooth through historical data
  for (let i = 1; i < data.length; i++) {
    const prevLevel = level;
    level = alpha * data[i] + (1 - alpha) * (prevLevel + trend);
    trend = beta * (level - prevLevel) + (1 - beta) * trend;
  }

  // Generate forecasts
  const forecasts: number[] = [];
  for (let h = 1; h <= periodsAhead; h++) {
    forecasts.push(Math.max(0, level + h * trend));
  }

  return { forecasts, level, trend };
}

// ============================================================================
// ENGAGEMENT CALCULATION
// ============================================================================

/**
 * Calculate engagement with learned or default weights
 */
function calculateEngagement(metrics: PostMetrics, weights?: EngagementWeights): number {
  const w = weights || INDUSTRY_PRIORS.defaultWeights;
  // Normalize weights to sum to 1 for weighted combination
  const totalWeight = w.likes + w.replies + w.reposts + w.quotes;

  // Guard against division by zero
  if (totalWeight === 0) {
    return 0;
  }

  const normalized = {
    likes: w.likes / totalWeight,
    replies: w.replies / totalWeight,
    reposts: w.reposts / totalWeight,
    quotes: w.quotes / totalWeight,
  };

  // Calculate weighted engagement score
  const rawScore = (metrics.likes || 0) * normalized.likes +
                   (metrics.replies || 0) * normalized.replies +
                   (metrics.reposts || 0) * normalized.reposts +
                   (metrics.quotes || 0) * normalized.quotes;

  // Multiply by total interactions for absolute score
  const totalInteractions = (metrics.likes || 0) + (metrics.replies || 0) +
                            (metrics.reposts || 0) + (metrics.quotes || 0);

  return totalInteractions > 0 ? rawScore * totalInteractions : 0;
}

/**
 * Calculate engagement rate (avoid division by zero)
 */
function calculateEngagementRate(metrics: PostMetrics): number {
  const views = metrics.views;
  // If no views data, return 0 instead of fake rate
  if (!views || views === 0) return 0;

  const engagement = (metrics.likes || 0) + (metrics.replies || 0) + (metrics.reposts || 0);
  return (engagement / views) * 100;
}

/**
 * Learn optimal engagement weights from user's data
 * Uses correlation with views to determine which metrics matter most
 */
function learnEngagementWeights(posts: HistoricalPost[]): EngagementWeights {
  if (posts.length < MIN_POSTS_FOR_PREDICTION) {
    return INDUSTRY_PRIORS.defaultWeights;
  }

  // Filter posts with views data
  const postsWithViews = posts.filter(p => p.metrics.views && p.metrics.views > 0);

  if (postsWithViews.length < MIN_POSTS_FOR_PREDICTION) {
    return INDUSTRY_PRIORS.defaultWeights;
  }

  const viewsArray = postsWithViews.map(p => p.metrics.views || 0);
  const likesArray = postsWithViews.map(p => p.metrics.likes || 0);
  const repliesArray = postsWithViews.map(p => p.metrics.replies || 0);
  const repostsArray = postsWithViews.map(p => p.metrics.reposts || 0);
  const quotesArray = postsWithViews.map(p => p.metrics.quotes || 0);

  // Calculate correlations (higher correlation = more predictive of success)
  let likesCorr = Math.abs(correlation(likesArray, viewsArray));
  let repliesCorr = Math.abs(correlation(repliesArray, viewsArray));
  let repostsCorr = Math.abs(correlation(repostsArray, viewsArray));
  let quotesCorr = Math.abs(correlation(quotesArray, viewsArray));

  // Handle zero correlations
  if (likesCorr + repliesCorr + repostsCorr + quotesCorr === 0) {
    return INDUSTRY_PRIORS.defaultWeights;
  }

  // Blend with Bayesian priors
  const sampleSize = postsWithViews.length;
  likesCorr = bayesianUpdate(INDUSTRY_PRIORS.defaultWeights.likes, likesCorr, sampleSize);
  repliesCorr = bayesianUpdate(INDUSTRY_PRIORS.defaultWeights.replies, repliesCorr, sampleSize);
  repostsCorr = bayesianUpdate(INDUSTRY_PRIORS.defaultWeights.reposts, repostsCorr, sampleSize);
  quotesCorr = bayesianUpdate(INDUSTRY_PRIORS.defaultWeights.quotes, quotesCorr, sampleSize);

  // Normalize
  const total = likesCorr + repliesCorr + repostsCorr + quotesCorr;

  // Guard against division by zero (should never happen after Bayesian update, but safety check)
  if (total === 0) {
    return INDUSTRY_PRIORS.defaultWeights;
  }

  return {
    likes: likesCorr / total,
    replies: repliesCorr / total,
    reposts: repostsCorr / total,
    quotes: quotesCorr / total,
  };
}

/**
 * Learn content multipliers from user's actual performance
 */
function learnContentMultipliers(posts: HistoricalPost[]): LearnedMultipliers {
  if (posts.length < MIN_POSTS_FOR_PREDICTION) {
    return INDUSTRY_PRIORS.defaultMultipliers;
  }

  const weights = learnEngagementWeights(posts);

  // Split posts by media type (HistoricalPost has mediaType directly)
  const videoPosts = posts.filter(p => p.mediaType === 'video');
  const imagePosts = posts.filter(p => p.mediaType === 'image' || p.mediaType === 'carousel');
  const textOnlyPosts = posts.filter(p => !p.mediaType);

  // Calculate average engagement by type
  const videoAvg = videoPosts.length >= 3
    ? median(videoPosts.map(p => calculateEngagement(p.metrics, weights)))
    : 0;
  const imageAvg = imagePosts.length >= 3
    ? median(imagePosts.map(p => calculateEngagement(p.metrics, weights)))
    : 0;
  const textAvg = textOnlyPosts.length >= 3
    ? median(textOnlyPosts.map(p => calculateEngagement(p.metrics, weights)))
    : 0;

  // Calculate boosts relative to text (additive, not multiplicative)
  const baseline = textAvg > 0 ? textAvg : median(posts.map(p => calculateEngagement(p.metrics, weights)));
  const videoBoost = baseline > 0 && videoAvg > 0 ? Math.min(0.5, (videoAvg - baseline) / baseline) : INDUSTRY_PRIORS.defaultMultipliers.videoBoost;
  const imageBoost = baseline > 0 && imageAvg > 0 ? Math.min(0.3, (imageAvg - baseline) / baseline) : INDUSTRY_PRIORS.defaultMultipliers.imageBoost;

  // Find optimal length range
  const lengthBins = [
    { range: [0, 50] as [number, number], engagements: [] as number[] },
    { range: [50, 100] as [number, number], engagements: [] as number[] },
    { range: [100, 200] as [number, number], engagements: [] as number[] },
    { range: [200, 300] as [number, number], engagements: [] as number[] },
    { range: [300, 500] as [number, number], engagements: [] as number[] },
  ];

  for (const post of posts) {
    const len = post.text?.length || 0;
    const eng = calculateEngagement(post.metrics, weights);
    for (const bin of lengthBins) {
      if (len >= bin.range[0] && len < bin.range[1]) {
        bin.engagements.push(eng);
        break;
      }
    }
  }

  // Find best performing length bin
  let bestBin = lengthBins[2]; // Default to 100-200
  let bestMedian = 0;
  for (const bin of lengthBins) {
    if (bin.engagements.length >= 3) {
      const binMedian = median(bin.engagements);
      if (binMedian > bestMedian) {
        bestMedian = binMedian;
        bestBin = bin;
      }
    }
  }

  // Blend learned values with priors using Bayesian update
  const blendedVideo = bayesianUpdate(INDUSTRY_PRIORS.defaultMultipliers.videoBoost, videoBoost, videoPosts.length);
  const blendedImage = bayesianUpdate(INDUSTRY_PRIORS.defaultMultipliers.imageBoost, imageBoost, imagePosts.length);

  return {
    videoBoost: Math.max(0, Math.min(0.5, blendedVideo)),
    imageBoost: Math.max(0, Math.min(0.3, blendedImage)),
    optimalLengthBoost: INDUSTRY_PRIORS.defaultMultipliers.optimalLengthBoost,
    peakHourBoost: INDUSTRY_PRIORS.defaultMultipliers.peakHourBoost,
    peakDayBoost: INDUSTRY_PRIORS.defaultMultipliers.peakDayBoost,
    hashtagBoost: INDUSTRY_PRIORS.defaultMultipliers.hashtagBoost,
    optimalLengthRange: bestBin.range,
  };
}

// ============================================================================
// CALIBRATION UTILITIES
// ============================================================================

interface CalibrationFactors {
  likes: number;
  replies: number;
  reposts: number;
  sampleSize: number;
}

/**
 * Calculate calibration factors from past predictions vs actual results.
 * Returns multipliers to apply to future predictions (actual/predicted ratio).
 */
function calculateCalibrationFactors(
  postsWithPredictions: Array<{
    engagementPrediction: {
      predictedLikes?: { expected: number };
      predictedReplies?: { expected: number };
      predictedReposts?: { expected: number };
    };
    actualMetrics: PostMetrics;
  }>
): CalibrationFactors {
  // Default: no calibration (1.0 multiplier)
  const defaults: CalibrationFactors = { likes: 1.0, replies: 1.0, reposts: 1.0, sampleSize: 0 };

  if (postsWithPredictions.length < 3) {
    return defaults;
  }

  const likesRatios: number[] = [];
  const repliesRatios: number[] = [];
  const repostsRatios: number[] = [];

  for (const post of postsWithPredictions) {
    const pred = post.engagementPrediction;
    const actual = post.actualMetrics;

    // Only include if prediction was > 0 (avoid division by zero)
    if (pred.predictedLikes?.expected && pred.predictedLikes.expected > 0) {
      const ratio = (actual.likes || 0) / pred.predictedLikes.expected;
      // Cap extreme ratios to avoid outliers skewing results
      if (ratio > 0.1 && ratio < 10) {
        likesRatios.push(ratio);
      }
    }

    if (pred.predictedReplies?.expected && pred.predictedReplies.expected > 0) {
      const ratio = (actual.replies || 0) / pred.predictedReplies.expected;
      if (ratio > 0.1 && ratio < 10) {
        repliesRatios.push(ratio);
      }
    }

    if (pred.predictedReposts?.expected && pred.predictedReposts.expected > 0) {
      const ratio = (actual.reposts || 0) / pred.predictedReposts.expected;
      if (ratio > 0.1 && ratio < 10) {
        repostsRatios.push(ratio);
      }
    }
  }

  // Use median of ratios for robustness (avoids outlier influence)
  return {
    likes: likesRatios.length >= 3 ? median(likesRatios) : 1.0,
    replies: repliesRatios.length >= 3 ? median(repliesRatios) : 1.0,
    reposts: repostsRatios.length >= 3 ? median(repostsRatios) : 1.0,
    sampleSize: postsWithPredictions.length,
  };
}

// ============================================================================
// MAIN SERVICE CLASS
// ============================================================================

export class PredictiveAnalyticsService {
  constructor(private dao: FirestoreDAO) {}

  /**
   * Get best time to post predictions based on historical performance
   * Uses recency weighting, robust statistics, and minimum sample enforcement
   */
  async getBestTimesPrediction(
    accountId: string,
    options: { topN?: number; daysBack?: number; channelType?: ChannelType } = {}
  ): Promise<{
    predictions: TimeSlotPrediction[];
    basedOnPosts: number;
    dataQuality: 'excellent' | 'good' | 'limited' | 'insufficient';
    nextBestSlot: TimeSlotPrediction | null;
    engagementWeights: EngagementWeights;
  }> {
    const { topN = 5, daysBack = 90, channelType = 'threads' } = options;

    // Check cache first
    const cacheKey = makePredictionKey(accountId, 'best-times', { topN, daysBack, channelType });
    const cached = getCachedPrediction<any>(cacheKey);
    if (cached) {
      logger.info(`[PredictiveAnalytics] Cache hit for best-times: ${accountId}`);
      return cached;
    }

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysBack);

    // Use channel-agnostic post retrieval
    const rawPosts = await this.dao.getPostsForChannel(accountId, channelType, 1000);
    // Filter by cutoff date and normalize metrics
    const posts = transformPostsForAnalysis(
      rawPosts.filter(p => new Date(p.publishedAt) >= cutoffDate),
      channelType
    );

    if (posts.length < MIN_POSTS_FOR_PREDICTION) {
      return {
        predictions: this.getDefaultTimePredictions(),
        basedOnPosts: posts.length,
        dataQuality: 'insufficient',
        nextBestSlot: null,
        engagementWeights: INDUSTRY_PRIORS.defaultWeights,
      };
    }

    // Learn engagement weights from user's data
    const weights = learnEngagementWeights(posts);

    // Analyze performance by time slot with recency weighting
    const timeSlotStats: Map<string, { engagements: number[]; weights: number[]; count: number }> = new Map();

    for (const post of posts) {
      const publishedAt = new Date(post.publishedAt);
      const hour = publishedAt.getHours();
      const dayOfWeek = publishedAt.getDay();
      const key = `${dayOfWeek}-${hour}`;

      const engagement = calculateEngagement(post.metrics || {}, weights);
      const recencyWeight = getRecencyWeight(publishedAt);

      if (!timeSlotStats.has(key)) {
        timeSlotStats.set(key, { engagements: [], weights: [], count: 0 });
      }

      const stats = timeSlotStats.get(key)!;
      stats.engagements.push(engagement);
      stats.weights.push(recencyWeight);
      stats.count++;
    }

    // Calculate predictions for each time slot
    const predictions: TimeSlotPrediction[] = [];

    for (const [key, stats] of timeSlotStats.entries()) {
      // Skip slots with too few samples
      if (stats.count < MIN_POSTS_PER_TIME_SLOT) continue;

      const [dayStr, hourStr] = key.split('-');
      const dayOfWeek = parseInt(dayStr);
      const hour = parseInt(hourStr);

      // Remove outliers for robust estimate
      const cleanedEngagements = removeOutliers(stats.engagements);

      // Calculate recency-weighted median
      const recencyWeightedMean = weightedMean(stats.engagements, stats.weights);

      // Use median of cleaned data for robustness
      const medianEngagement = median(cleanedEngagements);

      // Blend weighted mean and median
      const predictedEngagement = (recencyWeightedMean + medianEngagement) / 2;

      // Calculate confidence interval
      const ci = confidenceInterval(cleanedEngagements);

      // Calculate confidence score
      const sampleFactor = Math.min(1, stats.count / 15); // Full confidence at 15+ posts
      const iqrData = iqr(cleanedEngagements);
      const cv = medianEngagement > 0 ? iqrData.iqr / medianEngagement : 1;
      const consistencyFactor = Math.max(0, 1 - Math.min(1, cv));

      const confidence = sampleFactor * 0.6 + consistencyFactor * 0.4;

      predictions.push({
        hour,
        dayOfWeek,
        predictedEngagement: Math.round(predictedEngagement * 10) / 10,
        confidence: Math.round(confidence * 100) / 100,
        confidenceInterval: [Math.round(ci[0] * 10) / 10, Math.round(ci[1] * 10) / 10],
        basedOnPosts: stats.count,
        formattedTime: formatHour(hour),
        dayName: DAY_NAMES[dayOfWeek],
      });
    }

    // Sort by predicted engagement and take top N
    predictions.sort((a, b) => b.predictedEngagement - a.predictedEngagement);
    const topPredictions = predictions.slice(0, topN);

    // Find next best slot from current time
    const now = new Date();
    const currentHour = now.getHours();
    const currentDay = now.getDay();

    let nextBestSlot: TimeSlotPrediction | null = null;
    for (const pred of topPredictions) {
      const isAfterNow = pred.dayOfWeek > currentDay ||
        (pred.dayOfWeek === currentDay && pred.hour > currentHour);
      if (isAfterNow) {
        nextBestSlot = pred;
        break;
      }
    }

    if (!nextBestSlot && topPredictions.length > 0) {
      nextBestSlot = topPredictions[0];
    }

    // Determine data quality
    const uniqueSlots = timeSlotStats.size;
    let dataQuality: 'excellent' | 'good' | 'limited' | 'insufficient';
    if (posts.length >= 100 && uniqueSlots >= 20) {
      dataQuality = 'excellent';
    } else if (posts.length >= 50 && uniqueSlots >= 10) {
      dataQuality = 'good';
    } else if (posts.length >= MIN_POSTS_FOR_PREDICTION) {
      dataQuality = 'limited';
    } else {
      dataQuality = 'insufficient';
    }

    const result = {
      predictions: topPredictions,
      basedOnPosts: posts.length,
      dataQuality,
      nextBestSlot,
      engagementWeights: weights,
    };

    // Cache the result
    cachePrediction(cacheKey, result);

    return result;
  }

  /**
   * Predict engagement for a post before publishing
   * Uses learned multipliers (additive) and proper confidence intervals
   * Now includes calibration from past prediction accuracy
   */
  async predictEngagement(
    accountId: string,
    content: {
      text: string;
      scheduledHour?: number;
      scheduledDay?: number;
      hasMedia?: boolean;
      mediaType?: 'image' | 'video' | 'carousel';
      channelType?: ChannelType;
      userId?: string; // Optional: needed for calibration from past predictions
    }
  ): Promise<EngagementPrediction> {
    const channelType = content.channelType || 'threads';

    // Use channel-agnostic post retrieval
    const rawPosts = await this.dao.getPostsForChannel(accountId, channelType, 200);
    const posts = transformPostsForAnalysis(rawPosts, channelType);

    // Calculate calibration factors from past predictions vs actual results
    let calibration: CalibrationFactors = { likes: 1.0, replies: 1.0, reposts: 1.0, sampleSize: 0 };
    if (content.userId) {
      try {
        const postsWithPredictions = await this.dao.getPublishedPostsWithPredictions(
          content.userId,
          accountId,
          20
        );

        if (postsWithPredictions.length >= 3) {
          // Match predictions with actual metrics from synced posts
          const calibrationData: Array<{
            engagementPrediction: any;
            actualMetrics: PostMetrics;
          }> = [];

          for (const predPost of postsWithPredictions) {
            // Find the actual post metrics by channelPostId
            const actualPost = rawPosts.find(p =>
              p.threadsPostId === predPost.channelPostId ||
              p.blueskyPostId === predPost.channelPostId ||
              p.instagramPostId === predPost.channelPostId ||
              p.id === predPost.channelPostId
            );

            if (actualPost) {
              calibrationData.push({
                engagementPrediction: predPost.engagementPrediction,
                actualMetrics: normalizeMetrics(actualPost, channelType),
              });
            }
          }

          if (calibrationData.length >= 3) {
            calibration = calculateCalibrationFactors(calibrationData);
            logger.info(`[PredictiveAnalytics] Calibration factors for ${accountId}:`, calibration);
          }
        }
      } catch (error) {
        // Calibration is optional enhancement - don't fail prediction if it errors
        logger.warn('[PredictiveAnalytics] Error calculating calibration:', error);
      }
    }

    if (posts.length < MIN_POSTS_FOR_PREDICTION) {
      return this.getDefaultEngagementPrediction();
    }

    // Learn weights and multipliers from user data
    const weights = learnEngagementWeights(posts);
    const multipliers = learnContentMultipliers(posts);

    // Calculate baseline metrics with outlier removal
    const likes = removeOutliers(posts.map(p => p.metrics?.likes || 0));
    const replies = removeOutliers(posts.map(p => p.metrics?.replies || 0));
    const reposts = removeOutliers(posts.map(p => p.metrics?.reposts || 0));
    const views = removeOutliers(posts.map(p => p.metrics?.views || 0).filter(v => v > 0));

    // Use IQR for ranges
    const likesStats = iqr(likes);
    const repliesStats = iqr(replies);
    const repostsStats = iqr(reposts);
    const viewsStats = iqr(views.length > 0 ? views : [0]);

    // Calculate mean of posts WITH engagement (non-zero) for better predictions
    // When median is 0 but some posts have engagement, use a blend
    const likesWithEngagement = likes.filter(l => l > 0);
    const repliesWithEngagement = replies.filter(r => r > 0);
    const repostsWithEngagement = reposts.filter(r => r > 0);

    const likesMean = likesWithEngagement.length > 0
      ? likesWithEngagement.reduce((a, b) => a + b, 0) / likesWithEngagement.length
      : 0;
    const repliesMean = repliesWithEngagement.length > 0
      ? repliesWithEngagement.reduce((a, b) => a + b, 0) / repliesWithEngagement.length
      : 0;
    const repostsMean = repostsWithEngagement.length > 0
      ? repostsWithEngagement.reduce((a, b) => a + b, 0) / repostsWithEngagement.length
      : 0;

    // Use smarter expected values: if median is 0 but mean > 0, use a blend
    // This handles cases where most posts have 0 but some have engagement
    const smartExpected = (stats: { median: number; q3: number }, mean: number, withEngagementCount: number, totalCount: number) => {
      if (stats.median > 0) return stats.median;
      if (mean === 0) return 0;
      // Use engagement rate to weight the mean
      const engagementRate = withEngagementCount / totalCount;
      // Expected = mean * engagement_rate (probability-weighted)
      // But ensure at least some value if there's any engagement
      return Math.max(1, Math.round(mean * Math.max(engagementRate, 0.3)));
    };

    const expectedLikes = smartExpected(likesStats, likesMean, likesWithEngagement.length, likes.length);
    const expectedReplies = smartExpected(repliesStats, repliesMean, repliesWithEngagement.length, replies.length);
    const expectedReposts = smartExpected(repostsStats, repostsMean, repostsWithEngagement.length, reposts.length);

    // Calculate ADDITIVE adjustment (not multiplicative)
    let adjustment = 1.0; // Base multiplier
    const factors: string[] = [];

    // Text length factor
    const textLength = content.text?.length || 0;
    if (textLength >= multipliers.optimalLengthRange[0] && textLength <= multipliers.optimalLengthRange[1]) {
      adjustment += multipliers.optimalLengthBoost;
      factors.push(`Optimal length (${multipliers.optimalLengthRange[0]}-${multipliers.optimalLengthRange[1]} chars)`);
    } else if (textLength < 50) {
      adjustment -= 0.10;
      factors.push('Short text may reduce engagement');
    }

    // Time factor
    if (content.scheduledHour !== undefined) {
      if (INDUSTRY_PRIORS.bestHours.includes(content.scheduledHour)) {
        adjustment += multipliers.peakHourBoost;
        factors.push('Posting during peak hours');
      }
    }

    // Day factor
    if (content.scheduledDay !== undefined) {
      if (INDUSTRY_PRIORS.bestDays.includes(content.scheduledDay)) {
        adjustment += multipliers.peakDayBoost;
        factors.push('Posting on high-activity weekday');
      }
    }

    // Media factor
    if (content.hasMedia) {
      if (content.mediaType === 'video') {
        adjustment += multipliers.videoBoost;
        factors.push(`Video content (+${Math.round(multipliers.videoBoost * 100)}% for you)`);
      } else {
        adjustment += multipliers.imageBoost;
        factors.push(`Image content (+${Math.round(multipliers.imageBoost * 100)}% for you)`);
      }
    }

    // Hashtags
    const hashtagCount = (content.text?.match(/#\w+/g) || []).length;
    if (hashtagCount >= 2 && hashtagCount <= 5) {
      adjustment += multipliers.hashtagBoost;
      factors.push(`Optimal hashtag count (${hashtagCount})`);
    } else if (hashtagCount > 10) {
      adjustment -= 0.10;
      factors.push('Too many hashtags may reduce reach');
    }

    // Cap adjustment to reasonable range
    adjustment = Math.max(0.5, Math.min(2.0, adjustment));

    // Apply adjustment AND calibration to predictions
    // Calibration corrects for systematic over/under prediction based on past accuracy
    const applyAdjustmentAndCalibration = (value: number, calibrationFactor: number) =>
      Math.round(value * adjustment * calibrationFactor);

    // Add calibration factor to factors list if significant
    if (calibration.sampleSize >= 3) {
      const avgCalibration = (calibration.likes + calibration.replies + calibration.reposts) / 3;
      if (avgCalibration > 1.1) {
        factors.push(`Calibrated +${Math.round((avgCalibration - 1) * 100)}% based on ${calibration.sampleSize} past predictions`);
      } else if (avgCalibration < 0.9) {
        factors.push(`Calibrated ${Math.round((avgCalibration - 1) * 100)}% based on ${calibration.sampleSize} past predictions`);
      }
    }

    // Calculate engagement score using smart expected values (with calibration)
    const engagements = posts.map(p => calculateEngagement(p.metrics || {}, weights));
    const cleanedEngagements = removeOutliers(engagements);
    const p95 = percentile(cleanedEngagements, 95);
    const calibratedLikes = expectedLikes * calibration.likes;
    const calibratedReplies = expectedReplies * calibration.replies;
    const calibratedReposts = expectedReposts * calibration.reposts;
    const predictedTotal = (calibratedLikes + calibratedReplies * 2 + calibratedReposts * 3) * adjustment;
    const engagementScore = p95 > 0 ? Math.min(100, Math.round((predictedTotal / p95) * 100)) : 50;

    // Determine viral potential
    let viralPotential: 'low' | 'medium' | 'high';
    if (engagementScore >= 75 && adjustment >= 1.3) {
      viralPotential = 'high';
    } else if (engagementScore >= 50 || adjustment >= 1.15) {
      viralPotential = 'medium';
    } else {
      viralPotential = 'low';
    }

    // Calculate confidence based on sample size, variance, AND calibration data
    const sampleFactor = Math.min(0.9, posts.length / 100);
    const cv = median(cleanedEngagements) > 0 ? standardDeviation(cleanedEngagements) / median(cleanedEngagements) : 1;
    const varianceFactor = Math.max(0.1, 1 - Math.min(1, cv));
    // Boost confidence slightly if we have calibration data
    const calibrationBoost = calibration.sampleSize >= 5 ? 0.05 : (calibration.sampleSize >= 3 ? 0.02 : 0);
    const confidence = Math.min(0.95, sampleFactor * 0.7 + varianceFactor * 0.3 + calibrationBoost);

    return {
      predictedLikes: {
        min: applyAdjustmentAndCalibration(likesStats.q1, calibration.likes),
        expected: applyAdjustmentAndCalibration(expectedLikes, calibration.likes),
        max: applyAdjustmentAndCalibration(Math.max(likesStats.q3, expectedLikes), calibration.likes),
      },
      predictedReplies: {
        min: applyAdjustmentAndCalibration(repliesStats.q1, calibration.replies),
        expected: applyAdjustmentAndCalibration(expectedReplies, calibration.replies),
        max: applyAdjustmentAndCalibration(Math.max(repliesStats.q3, expectedReplies), calibration.replies),
      },
      predictedReposts: {
        min: applyAdjustmentAndCalibration(repostsStats.q1, calibration.reposts),
        expected: applyAdjustmentAndCalibration(expectedReposts, calibration.reposts),
        max: applyAdjustmentAndCalibration(Math.max(repostsStats.q3, expectedReposts), calibration.reposts),
      },
      predictedViews: {
        min: Math.round(viewsStats.q1 * adjustment),
        expected: Math.round(viewsStats.median * adjustment),
        max: Math.round(viewsStats.q3 * adjustment),
      },
      engagementScore,
      viralPotential,
      confidence: Math.round(confidence * 100) / 100,
      factors,
    };
  }

  /**
   * Generate weekly engagement forecast using Holt's exponential smoothing
   */
  async getWeeklyForecast(
    accountId: string,
    options: { weeksAhead?: number; weeksBack?: number; channelType?: ChannelType } = {}
  ): Promise<{
    forecasts: WeeklyForecast[];
    trend: 'growing' | 'stable' | 'declining';
    growthRate: number;
    confidence: number;
  }> {
    const { weeksAhead = 4, weeksBack = 12, channelType = 'threads' } = options;

    // Check cache first
    const cacheKey = makePredictionKey(accountId, 'forecast', { weeksAhead, weeksBack, channelType });
    const cached = getCachedPrediction<any>(cacheKey);
    if (cached) {
      logger.info(`[PredictiveAnalytics] Cache hit for forecast: ${accountId}`);
      return cached;
    }

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - weeksBack * 7);

    // Use channel-agnostic post retrieval
    const rawPosts = await this.dao.getPostsForChannel(accountId, channelType, 500);
    const posts = transformPostsForAnalysis(
      rawPosts.filter(p => new Date(p.publishedAt) >= cutoffDate),
      channelType
    );

    if (posts.length < MIN_POSTS_FOR_PREDICTION) {
      return {
        forecasts: [],
        trend: 'stable',
        growthRate: 0,
        confidence: 0,
      };
    }

    const weights = learnEngagementWeights(posts);

    // Group posts by week
    const weeklyData: Map<string, { posts: number; engagement: number }> = new Map();

    for (const post of posts) {
      const publishedAt = new Date(post.publishedAt);
      const weekStart = new Date(publishedAt);
      weekStart.setDate(weekStart.getDate() - weekStart.getDay());
      const weekKey = weekStart.toISOString().split('T')[0];

      if (!weeklyData.has(weekKey)) {
        weeklyData.set(weekKey, { posts: 0, engagement: 0 });
      }

      const data = weeklyData.get(weekKey)!;
      data.posts++;
      data.engagement += calculateEngagement(post.metrics || {}, weights);
    }

    const weeklyStats = Array.from(weeklyData.entries())
      .map(([week, data]) => ({ week, ...data }))
      .sort((a, b) => a.week.localeCompare(b.week));

    if (weeklyStats.length < MIN_WEEKS_FOR_FORECAST) {
      return {
        forecasts: [],
        trend: 'stable',
        growthRate: 0,
        confidence: 0.1,
      };
    }

    // Use Holt's exponential smoothing instead of linear regression
    const engagementValues = weeklyStats.map(w => w.engagement);
    const postValues = weeklyStats.map(w => w.posts);

    const engagementForecast = holtExponentialSmoothing(engagementValues, 0.3, 0.1, weeksAhead);
    const postForecast = holtExponentialSmoothing(postValues, 0.3, 0.1, weeksAhead);

    // Generate forecasts with confidence intervals
    const forecasts: WeeklyForecast[] = [];
    const lastWeek = new Date(weeklyStats[weeklyStats.length - 1].week);
    const stdDev = standardDeviation(engagementValues);

    for (let i = 0; i < weeksAhead; i++) {
      const forecastWeek = new Date(lastWeek);
      forecastWeek.setDate(forecastWeek.getDate() + (i + 1) * 7);
      const weekKey = forecastWeek.toISOString().split('T')[0];

      const predicted = engagementForecast.forecasts[i];

      // Confidence decreases with horizon, uncertainty increases
      const horizonFactor = 1 - (i * 0.15);
      const uncertainty = stdDev * (1 + i * 0.3); // Uncertainty grows with horizon

      // Determine trend
      let trend: 'up' | 'stable' | 'down';
      if (engagementForecast.trend > 0.05 * engagementForecast.level) {
        trend = 'up';
      } else if (engagementForecast.trend < -0.05 * engagementForecast.level) {
        trend = 'down';
      } else {
        trend = 'stable';
      }

      forecasts.push({
        week: weekKey,
        predictedPosts: Math.max(0, Math.round(postForecast.forecasts[i])),
        predictedEngagement: Math.max(0, Math.round(predicted)),
        predictedFollowerGrowth: 0,
        trend,
        confidence: Math.max(0.2, Math.round(horizonFactor * 80) / 100),
        confidenceInterval: [
          Math.max(0, Math.round(predicted - 1.96 * uncertainty)),
          Math.round(predicted + 1.96 * uncertainty),
        ],
      });
    }

    // Calculate overall trend
    let overallTrend: 'growing' | 'stable' | 'declining';
    const trendRatio = engagementForecast.level > 0 ? engagementForecast.trend / engagementForecast.level : 0;
    if (trendRatio > 0.02) {
      overallTrend = 'growing';
    } else if (trendRatio < -0.02) {
      overallTrend = 'declining';
    } else {
      overallTrend = 'stable';
    }

    // Calculate growth rate
    const firstWeek = weeklyStats[0]?.engagement || 1;
    const lastWeekEng = weeklyStats[weeklyStats.length - 1]?.engagement || 1;
    const growthRate = firstWeek > 0 ? ((lastWeekEng - firstWeek) / firstWeek) * 100 : 0;

    // Overall confidence based on data quality
    const dataConfidence = Math.min(0.9, weeklyStats.length / 12);

    const result = {
      forecasts,
      trend: overallTrend,
      growthRate: Math.round(growthRate * 10) / 10,
      confidence: Math.round(dataConfidence * 100) / 100,
    };

    // Cache the result
    cachePrediction(cacheKey, result);

    return result;
  }

  /**
   * Score content before posting with learned preferences
   */
  async scoreContent(
    accountId: string,
    content: {
      text: string;
      scheduledHour?: number;
      scheduledDay?: number;
      hasMedia?: boolean;
      mediaType?: 'image' | 'video' | 'carousel';
      hashtags?: string[];
      channelType?: ChannelType;
    }
  ): Promise<ContentScore> {
    const channelType = content.channelType || 'threads';

    // Use channel-agnostic post retrieval
    const rawPosts = await this.dao.getPostsForChannel(accountId, channelType, 100);
    const posts = transformPostsForAnalysis(rawPosts, channelType);
    const suggestions: string[] = [];
    const text = content.text || '';

    // Learn optimal ranges from user data
    const multipliers = posts.length >= MIN_POSTS_FOR_PREDICTION
      ? learnContentMultipliers(posts)
      : INDUSTRY_PRIORS.defaultMultipliers;

    // Length scoring (learned optimal range)
    let lengthScore: number;
    let lengthFeedback: string;
    const [optMin, optMax] = multipliers.optimalLengthRange;

    if (text.length >= optMin && text.length <= optMax) {
      lengthScore = 90;
      lengthFeedback = `Optimal length for your audience (${optMin}-${optMax} chars)`;
    } else if (text.length >= 50 && text.length < optMin) {
      lengthScore = 70;
      lengthFeedback = 'Could add more context';
      suggestions.push(`Consider expanding to ${optMin}-${optMax} characters based on your history`);
    } else if (text.length > optMax && text.length <= 500) {
      lengthScore = 75;
      lengthFeedback = 'Slightly longer than your optimal range';
    } else if (text.length < 50) {
      lengthScore = 50;
      lengthFeedback = 'Very short - may get less engagement';
      suggestions.push('Add more detail to your post');
    } else {
      lengthScore = 60;
      lengthFeedback = 'Long posts may lose reader attention';
      suggestions.push('Consider splitting into a thread');
    }

    // Timing scoring
    let timingScore = 50;
    let timingFeedback = 'No scheduled time provided';

    if (content.scheduledHour !== undefined) {
      if (INDUSTRY_PRIORS.bestHours.includes(content.scheduledHour)) {
        timingScore = 90;
        timingFeedback = 'Great timing! Peak engagement hours';
      } else if ([0, 1, 2, 3, 4, 5].includes(content.scheduledHour)) {
        timingScore = 30;
        timingFeedback = 'Low activity hours';
        suggestions.push('Consider scheduling for 9-11 AM or 5-8 PM');
      } else {
        timingScore = 60;
        timingFeedback = 'Moderate engagement expected';
      }

      if (content.scheduledDay !== undefined) {
        if (INDUSTRY_PRIORS.bestDays.includes(content.scheduledDay)) {
          timingScore = Math.min(100, timingScore + 10);
        } else if ([0, 6].includes(content.scheduledDay)) {
          timingScore = Math.max(0, timingScore - 10);
        }
      }
    }

    // Hashtag scoring
    const hashtagCount = content.hashtags?.length || (text.match(/#\w+/g) || []).length;
    let hashtagScore: number;
    let hashtagFeedback: string;

    if (hashtagCount >= 2 && hashtagCount <= 5) {
      hashtagScore = 90;
      hashtagFeedback = 'Optimal hashtag usage';
    } else if (hashtagCount === 1) {
      hashtagScore = 70;
      hashtagFeedback = 'Could add 1-2 more hashtags';
      suggestions.push('Add 1-2 relevant hashtags for better discoverability');
    } else if (hashtagCount === 0) {
      hashtagScore = 50;
      hashtagFeedback = 'No hashtags - reduced discoverability';
      suggestions.push('Add 2-5 relevant hashtags');
    } else if (hashtagCount > 10) {
      hashtagScore = 40;
      hashtagFeedback = 'Too many hashtags looks spammy';
      suggestions.push('Reduce to 3-5 most relevant hashtags');
    } else {
      hashtagScore = 60;
      hashtagFeedback = 'Consider reducing hashtag count';
    }

    // Media scoring (based on learned multipliers)
    let mediaScore: number;
    let mediaFeedback: string;

    if (content.hasMedia) {
      if (content.mediaType === 'video') {
        mediaScore = 95;
        mediaFeedback = `Video performs ${Math.round(multipliers.videoBoost * 100)}% better for you`;
      } else if (content.mediaType === 'carousel') {
        mediaScore = 90;
        mediaFeedback = 'Carousels encourage swipe interaction';
      } else {
        mediaScore = 85;
        mediaFeedback = `Images perform ${Math.round(multipliers.imageBoost * 100)}% better for you`;
      }
    } else {
      mediaScore = 50;
      mediaFeedback = 'Text-only post';
      suggestions.push(`Adding media could boost engagement by ${Math.round(multipliers.imageBoost * 100)}%+`);
    }

    // Historical performance
    let historyScore = 50;
    let historyFeedback = 'Building your history...';

    if (posts.length >= MIN_POSTS_FOR_PREDICTION) {
      const engagementRates = posts
        .map(p => calculateEngagementRate(p.metrics || {}))
        .filter(r => r > 0);

      if (engagementRates.length > 0) {
        const avgRate = median(engagementRates);

        if (avgRate >= 5) {
          historyScore = 90;
          historyFeedback = `Strong engagement (${avgRate.toFixed(1)}% median)`;
        } else if (avgRate >= 2) {
          historyScore = 70;
          historyFeedback = `Good engagement (${avgRate.toFixed(1)}% median)`;
        } else {
          historyScore = 50;
          historyFeedback = `Room to improve (${avgRate.toFixed(1)}% median)`;
          suggestions.push('Review your top-performing posts for patterns');
        }
      }
    }

    // Calculate weighted overall score
    const weightedScore = Math.round(
      lengthScore * 0.20 +
      timingScore * 0.25 +
      hashtagScore * 0.15 +
      mediaScore * 0.25 +
      historyScore * 0.15
    );

    return {
      overallScore: weightedScore,
      factors: {
        length: { score: lengthScore, feedback: lengthFeedback },
        timing: { score: timingScore, feedback: timingFeedback },
        hashtags: { score: hashtagScore, feedback: hashtagFeedback },
        media: { score: mediaScore, feedback: mediaFeedback },
        historicalPerformance: { score: historyScore, feedback: historyFeedback },
      },
      suggestions,
    };
  }

  /**
   * Get performance benchmark
   */
  async getPerformanceBenchmark(
    accountId: string,
    options: { channelType?: ChannelType } = {}
  ): Promise<{
    yourAvgEngagement: number;
    yourAvgViews: number;
    yourPostingFrequency: number;
    trend: 'improving' | 'stable' | 'declining';
    topPerformingContent: { type: string; avgEngagement: number }[];
    recommendations: string[];
  }> {
    const { channelType = 'threads' } = options;

    // Check cache first
    const cacheKey = makePredictionKey(accountId, 'benchmark', { channelType });
    const cached = getCachedPrediction<any>(cacheKey);
    if (cached) {
      logger.info(`[PredictiveAnalytics] Cache hit for benchmark: ${accountId}`);
      return cached;
    }

    // Use channel-agnostic post retrieval
    const rawPosts = await this.dao.getPostsForChannel(accountId, channelType, 100);
    const posts = transformPostsForAnalysis(rawPosts, channelType);

    if (posts.length < MIN_POSTS_FOR_PREDICTION) {
      return {
        yourAvgEngagement: 0,
        yourAvgViews: 0,
        yourPostingFrequency: 0,
        trend: 'stable',
        topPerformingContent: [],
        recommendations: ['Post more content to unlock benchmarking insights'],
      };
    }

    // Calculate with robust statistics
    const engagementRates = posts
      .map(p => calculateEngagementRate(p.metrics || {}))
      .filter(r => r > 0);

    const views = posts.map(p => p.metrics?.views || 0).filter(v => v > 0);

    const avgEngagement = engagementRates.length > 0 ? median(engagementRates) : 0;
    const avgViews = views.length > 0 ? median(views) : 0;

    // Calculate posting frequency
    const timestamps = posts.map(p => new Date(p.publishedAt).getTime());
    const firstPost = Math.min(...timestamps);
    const lastPost = Math.max(...timestamps);
    const weeksDiff = Math.max(1, (lastPost - firstPost) / (7 * 24 * 60 * 60 * 1000));
    const postsPerWeek = posts.length / weeksDiff;

    // Determine trend using recency-weighted comparison
    const recentPosts = posts.slice(0, Math.floor(posts.length / 2));
    const olderPosts = posts.slice(Math.floor(posts.length / 2));

    const recentEngagement = recentPosts.length > 0
      ? median(recentPosts.map(p => calculateEngagementRate(p.metrics || {})).filter(r => r > 0))
      : 0;
    const olderEngagement = olderPosts.length > 0
      ? median(olderPosts.map(p => calculateEngagementRate(p.metrics || {})).filter(r => r > 0))
      : 0;

    let trend: 'improving' | 'stable' | 'declining';
    if (olderEngagement > 0 && recentEngagement > olderEngagement * 1.1) {
      trend = 'improving';
    } else if (olderEngagement > 0 && recentEngagement < olderEngagement * 0.9) {
      trend = 'declining';
    } else {
      trend = 'stable';
    }

    // Analyze content types
    const weights = learnEngagementWeights(posts);
    const byType: Map<string, number[]> = new Map();

    for (const post of posts) {
      // Use mediaType from transformed post (HistoricalPost format)
      const type = post.mediaType || 'text';
      if (!byType.has(type)) byType.set(type, []);
      byType.get(type)!.push(calculateEngagement(post.metrics || {}, weights));
    }

    const topPerformingContent = Array.from(byType.entries())
      .filter(([_, engagements]) => engagements.length >= 3)
      .map(([type, engagements]) => ({
        type,
        avgEngagement: Math.round(median(engagements) * 10) / 10,
      }))
      .sort((a, b) => b.avgEngagement - a.avgEngagement);

    // Generate recommendations
    const recommendations: string[] = [];

    if (avgEngagement < 2) {
      recommendations.push('Aim for 2%+ engagement rate with more interactive content');
    }
    if (postsPerWeek < 3) {
      recommendations.push('Increase to 5-7 posts/week for better visibility');
    }
    if (postsPerWeek > 21) {
      recommendations.push('Consider reducing frequency - quality over quantity');
    }
    if (trend === 'declining') {
      recommendations.push('Review recent strategy - engagement is trending down');
    }
    if (topPerformingContent.length > 0 && topPerformingContent[0].type !== 'text') {
      recommendations.push(`Your ${topPerformingContent[0].type} posts perform best - create more!`);
    }

    const result = {
      yourAvgEngagement: Math.round(avgEngagement * 100) / 100,
      yourAvgViews: Math.round(avgViews),
      yourPostingFrequency: Math.round(postsPerWeek * 10) / 10,
      trend,
      topPerformingContent,
      recommendations,
    };

    // Cache the result
    cachePrediction(cacheKey, result);

    return result;
  }

  // Default predictions with Bayesian priors
  private getDefaultTimePredictions(): TimeSlotPrediction[] {
    return INDUSTRY_PRIORS.bestHours.slice(0, 5).map((hour, index) => ({
      hour,
      dayOfWeek: INDUSTRY_PRIORS.bestDays[index % INDUSTRY_PRIORS.bestDays.length],
      predictedEngagement: 0,
      confidence: 0.15,
      confidenceInterval: [0, 0] as [number, number],
      basedOnPosts: 0,
      formattedTime: formatHour(hour),
      dayName: DAY_NAMES[INDUSTRY_PRIORS.bestDays[index % INDUSTRY_PRIORS.bestDays.length]],
    }));
  }

  private getDefaultEngagementPrediction(): EngagementPrediction {
    // Return reasonable industry averages instead of zeros
    // These are typical ranges for new/small accounts
    return {
      predictedLikes: { min: 3, expected: 10, max: 25 },
      predictedReplies: { min: 0, expected: 2, max: 8 },
      predictedReposts: { min: 0, expected: 1, max: 5 },
      predictedViews: { min: 50, expected: 150, max: 400 },
      engagementScore: 50,
      viralPotential: 'low',
      confidence: 0.15,
      factors: ['Using industry averages - sync more posts to get personalized predictions'],
    };
  }
}
