import {
  getBestWeekday,
  getPeriodStats,
  getDayLabel,
  formatCompact,
  formatDelta,
  getGreeting,
} from '../../utils/dashboardInsights';

// Wed Oct 21 2026, noon local time
const NOW = new Date(2026, 9, 21, 12, 0, 0);
const DAY_MS = 24 * 60 * 60 * 1000;

const daysAgo = (n, hour = 10) => {
  const d = new Date(NOW.getTime() - n * DAY_MS);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

const post = (publishedAt, metrics) => ({ publishedAt, metrics });

describe('getBestWeekday', () => {
  it('returns null when there are too few posts', () => {
    const posts = [post(daysAgo(1), { replies: 5 })];
    expect(getBestWeekday(posts)).toBeNull();
  });

  it('finds the weekday with the most replies per post', () => {
    // NOW is Wednesday. 1, 8, 15 days ago are Tuesdays.
    const tuesdays = [1, 8, 15].map((n) => post(daysAgo(n), { replies: 20 }));
    const others = [2, 3, 4, 5, 6, 9, 10].map((n) => post(daysAgo(n), { replies: 10 }));
    const result = getBestWeekday([...tuesdays, ...others]);

    expect(result.weekday).toBe(2); // Tuesday
    expect(result.weekdayName).toBe('Tuesday');
    expect(result.ratio).toBeCloseTo(2, 1);
    expect(result.postCount).toBe(10);
    expect(result.bars).toHaveLength(7);
    // Bars run Mon..Sun, so Tuesday is index 1 and is the tallest
    expect(result.bars[1]).toBe(1);
  });

  it('returns null when the best day is not clearly better', () => {
    const posts = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => post(daysAgo(n), { replies: 10 }));
    expect(getBestWeekday(posts)).toBeNull();
  });
});

describe('getPeriodStats', () => {
  it('compares the current window with the previous one', () => {
    const posts = [
      post(daysAgo(1), { views: 100, replies: 4 }),
      post(daysAgo(3), { views: 50, replies: 2 }),
      post(daysAgo(9), { views: 75, replies: 3 }), // previous 7-day window
      post(daysAgo(30), { views: 999, replies: 99 }), // outside both
    ];
    const stats = getPeriodStats(posts, 7, NOW);

    expect(stats.views.current).toBe(150);
    expect(stats.views.previous).toBe(75);
    expect(stats.views.deltaPct).toBe(100);
    expect(stats.replies.current).toBe(6);
    expect(stats.views.series).toHaveLength(7);
    expect(stats.views.series.reduce((a, b) => a + b, 0)).toBe(150);
  });

  it('reports no delta when the previous window is empty', () => {
    const stats = getPeriodStats([post(daysAgo(1), { views: 10 })], 7, NOW);
    expect(stats.views.deltaPct).toBeNull();
  });

  it('ignores posts without a publish date', () => {
    const stats = getPeriodStats([{ metrics: { views: 10 } }], 7, NOW);
    expect(stats.views.current).toBe(0);
  });
});

describe('getDayLabel', () => {
  it('labels today and tomorrow', () => {
    expect(getDayLabel(new Date(2026, 9, 21, 18), NOW)).toBe('Today');
    expect(getDayLabel(new Date(2026, 9, 22, 8), NOW)).toBe('Tomorrow');
  });

  it('uses a short date otherwise', () => {
    expect(getDayLabel(new Date(2026, 9, 25, 8), NOW)).toMatch(/Oct 25/);
  });
});

describe('formatting', () => {
  it('formats compact numbers', () => {
    expect(formatCompact(318)).toBe('318');
    expect(formatCompact(12400)).toBe('12.4k');
    expect(formatCompact(2041)).toBe('2,041');
    expect(formatCompact(1500000)).toBe('1.5M');
  });

  it('formats deltas', () => {
    expect(formatDelta(18.2)).toBe('18%');
    expect(formatDelta(-0.4)).toBe('0.4%');
  });

  it('picks a greeting by hour', () => {
    expect(getGreeting(new Date(2026, 9, 21, 8))).toBe('Good morning');
    expect(getGreeting(new Date(2026, 9, 21, 14))).toBe('Good afternoon');
    expect(getGreeting(new Date(2026, 9, 21, 20))).toBe('Good evening');
  });
});
