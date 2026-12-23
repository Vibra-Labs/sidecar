import {
  pickInsight,
  pickTopPost,
  pickNextScheduled,
  isQueueEmptyThisWeek,
  countFailed,
  pickBestSlot,
} from '../../lib/insights';
import type {
  BestTimeSlot,
  BestTimesResult,
  DashboardStats,
  Post,
  PredictionsSummary,
  ScheduledPost,
} from '../../types';

const slot: BestTimeSlot = {
  dayOfWeek: 2,
  hour: 19,
  score: 4.2,
  confidence: 0.8,
  basedOnPosts: 30,
  label: 'Tue 7 PM',
  nextOccurrence: new Date('2026-10-27T19:00:00Z'),
};

const predictions = (over: Partial<PredictionsSummary> = {}): PredictionsSummary => ({
  nextBestTime: slot,
  dataQuality: 'good',
  weeklyTrend: 'stable',
  weeklyGrowthRate: 0,
  performanceTrend: 'stable',
  avgEngagement: 2,
  topRecommendation: null,
  bestTimes: [slot],
  forecast: [],
  benchmark: {
    yourAvgEngagement: 2,
    yourAvgViews: 100,
    yourPostingFrequency: 3,
    trend: 'stable',
    topPerformingContent: [],
    recommendations: [],
  },
  ...over,
});

const stats = (over: Partial<DashboardStats> = {}): DashboardStats => ({
  totalFollowers: 100,
  followerGrowth: 0,
  totalPosts: 5,
  totalEngagement: 50,
  engagementRate: 3,
  followerHistory: [],
  followerChange: 0,
  followerPercentChange: 0,
  followerNeedsSync: false,
  periodDays: 30,
  engagementTrend: [],
  engagementSparkline: [],
  totalViews: 1000,
  erChange: 0,
  erTrend: 'stable',
  hasFollowerData: true,
  hasEngagementData: true,
  ...over,
});

const bestTimes = (over: Partial<BestTimesResult> = {}): BestTimesResult => ({
  slots: [slot],
  nextBestSlot: slot,
  basedOnPosts: 30,
  dataQuality: 'good',
  ...over,
});

const post = (id: string, views: number, likes = 0): Post => ({
  id,
  text: id,
  status: 'published',
  metrics: { views, likes, replies: 0, reposts: 0 },
});

const scheduled = (id: string, iso: string, status: ScheduledPost['status'] = 'pending'): ScheduledPost => ({
  id,
  content: id,
  scheduledFor: iso,
  status,
  accountId: 'a',
  platform: 'threads',
  createdAt: iso,
});

describe('pickInsight', () => {
  it('prefers a best time that clearly beats average', () => {
    const insight = pickInsight({ stats: stats(), predictions: predictions(), bestTimes: bestTimes() });
    expect(insight?.id).toBe('best-time');
    expect(insight?.text).toContain('2.1×');
    expect(insight?.action).toEqual({ type: 'compose', scheduledFor: slot.nextOccurrence.toISOString() });
  });

  it('falls to engagement-rate-up when the slot is not much better', () => {
    const insight = pickInsight({
      stats: stats({ erChange: 1.2 }),
      predictions: predictions({ avgEngagement: 4 }),
      bestTimes: bestTimes(),
    });
    expect(insight?.id).toBe('er-up');
  });

  it('reports a drop in engagement rate', () => {
    const insight = pickInsight({ stats: stats({ erChange: -0.8 }), predictions: null, bestTimes: null });
    expect(insight?.id).toBe('er-down');
    expect(insight?.text).toContain('0.8');
  });

  it('ignores engagement changes when engagement data is missing', () => {
    const insight = pickInsight({
      stats: stats({ erChange: 2, hasEngagementData: false }),
      predictions: null,
      bestTimes: null,
    });
    expect(insight).toBeNull();
  });

  it('uses the backend recommendation, then growth, then plain best time', () => {
    const base = { stats: stats(), bestTimes: bestTimes() };
    expect(
      pickInsight({ ...base, predictions: predictions({ avgEngagement: 4, topRecommendation: 'Try a question post' }) })?.id
    ).toBe('recommendation');
    expect(
      pickInsight({
        ...base,
        predictions: predictions({ avgEngagement: 4, weeklyTrend: 'growing', weeklyGrowthRate: 5 }),
      })?.id
    ).toBe('growth');
    expect(pickInsight({ ...base, predictions: predictions({ avgEngagement: 4 }) })?.id).toBe('best-time-plain');
  });

  it('returns null with no data and with insufficient data quality', () => {
    expect(pickInsight({ stats: null, predictions: null, bestTimes: null })).toBeNull();
    expect(
      pickInsight({
        stats: null,
        predictions: predictions({ dataQuality: 'insufficient' }),
        bestTimes: bestTimes({ dataQuality: 'insufficient' }),
      })
    ).toBeNull();
  });
});

describe('pickBestSlot', () => {
  it('falls back to predictions when best times has no slot', () => {
    expect(pickBestSlot(bestTimes({ nextBestSlot: null }), predictions())).toBe(slot);
    expect(pickBestSlot(null, null)).toBeNull();
  });
});

describe('post helpers', () => {
  it('picks the top post by views, tie-broken by engagement', () => {
    expect(pickTopPost([post('a', 10), post('b', 50), post('c', 20)])?.id).toBe('b');
    expect(pickTopPost([post('a', 10, 1), post('b', 10, 9)])?.id).toBe('b');
    expect(pickTopPost([])).toBeNull();
  });
});

describe('scheduled helpers', () => {
  const now = new Date('2026-10-23T12:00:00Z');

  it('picks the earliest pending post', () => {
    const next = pickNextScheduled([
      scheduled('late', '2026-10-30T10:00:00Z'),
      scheduled('soon', '2026-10-24T10:00:00Z'),
      scheduled('bad', '2026-10-23T13:00:00Z', 'failed'),
    ]);
    expect(next?.id).toBe('soon');
    expect(pickNextScheduled([])).toBeNull();
  });

  it('counts failed posts', () => {
    expect(countFailed([scheduled('a', '2026-10-24T10:00:00Z', 'failed'), scheduled('b', '2026-10-24T10:00:00Z')])).toBe(1);
  });

  it('detects an empty queue this week', () => {
    expect(isQueueEmptyThisWeek([], now)).toBe(true);
    expect(isQueueEmptyThisWeek([scheduled('far', '2026-11-20T10:00:00Z')], now)).toBe(true);
    expect(isQueueEmptyThisWeek([scheduled('near', '2026-10-25T10:00:00Z')], now)).toBe(false);
  });
});
