// Date and grouping helpers for the Queue calendar and list views.
// Weeks start on Monday.
import type { DateInput } from './analyticsInsights';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const QUEUE_SLOTS_KEY = 'queueSlots';

/** The parts of a scheduled post these helpers read. */
export interface QueuePost {
  scheduledFor?: DateInput | null;
  status?: string;
}

/** Queue slot settings saved by the Queue settings panel. */
export interface QueueSlotSettings {
  autoQueue?: boolean;
  /** "HH:MM" strings */
  times?: string[];
  /** 'Sun' | 'Mon' | ... */
  enabledDays?: string[];
}

export interface CalendarNote {
  id: string;
  title: string;
  date: string;
}

export interface DayGroup<T extends QueuePost> {
  date: Date;
  dateKey: string;
  posts: T[];
}

export type QueuePostStatus = 'failed' | 'published' | 'overdue' | 'scheduled';

const toDate = (value: DateInput | null | undefined): Date | null => {
  if (!value) return null;
  const date = new Date(value);
  return isNaN(date.getTime()) ? null : date;
};

export const addDays = (date: DateInput, days: number): Date => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

export const isSameDay = (a: Date, b: Date): boolean => (
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
);

export const getWeekStart = (date: DateInput): Date => {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
};

export const getWeekDays = (weekStart: DateInput): Date[] => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

// Days of the anchor's month, padded with nulls to whole Monday-first weeks
export const getMonthGrid = (anchor: Date): (Date | null)[] => {
  const year = anchor.getFullYear();
  const month = anchor.getMonth();
  const first = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = Array((first.getDay() + 6) % 7).fill(null);
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push(new Date(year, month, day));
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
};

const pad = (n: number): string => String(n).padStart(2, '0');

export const toDayKey = (date: Date): string => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export const parseDayKey = (key: string | null | undefined): Date | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || '');
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
};

// "Oct 19" / "25", or "Oct 26" / "Nov 1" when the range crosses a month
export const getRangeParts = (start: Date, end: Date, locale?: string): { from: string; to: string } => {
  const from = start.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
  const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
  const to = sameMonth
    ? String(end.getDate())
    : end.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
  return { from, to };
};

// [{ date, dateKey, posts }] sorted by day, posts sorted by time
export const groupPostsByDay = <T extends QueuePost>(posts: T[]): DayGroup<T>[] => {
  const groups: Record<string, DayGroup<T>> = {};
  posts.forEach((post) => {
    const scheduled = toDate(post.scheduledFor);
    if (!scheduled) return;
    const dateKey = scheduled.toDateString();
    if (!groups[dateKey]) {
      const date = new Date(scheduled);
      date.setHours(0, 0, 0, 0);
      groups[dateKey] = { date, dateKey, posts: [] };
    }
    groups[dateKey].posts.push(post);
  });
  const sorted = Object.values(groups).sort((a, b) => a.date.getTime() - b.date.getTime());
  // scheduledFor is set on every grouped post; new Date() of it matches the original comparison
  const timeOf = (post: T): number => new Date(post.scheduledFor as DateInput).getTime();
  sorted.forEach((group) => group.posts.sort((a, b) => timeOf(a) - timeOf(b)));
  return sorted;
};

// Posts in [start, end) that have not gone out yet
export const countPostsLeft = (posts: QueuePost[], start: Date, end: Date, now: Date = new Date()): number => posts.filter((post) => {
  const scheduled = toDate(post.scheduledFor);
  return scheduled && scheduled >= start && scheduled < end && scheduled >= now;
}).length;

// Saved queue slot settings ({ autoQueue, times, enabledDays }) or null
export const readQueueSlotSettings = (): QueueSlotSettings | null => {
  try {
    const saved = localStorage.getItem(QUEUE_SLOTS_KEY);
    return saved ? JSON.parse(saved) : null;
  } catch (error) {
    console.error('Failed to read queue slot settings:', error);
    return null;
  }
};

// Planning notes saved by CalendarNotes ([{ id, title, date }])
export const readCalendarNotes = (): CalendarNote[] => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem('sidecar_calendar_notes') || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch (error) {
    console.error('Failed to read calendar notes:', error);
    return [];
  }
};

// Future queue slots on this day with no post at that time
export const getOpenQueueSlots = (
  day: Date,
  posts: QueuePost[],
  settings: QueueSlotSettings | null | undefined,
  now: Date = new Date()
): Date[] => {
  if (!settings?.autoQueue || !Array.isArray(settings.times) || !Array.isArray(settings.enabledDays)) return [];
  if (!settings.enabledDays.includes(DAY_NAMES[day.getDay()])) return [];

  const taken = new Set(posts
    .map((post) => toDate(post.scheduledFor))
    .filter((date): date is Date => date !== null && isSameDay(date, day))
    .map((date) => `${date.getHours()}:${date.getMinutes()}`));

  return [...settings.times].sort()
    .map((time) => {
      const [hours, minutes] = time.split(':').map(Number);
      const slot = new Date(day);
      slot.setHours(hours, minutes, 0, 0);
      return slot;
    })
    .filter((slot) => !isNaN(slot.getTime()) && slot > now && !taken.has(`${slot.getHours()}:${slot.getMinutes()}`));
};

// 'failed' | 'published' | 'overdue' | 'scheduled'
export const getPostStatus = (post: QueuePost, now: Date = new Date()): QueuePostStatus => {
  if (post.status === 'failed') return 'failed';
  if (post.status === 'published') return 'published';
  const scheduled = toDate(post.scheduledFor);
  if (scheduled && scheduled < now) return 'overdue';
  return 'scheduled';
};
