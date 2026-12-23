import {
  getScheduledGroup,
  groupScheduled,
  groupPublishedByDay,
  computeAverageViews,
  computeEngagementRate,
  percentVsAverage,
} from '../../components/posts/postUtils';
import { Post, ScheduledPost } from '../../types';

const now = new Date(2026, 9, 21, 12, 0);

function scheduled(id: string, date: Date): ScheduledPost {
  return {
    id,
    content: id,
    scheduledFor: date.toISOString(),
    status: 'pending',
    accountId: 'a',
    platform: 'threads',
    createdAt: now.toISOString(),
  };
}

function published(id: string, date: Date, views?: number): Post {
  return {
    id,
    text: id,
    status: 'published',
    publishedAt: date.toISOString(),
    metrics: views === undefined ? undefined : { views, likes: 0, replies: 0, reposts: 0 },
  };
}

describe('getScheduledGroup', () => {
  it('buckets by calendar distance', () => {
    expect(getScheduledGroup(new Date(2026, 9, 21, 23), now)).toBe('Today');
    expect(getScheduledGroup(new Date(2026, 9, 22, 1), now)).toBe('Tomorrow');
    expect(getScheduledGroup(new Date(2026, 9, 25), now)).toBe('This week');
    expect(getScheduledGroup(new Date(2026, 9, 28), now)).toBe('Later');
  });

  it('treats overdue posts as Today', () => {
    expect(getScheduledGroup(new Date(2026, 9, 19), now)).toBe('Today');
  });
});

describe('groupScheduled', () => {
  it('sorts by time and inserts headers only for non-empty groups', () => {
    const rows = groupScheduled(
      [scheduled('later', new Date(2026, 10, 20)), scheduled('today2', new Date(2026, 9, 21, 18)), scheduled('today1', new Date(2026, 9, 21, 14))],
      now
    );
    expect(rows.map((r) => (r.type === 'header' ? r.title : r.item.id))).toEqual([
      'Today', 'today1', 'today2', 'Later', 'later',
    ]);
  });
});

describe('groupPublishedByDay', () => {
  it('adds a header when the day changes', () => {
    const rows = groupPublishedByDay([
      published('a', new Date(2026, 9, 20, 15)),
      published('b', new Date(2026, 9, 20, 9)),
      published('c', new Date(2026, 9, 18, 9)),
    ]);
    expect(rows.filter((r) => r.type === 'header')).toHaveLength(2);
    expect(rows).toHaveLength(5);
  });
});

describe('metrics helpers', () => {
  it('averages views over posts with metrics', () => {
    expect(computeAverageViews([published('a', now, 100), published('b', now, 300), published('c', now)])).toBe(200);
    expect(computeAverageViews([published('c', now)])).toBeUndefined();
  });

  it('computes engagement rate and guards zero views', () => {
    expect(computeEngagementRate({ views: 200, likes: 10, replies: 5, reposts: 5 })).toBe(10);
    expect(computeEngagementRate({ views: 0, likes: 1, replies: 0, reposts: 0 })).toBe(0);
  });

  it('computes percent vs average', () => {
    expect(percentVsAverage(150, 100)).toBe(50);
    expect(percentVsAverage(50, undefined)).toBeNull();
    expect(percentVsAverage(50, 0)).toBeNull();
  });
});
