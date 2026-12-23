import { getNextSlotOccurrence, formatSlotLabel } from '../../lib/utils';

describe('getNextSlotOccurrence (UTC slots)', () => {
  // Wednesday 2026-10-21 12:30 UTC
  const now = new Date('2026-10-21T12:30:00.000Z');

  it('returns later the same day when the hour is still ahead', () => {
    const next = getNextSlotOccurrence(3, 18, now);
    expect(next.toISOString()).toBe('2026-10-21T18:00:00.000Z');
  });

  it('rolls to next week when the slot hour already passed today', () => {
    const next = getNextSlotOccurrence(3, 9, now);
    expect(next.toISOString()).toBe('2026-10-28T09:00:00.000Z');
  });

  it('rolls to next week when the slot is exactly now (hour started)', () => {
    const next = getNextSlotOccurrence(3, 12, now);
    expect(next.toISOString()).toBe('2026-10-28T12:00:00.000Z');
  });

  it('finds a later weekday in the same week', () => {
    const next = getNextSlotOccurrence(5, 7, now); // Friday
    expect(next.toISOString()).toBe('2026-10-23T07:00:00.000Z');
  });

  it('wraps to an earlier weekday next week', () => {
    const next = getNextSlotOccurrence(1, 7, now); // Monday
    expect(next.toISOString()).toBe('2026-10-26T07:00:00.000Z');
  });

  it('supports local-time slots', () => {
    const localNow = new Date(2026, 9, 21, 12, 30); // Wed local
    const next = getNextSlotOccurrence(4, 8, localNow, 'local');
    expect(next.getDay()).toBe(4);
    expect(next.getHours()).toBe(8);
    expect(next.getTime()).toBeGreaterThan(localNow.getTime());
  });
});

describe('formatSlotLabel', () => {
  it('formats a date as short weekday + 12h hour in local time', () => {
    expect(formatSlotLabel(new Date(2026, 9, 20, 19, 0))).toBe('Tue 7 PM');
    expect(formatSlotLabel(new Date(2026, 9, 18, 0, 0))).toBe('Sun 12 AM');
    expect(formatSlotLabel(new Date(2026, 9, 19, 12, 0))).toBe('Mon 12 PM');
  });
});
