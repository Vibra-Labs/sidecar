import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Compact count: 1234 -> "1.2K", 2500000 -> "2.5M". */
export function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

const DAY_MS = 24 * 60 * 60 * 1000;
const SHORT_DAY_NAMES: readonly string[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Next future Date for a weekly slot (dayOfWeek 0 = Sunday, hour 0-23).
 * Backend prediction slots are computed in server time (UTC), so 'utc' is the default.
 * A slot whose hour has already started today rolls over to next week.
 */
export function getNextSlotOccurrence(
  dayOfWeek: number,
  hour: number,
  now: Date = new Date(),
  timeZone: 'utc' | 'local' = 'utc'
): Date {
  const isUtc = timeZone === 'utc';
  const currentDay = isUtc ? now.getUTCDay() : now.getDay();
  const daysAhead = (((dayOfWeek - currentDay) % 7) + 7) % 7;

  const candidate = new Date(now.getTime());
  if (isUtc) {
    candidate.setUTCDate(candidate.getUTCDate() + daysAhead);
    candidate.setUTCHours(hour, 0, 0, 0);
  } else {
    candidate.setDate(candidate.getDate() + daysAhead);
    candidate.setHours(hour, 0, 0, 0);
  }

  if (candidate.getTime() <= now.getTime()) {
    return new Date(candidate.getTime() + 7 * DAY_MS);
  }
  return candidate;
}

/**
 * Short local-time label for a slot occurrence, e.g. "Tue 7 PM".
 */
export function formatSlotLabel(date: Date): string {
  const hour24 = date.getHours();
  const period = hour24 < 12 ? 'AM' : 'PM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${SHORT_DAY_NAMES[date.getDay()]} ${hour12} ${period}`;
}
