import {
  getEngagements,
  getPostMetric,
  getNetworkBreakdown,
  rankTopPosts,
  getFirstSentence,
  toPostsCsvRows,
} from '../../utils/analyticsInsights';

const post = (id, channelType, metrics, extra = {}) => ({ id, channelType, metrics, ...extra });

describe('analyticsInsights', () => {
  test('getEngagements sums likes, replies and reposts, ignoring missing metrics', () => {
    expect(getEngagements(post('a', 'threads', { likes: 2, replies: 3, reposts: 1, views: 100 }))).toBe(6);
    expect(getEngagements({ id: 'b' })).toBe(0);
  });

  test('getPostMetric reads a raw metric or the engagement total', () => {
    const p = post('a', 'threads', { likes: 2, replies: 3, reposts: 1, views: 100 });
    expect(getPostMetric(p, 'views')).toBe(100);
    expect(getPostMetric(p, 'engagements')).toBe(6);
    expect(getPostMetric(p, 'reposts')).toBe(1);
  });

  test('getNetworkBreakdown totals posts per network, busiest first', () => {
    const rows = getNetworkBreakdown([
      post('1', 'threads', { likes: 1, replies: 2, reposts: 0, views: 10 }),
      post('2', 'bluesky', { likes: 5, replies: 5, reposts: 5 }),
      post('3', 'threads', { likes: 0, replies: 1, reposts: 0, views: 5 }),
      post('4', undefined, { replies: 1 }),
    ]);

    expect(rows.map((r) => r.channelType)).toEqual(['bluesky', 'threads']);
    expect(rows[1]).toEqual({ channelType: 'threads', posts: 3, views: 15, likes: 1, replies: 4, reposts: 0, engagements: 5 });
    expect(rows[0].engagements).toBe(15);
  });

  test('rankTopPosts sorts by the metric without mutating the input', () => {
    const posts = [
      post('low', 'threads', { likes: 1, views: 900 }),
      post('high', 'threads', { likes: 9, views: 10 }),
    ];
    expect(rankTopPosts(posts).map((p) => p.id)).toEqual(['high', 'low']);
    expect(rankTopPosts(posts, 'views').map((p) => p.id)).toEqual(['low', 'high']);
    expect(posts[0].id).toBe('low');
  });

  test('getFirstSentence returns the first plain sentence of a markdown summary', () => {
    expect(getFirstSentence('## Summary\n**Replies are up** this month. Keep asking questions.'))
      .toBe('Replies are up this month.');
    expect(getFirstSentence('No punctuation here')).toBe('No punctuation here');
    expect(getFirstSentence('')).toBe('');
    expect(getFirstSentence(null)).toBe('');
  });

  test('getFirstSentence shortens very long sentences', () => {
    const long = `${'word '.repeat(80)}end.`;
    const result = getFirstSentence(long, 50);
    expect(result.length).toBeLessThanOrEqual(51);
    expect(result.endsWith('…')).toBe(true);
  });

  test('toPostsCsvRows flattens posts for export', () => {
    const rows = toPostsCsvRows([
      post('1', 'bluesky', { likes: 1, replies: 2, reposts: 3, views: 40 }, {
        text: 'Hello',
        publishedAt: '2026-10-01T12:00:00.000Z',
        accountHandle: 'me',
        url: 'https://example.com/1',
      }),
      { id: '2', text: 'No metrics' },
    ]);

    expect(rows[0]).toEqual({
      date: '2026-10-01T12:00:00.000Z',
      network: 'Bluesky',
      account: 'me',
      text: 'Hello',
      views: 40,
      likes: 1,
      replies: 2,
      reposts: 3,
      engagements: 6,
      url: 'https://example.com/1',
    });
    expect(rows[1]).toEqual(expect.objectContaining({ network: 'Threads', views: 0, engagements: 0, url: '', date: '' }));
  });
});
