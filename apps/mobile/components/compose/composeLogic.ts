/**
 * Pure helpers for the post composer: char-limit status, time presets, labels, AI error mapping.
 * No React / native imports so everything here is unit-testable.
 */

import { addDays, format, formatDistance, isSameDay, setHours, startOfDay } from 'date-fns';

import { UPGRADE_URL, WEB_SETTINGS_URL } from '../../lib/webUrls';

/** A scheduled time must be at least this far in the future */
export const MIN_LEAD_MINUTES = 5;
const WARNING_RATIO = 0.9;

// ---------------------------------------------------------------------------
// Character limit
// ---------------------------------------------------------------------------

export type CharStatus = 'ok' | 'warning' | 'over';

export interface CharInfo {
  status: CharStatus;
  /** Negative when over the limit */
  remaining: number;
  /** 0..1 (clamped) fill for progress indicators */
  ratio: number;
}

export function getCharInfo(length: number, limit: number): CharInfo {
  const remaining = limit - length;
  const ratio = limit > 0 ? Math.min(length / limit, 1) : 0;
  if (remaining < 0) return { status: 'over', remaining, ratio };
  if (ratio >= WARNING_RATIO) return { status: 'warning', remaining, ratio };
  return { status: 'ok', remaining, ratio };
}

export function describeCharInfo(length: number, limit: number): string {
  const { status, remaining } = getCharInfo(length, limit);
  if (status === 'over') return `${Math.abs(remaining)} characters over the ${limit} limit`;
  return `${length} of ${limit} characters used, ${remaining} remaining`;
}

// ---------------------------------------------------------------------------
// Time presets & labels
// ---------------------------------------------------------------------------

export interface TimePreset {
  id: 'tonight' | 'tomorrow-morning' | 'tomorrow-evening';
  label: string;
  date: Date;
}

function atHour(day: Date, hour: number): Date {
  return setHours(startOfDay(day), hour);
}

/** Real clock times: Tonight 7 PM (only while it is still comfortably ahead), Tomorrow 9 AM, Tomorrow 7 PM. */
export function getTimePresets(now: Date = new Date()): TimePreset[] {
  const presets: TimePreset[] = [];
  const tonight = atHour(now, 19);
  if (isFutureEnough(tonight, now)) {
    presets.push({ id: 'tonight', label: 'Tonight 7 PM', date: tonight });
  }
  const tomorrow = addDays(now, 1);
  presets.push({ id: 'tomorrow-morning', label: 'Tomorrow 9 AM', date: atHour(tomorrow, 9) });
  presets.push({ id: 'tomorrow-evening', label: 'Tomorrow 7 PM', date: atHour(tomorrow, 19) });
  return presets;
}

export function isFutureEnough(date: Date, now: Date = new Date(), leadMinutes: number = MIN_LEAD_MINUTES): boolean {
  return date.getTime() - now.getTime() >= leadMinutes * 60 * 1000;
}

/**
 * Time chip text: "Now", "Today 7:00 PM", "Tomorrow 9:00 AM", "Tue 7:00 PM", "Nov 3, 7:00 PM".
 * `compact` drops ":00" ("Tue 7 PM") for sentences.
 */
export function formatScheduleChip(date: Date | null, now: Date = new Date(), compact: boolean = false): string {
  if (!date) return 'Now';
  const time = compact && date.getMinutes() === 0 ? format(date, 'h a') : format(date, 'h:mm a');
  if (isSameDay(date, now)) return `Today ${time}`;
  if (isSameDay(date, addDays(now, 1))) return `Tomorrow ${time}`;
  const daysAhead = (startOfDay(date).getTime() - startOfDay(now).getTime()) / (24 * 60 * 60 * 1000);
  if (daysAhead > 0 && daysAhead < 7) return `${format(date, 'EEE')} ${time}`;
  return `${format(date, 'MMM d')}, ${time}`;
}

/** "in 2 days", "in about 3 hours" */
export function formatRelative(date: Date, now: Date = new Date()): string {
  return formatDistance(date, now, { addSuffix: true });
}

/** Success message shown in the burst */
export function formatScheduledMessage(date: Date, now: Date = new Date()): string {
  return `Scheduled for ${formatScheduleChip(date, now, true)}`;
}

