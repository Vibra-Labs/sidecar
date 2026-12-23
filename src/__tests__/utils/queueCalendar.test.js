import {
  getWeekStart,
  getWeekDays,
  getMonthGrid,
  toDayKey,
  parseDayKey,
  getRangeParts,
  groupPostsByDay,
  countPostsLeft,
  getOpenQueueSlots,
  getPostStatus,
  readCalendarNotes,
} from '../../utils/queueCalendar';

const at = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min);

describe('queueCalendar helpers', () => {
  it('getWeekStart returns Monday at midnight', () => {
    expect(getWeekStart(at(2026, 10, 23, 15))).toEqual(at(2026, 10, 19)); // Fri -> Mon
    expect(getWeekStart(at(2026, 10, 25, 9))).toEqual(at(2026, 10, 19)); // Sun -> previous Mon
    expect(getWeekStart(at(2026, 10, 19, 9))).toEqual(at(2026, 10, 19)); // Mon stays
  });

  it('getWeekDays returns 7 consecutive days', () => {
    const days = getWeekDays(at(2026, 10, 26));
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual(at(2026, 10, 26));
    expect(days[6]).toEqual(at(2026, 11, 1));
  });

  it('getMonthGrid pads to whole Monday-first weeks', () => {
    const grid = getMonthGrid(at(2026, 10, 15));
    // Oct 1 2026 is a Thursday: 3 leading blanks
    expect(grid.slice(0, 3)).toEqual([null, null, null]);
    expect(grid[3]).toEqual(at(2026, 10, 1));
    expect(grid.length % 7).toBe(0);
    expect(grid.filter(Boolean)).toHaveLength(31);
  });

  it('toDayKey and parseDayKey round-trip', () => {
    expect(toDayKey(at(2026, 3, 7, 13))).toBe('2026-03-07');
    expect(parseDayKey('2026-03-07')).toEqual(at(2026, 3, 7));
    expect(parseDayKey('nope')).toBeNull();
  });

  it('getRangeParts drops the repeated month', () => {
    expect(getRangeParts(at(2026, 10, 19), at(2026, 10, 25), 'en-US')).toEqual({ from: 'Oct 19', to: '25' });
    expect(getRangeParts(at(2026, 10, 26), at(2026, 11, 1), 'en-US')).toEqual({ from: 'Oct 26', to: 'Nov 1' });
  });

  it('groupPostsByDay sorts days and posts, skipping invalid dates', () => {
    const posts = [
      { id: 'b', scheduledFor: at(2026, 10, 21, 15).toISOString() },
      { id: 'a', scheduledFor: at(2026, 10, 20, 9).toISOString() },
      { id: 'c', scheduledFor: at(2026, 10, 21, 8).toISOString() },
      { id: 'x', scheduledFor: 'not a date' },
      { id: 'y' },
    ];
    const groups = groupPostsByDay(posts);
    expect(groups.map((g) => g.posts.map((p) => p.id))).toEqual([['a'], ['c', 'b']]);
    expect(groups[0].date).toEqual(at(2026, 10, 20));
  });

  it('countPostsLeft counts only upcoming posts inside the range', () => {
    const now = at(2026, 10, 23, 12);
    const posts = [
      { scheduledFor: at(2026, 10, 22, 9).toISOString() }, // past
      { scheduledFor: at(2026, 10, 23, 13).toISOString() }, // later today
      { scheduledFor: at(2026, 10, 25, 9).toISOString() }, // Sunday
      { scheduledFor: at(2026, 10, 26, 9).toISOString() }, // next week
    ];
    expect(countPostsLeft(posts, at(2026, 10, 19), at(2026, 10, 26), now)).toBe(2);
  });

  describe('getOpenQueueSlots', () => {
    const settings = { autoQueue: true, times: ['17:00', '09:00'], enabledDays: ['Fri', 'Sat'] };
    const now = at(2026, 10, 23, 10);

    it('returns future slots on enabled days that have no post at that time', () => {
      const posts = [{ scheduledFor: at(2026, 10, 24, 9).toISOString(), status: 'scheduled' }];
      expect(getOpenQueueSlots(at(2026, 10, 23), [], settings, now)).toEqual([at(2026, 10, 23, 17)]);
      expect(getOpenQueueSlots(at(2026, 10, 24), posts, settings, now)).toEqual([at(2026, 10, 24, 17)]);
    });

    it('returns nothing for disabled days or when auto-queue is off', () => {
      expect(getOpenQueueSlots(at(2026, 10, 26), [], settings, now)).toEqual([]);
      expect(getOpenQueueSlots(at(2026, 10, 24), [], { ...settings, autoQueue: false }, now)).toEqual([]);
      expect(getOpenQueueSlots(at(2026, 10, 24), [], null, now)).toEqual([]);
    });
  });

  it('readCalendarNotes tolerates missing or broken storage', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const original = window.localStorage;
    const mockStorage = (value) => Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: { getItem: () => value },
    });

    mockStorage(JSON.stringify([{ id: 'n1', title: 'Restock yarn', date: '2026-10-22' }]));
    expect(readCalendarNotes()).toEqual([{ id: 'n1', title: 'Restock yarn', date: '2026-10-22' }]);
    mockStorage(null);
    expect(readCalendarNotes()).toEqual([]);
    mockStorage('{broken');
    expect(readCalendarNotes()).toEqual([]);

    Object.defineProperty(window, 'localStorage', { configurable: true, value: original });
    spy.mockRestore();
  });

  it('getPostStatus flags failed and overdue posts', () => {
    const now = at(2026, 10, 23, 12);
    expect(getPostStatus({ status: 'failed', scheduledFor: at(2026, 10, 24).toISOString() }, now)).toBe('failed');
    expect(getPostStatus({ status: 'scheduled', scheduledFor: at(2026, 10, 23, 9).toISOString() }, now)).toBe('overdue');
    expect(getPostStatus({ status: 'scheduled', scheduledFor: at(2026, 10, 24).toISOString() }, now)).toBe('scheduled');
    expect(getPostStatus({ scheduledFor: at(2026, 10, 24).toISOString() }, now)).toBe('scheduled');
  });
});
