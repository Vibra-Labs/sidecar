import { format, isToday, isYesterday, startOfDay, differenceInCalendarDays } from 'date-fns';

import { Post, PostMetrics, ScheduledPost } from '../../types';

export type ScheduledGroupTitle = 'Today' | 'Tomorrow' | 'This week' | 'Later';

export type ListRow<T> =
  | { type: 'header'; key: string; title: string }
  | { type: 'item'; key: string; item: T };

const GROUP_ORDER: ScheduledGroupTitle[] = ['Today', 'Tomorrow', 'This week', 'Later'];

/** Past-due posts count as Today so they are never hidden. */
export function getScheduledGroup(date: Date, now: Date = new Date()): ScheduledGroupTitle {
  const days = differenceInCalendarDays(date, now);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days < 7) return 'This week';
  return 'Later';
}

export function sortScheduled(posts: ScheduledPost[]): ScheduledPost[] {
  return [...posts].sort(
    (a, b) => new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime()
  );
}

/** Sorted by time, with a header row before each group. */
export function groupScheduled(
  posts: ScheduledPost[],
  now: Date = new Date()
): ListRow<ScheduledPost>[] {
  const buckets = new Map<ScheduledGroupTitle, ScheduledPost[]>();
  sortScheduled(posts).forEach((post) => {
    const title = getScheduledGroup(new Date(post.scheduledFor), now);
    buckets.set(title, [...(buckets.get(title) ?? []), post]);
  });

  const rows: ListRow<ScheduledPost>[] = [];
  GROUP_ORDER.forEach((title) => {
    const group = buckets.get(title);
    if (!group) return;
    rows.push({ type: 'header', key: `h-${title}`, title });
    group.forEach((item) => rows.push({ type: 'item', key: item.id, item }));
  });
  return rows;
}

function formatDayHeader(date: Date): string {
  if (isToday(date)) return 'Today';
  if (isYesterday(date)) return 'Yesterday';
  return format(date, 'EEEE, MMM d');
}

/** Posts are expected newest first; a header row is added whenever the day changes. */
export function groupPublishedByDay(posts: Post[]): ListRow<Post>[] {
  const rows: ListRow<Post>[] = [];
  let lastDay = '';
  posts.forEach((item) => {
    if (item.publishedAt) {
      const day = startOfDay(new Date(item.publishedAt));
      const dayKey = format(day, 'yyyy-MM-dd');
      if (dayKey !== lastDay) {
        lastDay = dayKey;
        rows.push({ type: 'header', key: `h-${dayKey}`, title: formatDayHeader(day) });
      }
    }
    rows.push({ type: 'item', key: item.id, item });
  });
  return rows;
}

/** Average of a metric across posts that have metrics; undefined when there is nothing to compare. */
export function computeAverageMetric(
  posts: Post[],
  pick: (metrics: PostMetrics) => number
): number | undefined {
  const metrics = posts.flatMap((p) => (p.metrics ? [p.metrics] : []));
  if (metrics.length === 0) return undefined;
  return metrics.reduce((sum, m) => sum + pick(m), 0) / metrics.length;
}

export function computeAverageViews(posts: Post[]): number | undefined {
  return computeAverageMetric(posts, (m) => m.views);
}

/** (likes + replies + reposts) / views as a percent; 0 when there are no views. */
export function computeEngagementRate(metrics: PostMetrics): number {
  if (metrics.views <= 0) return 0;
  return ((metrics.likes + metrics.replies + metrics.reposts) / metrics.views) * 100;
}

/** Percent change of value vs a baseline; null when the baseline is missing or zero. */
export function percentVsAverage(value: number, average: number | undefined): number | null {
  if (!average || average <= 0) return null;
  return ((value - average) / average) * 100;
}