// ---------------------------------------------------------------------------
// Action button
// ---------------------------------------------------------------------------

export function getActionLabel(isEdit: boolean, scheduledFor: Date | null): string {
  if (isEdit) return 'Save changes';
  return scheduledFor ? 'Schedule' : 'Post now';
}

export interface SubmitState {
  text: string;
  hasAccount: boolean;
  isOverLimit: boolean;
  requiresMedia: boolean;
  hasMedia: boolean;
  isSubmitting: boolean;
  isEdit: boolean;
  scheduledFor: Date | null;
  now?: Date;
}

/** Why sending is blocked, or null when it is allowed (used for the inline hint). */
export function getSubmitBlocker(state: SubmitState): string | null {
  if (state.isSubmitting) return 'Sending...';
  if (!state.hasAccount) return 'Connect an account to post';
  if (state.isOverLimit) return 'Your post is over the character limit';
  if (state.requiresMedia && !state.hasMedia) return 'Instagram posts need a photo or video';
  if (state.text.trim().length === 0 && !state.hasMedia) return 'Write something to post';
  const lead: number = state.isEdit ? 0 : MIN_LEAD_MINUTES;
  if (state.scheduledFor && !isFutureEnough(state.scheduledFor, state.now ?? new Date(), lead)) {
    return 'Pick a time in the future';
  }
  return null;
}

// ---------------------------------------------------------------------------
// AI errors
// ---------------------------------------------------------------------------

export type AiErrorKind = 'upgrade' | 'brand' | 'retry' | 'message';

export interface AiErrorInfo {
  kind: AiErrorKind;
  message: string;
  ctaLabel?: string;
  ctaUrl?: string;
}

export function getAiErrorInfo(code: string | undefined, fallbackMessage: string): AiErrorInfo {
  switch (code) {
    case 'FREE_TIER_EXHAUSTED':
    case 'PREMIUM_REQUIRED':
      return {
        kind: 'upgrade',
        message: "You've used all your free AI credits. Upgrade to keep writing with AI.",
        ctaLabel: 'Upgrade',
        ctaUrl: UPGRADE_URL,
      };
    case 'BRAND_PROFILE_REQUIRED':
      return {
        kind: 'brand',
        message: 'AI needs your brand voice to write like you.',
        ctaLabel: 'Set up your brand voice on the web',
        ctaUrl: WEB_SETTINGS_URL,
      };
    case 'AI_UNAVAILABLE':
    case 'AI_FAILED':
    case 'NETWORK_ERROR':
    case 'TIMEOUT':
    case 'SERVER_ERROR':
      return { kind: 'retry', message: "AI isn't responding right now. Give it another try." };
    default:
      return { kind: 'message', message: fallbackMessage };
  }
}

// ---------------------------------------------------------------------------
// AI option lists
// ---------------------------------------------------------------------------

export const AI_TONES: readonly string[] = ['casual', 'professional', 'witty', 'inspirational', 'bold'];

export interface PolishOption {
  id: string;
  label: string;
  /** Instruction sent to the backend `improvements` array */
  instruction: string;
}

export const POLISH_OPTIONS: readonly PolishOption[] = [
  { id: 'shorter', label: 'Shorter', instruction: 'make it shorter and more concise' },
  { id: 'punchier', label: 'Punchier', instruction: 'make it punchier and more energetic' },
  { id: 'grammar', label: 'Fix grammar', instruction: 'fix grammar, spelling and punctuation' },
  { id: 'hook', label: 'Add hook', instruction: 'start with a stronger hook that grabs attention' },
];

/** Improve-text requires at least 5 characters */
export const MIN_POLISH_LENGTH = 5;

/** Next top-of-the-hour at least MIN_LEAD_MINUTES away: starting point for the custom picker. */
export function getDefaultPickerDate(now: Date = new Date()): Date {
  const next = new Date(now);
  next.setMinutes(0, 0, 0);
  next.setHours(next.getHours() + 1);
  if (!isFutureEnough(next, now)) next.setHours(next.getHours() + 1);
  return next;
}

export function isSameMinute(a: Date | null, b: Date | null): boolean {
  if (!a || !b) return false;
  return Math.floor(a.getTime() / 60000) === Math.floor(b.getTime() / 60000);
}
