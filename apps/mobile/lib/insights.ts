import type {
  BestTimeSlot,
  BestTimesResult,
  DashboardStats,
  Post,
  PredictionsSummary,
  ScheduledPost,
} from '../types';

export type InsightAction =
  | { type: 'compose'; scheduledFor?: string; prompt?: string }
  | { type: 'posts'; segment: 'published' | 'scheduled' };

export interface Insight {
  id: 'best-time' | 'er-up' | 'er-down' | 'growth' | 'recommendation' | 'best-time-plain';
  text: string;
  ctaLabel: string;
  action: InsightAction;
}

export interface InsightInput {
  stats: DashboardStats | null;
  predictions: PredictionsSummary | null;
  bestTimes: BestTimesResult | null;
}

const MIN_MULTIPLIER = 1.3;
const MIN_ER_CHANGE_PTS = 0.3;
const MIN_GROWTH_RATE = 1;

/** Best upcoming slot, preferring the dedicated best-times result. Null when data is insufficient. */
export function pickBestSlot(
  bestTimes: BestTimesResult | null,
  predictions: PredictionsSummary | null
): BestTimeSlot | null {
  if (bestTimes && bestTimes.dataQuality !== 'insufficient' && bestTimes.nextBestSlot) {
    return bestTimes.nextBestSlot;
  }
  if (predictions && predictions.dataQuality !== 'insufficient' && predictions.nextBestTime) {
    return predictions.nextBestTime;
  }
  return null;
}

export function slotToIso(slot: BestTimeSlot): string {
  return new Date(slot.nextOccurrence).toISOString();
}

function formatPts(value: number): string {
  return String(Number(Math.abs(value).toFixed(1)));
}

/** Picks the single most useful insight, or null when there is nothing worth saying. */
export function pickInsight({ stats, predictions, bestTimes }: InsightInput): Insight | null {
  const slot = pickBestSlot(bestTimes, predictions);

  // 1. A best time that clearly beats the account's average
  if (slot && predictions && predictions.avgEngagement > 0 && slot.score > 0) {
    const multiplier = slot.score / predictions.avgEngagement;
    if (multiplier >= MIN_MULTIPLIER) {
      return {
        id: 'best-time',
        text: `Posts at ${slot.label} get ${multiplier.toFixed(1)}× more engagement. Schedule one?`,
        ctaLabel: `Write for ${slot.label}`,
        action: { type: 'compose', scheduledFor: slotToIso(slot) },
      };
    }
  }

  // 2. Engagement rate moving meaningfully
  if (stats?.hasEngagementData) {
    if (stats.erChange >= MIN_ER_CHANGE_PTS) {
      return {
        id: 'er-up',
        text: `Engagement rate is up ${formatPts(stats.erChange)} pts over the last ${stats.periodDays} days.`,
        ctaLabel: 'See what worked',
        action: { type: 'posts', segment: 'published' },
      };
    }
    if (stats.erChange <= -MIN_ER_CHANGE_PTS) {
      return {
        id: 'er-down',
        text: `Engagement rate is down ${formatPts(stats.erChange)} pts over the last ${stats.periodDays} days.`,
        ctaLabel: 'Review recent posts',
        action: { type: 'posts', segment: 'published' },
      };
    }
  }

  // 3. Backend's own recommendation
  if (predictions?.topRecommendation) {
    return {
      id: 'recommendation',
      text: predictions.topRecommendation,
      ctaLabel: 'Write a post',
      action: { type: 'compose', scheduledFor: slot ? slotToIso(slot) : undefined },
    };
  }

  // 4. Weekly growth momentum
  if (predictions && predictions.weeklyTrend === 'growing' && predictions.weeklyGrowthRate >= MIN_GROWTH_RATE) {
    return {
      id: 'growth',
      text: `You're on a growth streak, up ${formatPts(predictions.weeklyGrowthRate)}% this week. Keep the momentum going.`,
      ctaLabel: 'Write a post',
      action: { type: 'compose', scheduledFor: slot ? slotToIso(slot) : undefined },
    };
  }

  // 5. Plain best time
  if (slot) {
    return {
      id: 'best-time-plain',
      text: `Your best time to post next is ${slot.label}.`,
      ctaLabel: `Write for ${slot.label}`,
      action: { type: 'compose', scheduledFor: slotToIso(slot) },
    };
  }

  return null;
}

/** Post with the most views (engagement as tie-break). Null for an empty list. */
export function pickTopPost(posts: Post[]): Post | null {
  const withMetrics = posts.filter((p) => p.metrics);
  if (withMetrics.length === 0) return null;
  const score = (p: Post): number => (p.metrics?.views ?? 0) * 1e6 + engagementOf(p);
  return withMetrics.reduce((best, p) => (score(p) > score(best) ? p : best));
}

function engagementOf(post: Post): number {
  const m = post.metrics;
  return m ? m.likes + m.replies + m.reposts : 0;
}

/** Earliest pending or publishing scheduled post, including overdue ones. */
export function pickNextScheduled(posts: ScheduledPost[]): ScheduledPost | null {
  const pending = posts
    .filter((p) => p.status === 'pending' || p.status === 'publishing')
    .sort((a, b) => new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime());
  return pending[0] ?? null;
}

export function countFailed(posts: ScheduledPost[]): number {
  return posts.filter((p) => p.status === 'failed').length;
}

/** True when nothing is pending within the next 7 days. */
export function isQueueEmptyThisWeek(posts: ScheduledPost[], now: Date = new Date()): boolean {
  const limit = now.getTime() + 7 * 24 * 60 * 60 * 1000;
  return !posts.some((p) => {
    if (p.status !== 'pending' && p.status !== 'publishing') return false;
    const t = new Date(p.scheduledFor).getTime();
    return t <= limit;
  });
}
