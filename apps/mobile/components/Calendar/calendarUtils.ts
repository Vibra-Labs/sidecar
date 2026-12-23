import { eachDayOfInterval, endOfMonth, endOfWeek, format, setHours, startOfMonth, startOfWeek } from 'date-fns';

import { BestTimeSlot, Post, ScheduledPost } from '../../types';
import { getDefaultPickerDate, isFutureEnough } from '../compose/composeLogic';

export interface CalendarEntry {
  id: string;
  kind: 'scheduled' | 'published';
  platform: string;
  text: string;
  date: Date;
  failed: boolean;
}

export interface DaySummary {
  entries: CalendarEntry[];
  /** Entries per platform key, in first-seen order. */
  platforms: { platform: string; count: number; hasScheduled: boolean }[];
}

const DEFAULT_POST_HOUR = 9;

export function dayKey(date: Date): string {
  return format(date, 'yyyy-MM-dd');
}

export function toEntries(scheduled: ScheduledPost[], published: Post[]): CalendarEntry[] {
  const fromScheduled: CalendarEntry[] = scheduled
    .filter((p) => p.status !== 'published')
    .map((p) => ({
      id: p.id,
      kind: 'scheduled',
      platform: p.platform,
      text: p.content,
      date: new Date(p.scheduledFor),
      failed: p.status === 'failed',
    }));
  const fromPublished: CalendarEntry[] = published
    .filter((p) => p.publishedAt)
    .map((p) => ({
      id: p.id,
      kind: 'published',
      platform: p.platform ?? 'threads',
      text: p.text,
      date: new Date(p.publishedAt as string),
      failed: false,
    }));
  return [...fromScheduled, ...fromPublished];
}

/** Groups entries by local day, sorted by time, with per-platform counts for the dots. */
export function buildDayMap(entries: CalendarEntry[]): Record<string, DaySummary> {
  const map: Record<string, DaySummary> = {};
  [...entries]
    .sort((a, b) => a.date.getTime() - b.date.getTime())
    .forEach((entry) => {
      const key = dayKey(entry.date);
      const day = (map[key] ??= { entries: [], platforms: [] });
      day.entries.push(entry);
      const existing = day.platforms.find((p) => p.platform === entry.platform);
      if (existing) {
        existing.count += 1;
        existing.hasScheduled = existing.hasScheduled || entry.kind === 'scheduled';
      } else {
        day.platforms.push({ platform: entry.platform, count: 1, hasScheduled: entry.kind === 'scheduled' });
      }
    });
  return map;
}

/** All days shown in the month grid, padded to whole weeks (Sunday first). */
export function getMonthGridDays(month: Date): Date[] {
  return eachDayOfInterval({
    start: startOfWeek(startOfMonth(month)),
    end: endOfWeek(endOfMonth(month)),
  });
}

export function getWeekDays(date: Date): Date[] {
  return eachDayOfInterval({ start: startOfWeek(date), end: endOfWeek(date) });
}

/**
 * Highest-scoring best-time slot for a weekday. Uses the slot's local next occurrence
 * because the backend reports dayOfWeek/hour in UTC.
 */
export function getBestSlotForWeekday(slots: BestTimeSlot[], weekday: number): BestTimeSlot | null {
  const matching = slots.filter((s) => new Date(s.nextOccurrence).getDay() === weekday);
  if (matching.length === 0) return null;
  return matching.reduce((best, s) => (s.score > best.score ? s : best));
}

/**
 * Best-time hour on the given day. When that time has already passed (or is too close),
 * falls back to the composer's default picker time so the composer never silently becomes "Post now".
 */
export function getSuggestedPostTime(day: Date, slots: BestTimeSlot[], now: Date = new Date()): Date {
  const slot = getBestSlotForWeekday(slots, day.getDay());
  const hour = slot ? new Date(slot.nextOccurrence).getHours() : DEFAULT_POST_HOUR;
  const suggested = setHours(new Date(day.getFullYear(), day.getMonth(), day.getDate()), hour);
  return isFutureEnough(suggested, now) ? suggested : getDefaultPickerDate(now);
}
