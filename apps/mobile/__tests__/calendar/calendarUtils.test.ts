import {
  buildDayMap,
  getBestSlotForWeekday,
  getMonthGridDays,
  getSuggestedPostTime,
  toEntries,
} from '../../components/Calendar/calendarUtils';
import { BestTimeSlot, Post, ScheduledPost } from '../../types';

function sp(id: string, platform: string, date: Date, status: ScheduledPost['status'] = 'pending'): ScheduledPost {
  return { id, content: id, scheduledFor: date.toISOString(), status, accountId: 'a', platform, createdAt: '' };
}

function slot(weekday: number, hour: number, score: number): BestTimeSlot {
  // 2026-10-25 is a Sunday
  return {
    dayOfWeek: weekday,
    hour,
    score,
    confidence: 1,
    basedOnPosts: 10,
    label: '',
    nextOccurrence: new Date(2026, 9, 25 + weekday, hour),
  };
}

describe('buildDayMap', () => {
  it('counts per platform and marks scheduled vs published', () => {
    const published: Post[] = [
      { id: 'p1', text: 'p', status: 'published', publishedAt: new Date(2026, 9, 21, 8).toISOString(), platform: 'threads' },
    ];
    const entries = toEntries(
      [sp('s1', 'threads', new Date(2026, 9, 21, 10)), sp('s2', 'bluesky', new Date(2026, 9, 21, 12)), sp('done', 'threads', new Date(2026, 9, 21), 'published')],
      published
    );
    const day = buildDayMap(entries)['2026-10-21'];
    expect(day.entries.map((e) => e.id)).toEqual(['p1', 's1', 's2']);
    expect(day.platforms).toEqual([
      { platform: 'threads', count: 2, hasScheduled: true },
      { platform: 'bluesky', count: 1, hasScheduled: true },
    ]);
  });

  it('flags published-only platforms as not scheduled', () => {
    const entries = toEntries([], [
      { id: 'p1', text: 'p', status: 'published', publishedAt: new Date(2026, 9, 21, 8).toISOString(), platform: 'threads' },
    ]);
    expect(buildDayMap(entries)['2026-10-21'].platforms[0].hasScheduled).toBe(false);
  });
});

describe('getMonthGridDays', () => {
  it('pads to whole weeks', () => {
    const days = getMonthGridDays(new Date(2026, 9, 15));
    expect(days.length % 7).toBe(0);
    expect(days[0].getDay()).toBe(0);
  });
});

describe('best time helpers', () => {
  const slots = [slot(2, 7, 50), slot(2, 19, 90), slot(4, 12, 60)];

  it('picks the highest score for a weekday', () => {
    expect(getBestSlotForWeekday(slots, 2)?.score).toBe(90);
    expect(getBestSlotForWeekday(slots, 1)).toBeNull();
  });

  it('suggests the best hour, else 9 AM', () => {
    const before = new Date(2026, 10, 1, 8, 0);
    expect(getSuggestedPostTime(new Date(2026, 10, 3), slots, before).getHours()).toBe(19); // a Tuesday
    expect(getSuggestedPostTime(new Date(2026, 10, 2), slots, before).getHours()).toBe(9); // a Monday
  });

  it('falls back to the next sensible time when today\'s suggestion has passed', () => {
    const now = new Date(2026, 10, 2, 14, 20); // Monday 2:20 PM, default 9 AM already passed
    expect(getSuggestedPostTime(new Date(2026, 10, 2), slots, now)).toEqual(new Date(2026, 10, 2, 15, 0));
  });

  it('keeps today\'s suggestion when it is still ahead', () => {
    const now = new Date(2026, 10, 3, 10, 0); // Tuesday 10 AM, best slot 7 PM
    expect(getSuggestedPostTime(new Date(2026, 10, 3), slots, now)).toEqual(new Date(2026, 10, 3, 19, 0));
  });
});
