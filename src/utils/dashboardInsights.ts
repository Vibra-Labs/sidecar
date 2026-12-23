// Pure helpers for the dashboard: insights, period stats and formatting.
import type { DateInput, MetricPost } from './analyticsInsights';
import { getAppLocale } from './locale';

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_POSTS_FOR_INSIGHT = 10;
const MIN_INSIGHT_RATIO = 1.3;
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const STAT_METRICS = ['views', 'replies', 'reposts', 'likes'] as const;

export type StatMetric = typeof STAT_METRICS[number];

export interface BestWeekday {
  weekday: number;
  weekdayName: string;
  ratio: number;
  /** Monday to Sunday, scaled so the best day is 1 */
  bars: number[];
  postCount: number;
  since: Date;
  metric: string;
}

export interface PeriodStat {
  current: number;
  previous: number;
  deltaPct: number | null;
  series: number[];
}

export type PeriodStats = Record<StatMetric, PeriodStat>;

type PublishedPost = MetricPost & { publishedAt: DateInput };

const isPublished = (post: MetricPost): post is PublishedPost => Boolean(post.publishedAt);

const startOfDay = (date: DateInput): Date => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
};

const getMetric = (post: MetricPost, metric: string): number => Number(post.metrics?.[metric] || 0);

// The weekday whose posts get the most of `metric` per post, if it clearly beats the rest.
export function getBestWeekday(posts: MetricPost[], metric: string = 'replies'): BestWeekday | null {
  const published = posts.filter(isPublished);
  if (published.length < MIN_POSTS_FOR_INSIGHT) return null;

  const totals: number[] = Array(7).fill(0);
  const counts: number[] = Array(7).fill(0);
  published.forEach((p) => {
    const day = new Date(p.publishedAt).getDay();
    totals[day] += getMetric(p, metric);
    counts[day] += 1;
  });

  const averages = totals.map((total, day) => (counts[day] ? total / counts[day] : 0));
  const best = averages.indexOf(Math.max(...averages));
  const otherPosts = published.length - counts[best];
  if (otherPosts === 0) return null;

  const otherAverage = (totals.reduce((a, b) => a + b, 0) - totals[best]) / otherPosts;
  if (otherAverage <= 0) return null;

  const ratio = averages[best] / otherAverage;
  if (ratio < MIN_INSIGHT_RATIO) return null;

  // Bars run Monday to Sunday, scaled so the best day is 1
  const max = averages[best];
  const bars = [1, 2, 3, 4, 5, 6, 0].map((day) => averages[day] / max);
  const since = new Date(Math.min(...published.map((p) => new Date(p.publishedAt).getTime())));

  return {
    weekday: best,
    weekdayName: WEEKDAY_NAMES[best],
    ratio,
    bars,
    postCount: published.length,
    since,
    metric,
  };
}

// Totals for the last `days` days vs the `days` before that, plus a daily series for sparklines.
export function getPeriodStats(posts: MetricPost[], days: number, now: DateInput = new Date()): PeriodStats {
  const end = startOfDay(now).getTime() + DAY_MS;
  const start = end - days * DAY_MS;
  const previousStart = start - days * DAY_MS;

  const stats = {} as PeriodStats;
  STAT_METRICS.forEach((metric) => {
    stats[metric] = { current: 0, previous: 0, deltaPct: null, series: Array(days).fill(0) };
  });

  posts.forEach((p) => {
    if (!isPublished(p)) return;
    const time = new Date(p.publishedAt).getTime();
    if (time >= start && time < end) {
      const dayIndex = Math.floor((time - start) / DAY_MS);
      STAT_METRICS.forEach((metric) => {
        const value = getMetric(p, metric);
        stats[metric].current += value;
        stats[metric].series[dayIndex] += value;
      });
    } else if (time >= previousStart && time < start) {
      STAT_METRICS.forEach((metric) => {
        stats[metric].previous += getMetric(p, metric);
      });
    }
  });

  STAT_METRICS.forEach((metric) => {
    const { current, previous } = stats[metric];
    stats[metric].deltaPct = previous > 0 ? ((current - previous) / previous) * 100 : null;
  });

  return stats;
}

// "Today", "Tomorrow", or a short date like "Sun, Oct 25"
export function getDayLabel(date: DateInput, now: DateInput = new Date()): string {
  const diffDays = Math.round((startOfDay(date).getTime() - startOfDay(now).getTime()) / DAY_MS);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  return new Date(date).toLocaleDateString(getAppLocale(), { weekday: 'short', month: 'short', day: 'numeric' });
}

export function formatCompact(value: unknown): string {
  const n = Number(value || 0);
  if (Math.abs(n) >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  if (Math.abs(n) >= 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return n.toLocaleString('en-US');
}

export function formatDelta(pct: number): string {
  const abs = Math.abs(pct);
  return abs < 1 ? `${abs.toFixed(1)}%` : `${Math.round(abs)}%`;
}

export function getGreeting(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

// SVG path for a sparkline in a 100x32 box
export function toSparklinePath(series: number[]): string {
  if (!series.length) return '';
  const max = Math.max(...series, 1);
  const step = series.length > 1 ? 100 / (series.length - 1) : 0;
  return series
    .map((value, i) => `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)} ${(28 - (value / max) * 24).toFixed(1)}`)
    .join(' ');
}
