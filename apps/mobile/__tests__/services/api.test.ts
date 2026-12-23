/**
 * API Service Tests
 * Fetch is mocked; responses mirror functions/src/routes/*.ts
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiService, ApiError } from '../../services/api';
import { normalizeAccount } from '../../services/normalizers';

interface MockResponseInit {
  status?: number;
  body?: unknown;
}

function mockResponse({ status = 200, body = {} }: MockResponseInit): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

let fetchMock: jest.Mock;

function queueResponses(...responses: MockResponseInit[]): void {
  responses.forEach((r) => fetchMock.mockResolvedValueOnce(mockResponse(r)));
}

function calledUrl(index: number = 0): string {
  return fetchMock.mock.calls[index][0] as string;
}

function calledInit(index: number = 0): RequestInit {
  return fetchMock.mock.calls[index][1] as RequestInit;
}

beforeEach(() => {
  fetchMock = jest.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe('ApiError', () => {
  it('maps 403 FREE_TIER_CONTENT_EXHAUSTED to FREE_TIER_EXHAUSTED', async () => {
    queueResponses({
      status: 403,
      body: { code: 'FREE_TIER_CONTENT_EXHAUSTED', message: 'Out of free posts', remaining: 0 },
    });

    const error = await apiService
      .generatePost({ accountId: 'a1', platform: 'threads' })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    const apiError = error as ApiError;
    expect(apiError.code).toBe('FREE_TIER_EXHAUSTED');
    expect(apiError.status).toBe(403);
    expect(apiError.serverCode).toBe('FREE_TIER_CONTENT_EXHAUSTED');
    expect(apiError.message).toBe('Out of free posts');
  });

  it('maps 400 BRAND_PROFILE_REQUIRED to BRAND_PROFILE_REQUIRED', async () => {
    queueResponses({
      status: 400,
      body: { code: 'BRAND_PROFILE_REQUIRED', message: 'Please create a brand profile' },
    });

    const error = (await apiService
      .generatePost({ accountId: 'a1', platform: 'threads' })
      .catch((e: unknown) => e)) as ApiError;

    expect(error.code).toBe('BRAND_PROFILE_REQUIRED');
    expect(error.status).toBe(400);
  });

  it('maps free tier improvements exhausted on improve-text', async () => {
    queueResponses({ status: 403, body: { code: 'FREE_TIER_IMPROVEMENTS_EXHAUSTED', message: 'x' } });
    const error = (await apiService
      .improveText({ originalText: 'hello world' })
      .catch((e: unknown) => e)) as ApiError;
    expect(error.code).toBe('FREE_TIER_EXHAUSTED');
  });

  it('maps a network failure to NETWORK_ERROR with status 0', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    const error = (await apiService.deleteScheduledPost('p1').catch((e: unknown) => e)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.code).toBe('NETWORK_ERROR');
    expect(error.status).toBe(0);
    expect(error.isRetryable).toBe(true);
  });

  it('maps 404 to NOT_FOUND', async () => {
    queueResponses({ status: 404, body: { code: 'POST_NOT_FOUND', message: 'Scheduled post not found' } });
    const error = (await apiService.deleteScheduledPost('p1').catch((e: unknown) => e)) as ApiError;
    expect(error.code).toBe('NOT_FOUND');
    expect(error.message).toBe('Scheduled post not found');
  });

  it('getPosts throws instead of returning an empty list', async () => {
    queueResponses({ status: 403, body: { code: 'ACCOUNT_NOT_FOUND', message: 'nope' } });
    const error = (await apiService.getPosts('a1').catch((e: unknown) => e)) as ApiError;
    expect(error.code).toBe('ACCOUNT_NOT_FOUND');
  });
});

describe('getFollowerHistory', () => {
  it('calls /analytics/followers/history and parses the response', async () => {
    queueResponses({
      body: {
        success: true,
        current: 120,
        history: [
          { date: '2026-10-20T00:00:00.000Z', count: 110 },
          { date: '2026-10-10T00:00:00.000Z', count: 100 },
        ],
        change: 20,
        percentChange: 20,
        hasData: true,
      },
    });

    const result = await apiService.getFollowerHistory('acc-1', 14);

    expect(calledUrl()).toContain('/analytics/followers/history?');
    expect(calledUrl()).toContain('accountId=acc-1');
    expect(calledUrl()).toContain('days=14');
    expect(result.current).toBe(120);
    expect(result.change).toBe(20);
    expect(result.percentChange).toBe(20);
    expect(result.needsSync).toBe(false);
    // Sorted oldest first
    expect(result.history.map((p) => p.count)).toEqual([100, 110]);
  });

  it('treats FOLLOWER_COUNT_NOT_AVAILABLE as an empty, needs-sync result', async () => {
    queueResponses({
      body: {
        success: false,
        error: 'FOLLOWER_COUNT_NOT_AVAILABLE',
        current: 0,
        history: [],
        change: 0,
        percentChange: 0,
        needsSync: true,
      },
    });

    const result = await apiService.getFollowerHistory('acc-1');
    expect(result.needsSync).toBe(true);
    expect(result.history).toEqual([]);
  });
});

describe('getDashboardStats', () => {
  const followerBody = {
    success: true,
    current: 500,
    history: [
      { date: '2026-10-22T00:00:00.000Z', count: 500 },
      { date: '2026-10-01T00:00:00.000Z', count: 450 },
    ],
    change: 50,
    percentChange: 11.1,
  };
  const engagementBody = {
    success: true,
    trend: [
      { date: '2026-10-01', engagementRate: 2, totalEngagement: 20, totalViews: 1000, postCount: 1 },
      { date: '2026-10-02', engagementRate: 4, totalEngagement: 40, totalViews: 1000, postCount: 2 },
    ],
    summary: {
      avgEngagementRate: 3,
      totalEngagement: 60,
      totalViews: 2000,
      totalPosts: 3,
      erChange: 2,
      erTrend: 'up',
    },
    sparkline: [2, 4],
  };

  it('keeps follower history, sparkline and summary fields', async () => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        mockResponse({ body: url.includes('/followers/history') ? followerBody : engagementBody })
      )
    );

    const stats = await apiService.getDashboardStats('acc-1', 30);

    expect(stats.totalFollowers).toBe(500);
    expect(stats.followerGrowth).toBe(11.1);
    expect(stats.followerChange).toBe(50);
    expect(stats.followerPercentChange).toBe(11.1);
    expect(stats.followerHistory.map((p) => p.count)).toEqual([450, 500]);
    expect(stats.periodDays).toBe(30);
    expect(stats.engagementSparkline).toEqual([2, 4]);
    expect(stats.engagementTrend).toHaveLength(2);
    expect(stats.totalViews).toBe(2000);
    expect(stats.totalPosts).toBe(3);
    expect(stats.totalEngagement).toBe(60);
    expect(stats.engagementRate).toBe(3);
    expect(stats.erChange).toBe(2);
    expect(stats.erTrend).toBe('up');
    expect(stats.hasFollowerData).toBe(true);
    expect(stats.hasEngagementData).toBe(true);
  });

  it('returns partial stats when one endpoint fails', async () => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.includes('/followers/history')
          ? mockResponse({ status: 403, body: { code: 'ACCOUNT_NOT_FOUND' } })
          : mockResponse({ body: engagementBody })
      )
    );

    const stats = await apiService.getDashboardStats('acc-1');
    expect(stats.hasFollowerData).toBe(false);
    expect(stats.followerHistory).toEqual([]);
    expect(stats.engagementSparkline).toEqual([2, 4]);
  });

  it('throws when both endpoints fail', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(mockResponse({ status: 403, body: { code: 'ACCOUNT_NOT_FOUND' } }))
    );
    await expect(apiService.getDashboardStats('acc-1')).rejects.toBeInstanceOf(ApiError);
  });
});

describe('getPostsPage', () => {
  it('uses GET /posts with before cursor and returns nextCursor', async () => {
    queueResponses({
      body: {
        posts: [
          {
            id: 'p1',
            text: 'hello',
            url: 'https://threads.net/p1',
            publishedAt: '2026-10-01T00:00:00.000Z',
            media: [{ url: 'https://img/1.jpg', type: 'IMAGE' }],
            metrics: { likes: 3, replies: 1, reposts: 0, views: 50 },
            channelType: 'threads',
          },
        ],
        nextCursor: '2026-10-01T00:00:00.000Z',
      },
    });

    const page = await apiService.getPostsPage('acc-1', { limit: 1, cursor: '2026-10-05T00:00:00.000Z' });

    const url = calledUrl();
    expect(url).toContain('/posts?');
    expect(url).toContain('accountId=acc-1');
    expect(url).toContain('limit=1');
    expect(url).toContain('before=2026-10-05T00%3A00%3A00.000Z');
    expect(page.nextCursor).toBe('2026-10-01T00:00:00.000Z');
    expect(page.posts[0].text).toBe('hello');
    expect(page.posts[0].mediaUrl).toBe('https://img/1.jpg');
    expect(page.posts[0].metrics?.views).toBe(50);
    expect(page.posts[0].status).toBe('published');
  });
});

describe('scheduled posts', () => {
  it('updateScheduledPost maps text/scheduledTime to content/scheduledFor', async () => {
    queueResponses({ body: { message: 'Post updated successfully' } });
    const when = new Date('2026-11-01T15:00:00.000Z');

    await apiService.updateScheduledPost('sp1', { text: 'new text', scheduledTime: when });

    expect(calledUrl()).toContain('/posts/scheduled/sp1');
    const init = calledInit();
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual({
      content: 'new text',
      scheduledFor: '2026-11-01T15:00:00.000Z',
    });
  });

  it('updateScheduledPost sends status to re-queue a failed post', async () => {
    queueResponses({ body: { message: 'Post updated successfully' } });

    await apiService.updateScheduledPost('sp1', { text: 'retry', status: 'scheduled' });

    expect(JSON.parse(calledInit().body as string)).toEqual({
      content: 'retry',
      status: 'scheduled',
    });
  });

  it('normalizes backend status "scheduled" to "pending"', async () => {
    queueResponses({
      body: {
        posts: [
          {
            id: 'sp1',
            content: 'hi',
            scheduledFor: '2026-11-01T15:00:00.000Z',
            status: 'scheduled',
            accountId: 'acc-1',
            channelType: 'bluesky',
            createdAt: '2026-10-01T00:00:00.000Z',
          },
        ],
      },
    });
    const posts = await apiService.getScheduledPosts('acc-1');
    expect(posts[0].status).toBe('pending');
    expect(posts[0].platform).toBe('bluesky');
  });

  it('schedulePost sends an id and a media array', async () => {
    queueResponses({
      body: {
        count: 1,
        posts: [{ id: 'x', content: 'hi', channelType: 'threads', scheduledFor: '2026-11-01T15:00:00.000Z', status: 'scheduled' }],
      },
    });

    const post = await apiService.schedulePost('acc-1', 'hi', '2026-11-01T15:00:00.000Z', 'threads', 'https://img/1.jpg');

    const body = JSON.parse(calledInit().body as string) as { posts: Array<Record<string, unknown>> };
    expect(typeof body.posts[0].id).toBe('string');
    expect(body.posts[0].media).toEqual([{ url: 'https://img/1.jpg', type: 'image' }]);
    expect(post.status).toBe('pending');
  });
});

describe('AI', () => {
  it('generatePost returns the generated text and usage metadata', async () => {
    queueResponses({
      body: {
        post: 'Generated!',
        metadata: { postsRemaining: 4, contentLimit: 5, billingPeriodEnd: null, isFreeTier: true },
      },
    });

    const result = await apiService.generatePost({ accountId: 'a1', platform: 'bluesky', prompt: 'coffee' });

    expect(calledUrl()).toContain('/ai/generate-single-post');
    const body = JSON.parse(calledInit().body as string) as Record<string, unknown>;
    expect(body).toMatchObject({ accountId: 'a1', platform: 'bluesky', prompt: 'coffee' });
    expect(result).toEqual({
      text: 'Generated!',
      postsRemaining: 4,
      contentLimit: 5,
      isFreeTier: true,
      billingPeriodEnd: null,
    });
  });
});

describe('getBestTimes', () => {
  it('normalizes predictions into slots with labels and next occurrences', async () => {
    queueResponses({
      body: {
        success: true,
        predictions: [
          { hour: 19, dayOfWeek: 2, predictedEngagement: 42, confidence: 0.8, basedOnPosts: 12 },
        ],
        nextBestSlot: { hour: 19, dayOfWeek: 2, predictedEngagement: 42, confidence: 0.8, basedOnPosts: 12 },
        basedOnPosts: 30,
        dataQuality: 'good',
      },
    });

    const result = await apiService.getBestTimes('acc-1', { topN: 3, daysBack: 60 });

    expect(calledUrl()).toContain('/predictions/best-times/acc-1?');
    expect(calledUrl()).toContain('topN=3');
    expect(calledUrl()).toContain('daysBack=60');
    expect(result.slots).toHaveLength(1);
    expect(result.slots[0].score).toBe(42);
    expect(result.slots[0].nextOccurrence).toBeInstanceOf(Date);
    expect(result.slots[0].nextOccurrence.getTime()).toBeGreaterThan(Date.now());
    expect(result.slots[0].label).toMatch(/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2} (AM|PM)$/);
    expect(result.nextBestSlot?.hour).toBe(19);
    expect(result.dataQuality).toBe('good');
  });
});

describe('normalizeAccount', () => {
  it('normalizes backend account fields', () => {
    const account = normalizeAccount({
      accountId: 'acc-123',
      handle: 'testuser',
      status: 'active',
      avatarUrl: 'https://example.com/avatar.jpg',
      needsReauth: true,
    });
    expect(account).toMatchObject({
      id: 'acc-123',
      username: 'testuser',
      platform: 'threads',
      status: 'active',
      profilePictureUrl: 'https://example.com/avatar.jpg',
      followersCount: 0,
      needsReauth: true,
    });
  });
});

describe('getEffectiveUserId', () => {
  afterEach(async () => {
    await AsyncStorage.removeItem('impersonation');
  });

  it('returns the signed-in uid when not impersonating', async () => {
    expect(await apiService.getEffectiveUserId('admin-uid')).toBe('admin-uid');
  });

  it('returns the impersonated user id during impersonation', async () => {
    await AsyncStorage.setItem('impersonation', JSON.stringify({ sessionId: 's1', targetUserId: 'target-uid' }));
    expect(await apiService.getEffectiveUserId('admin-uid')).toBe('target-uid');
  });

  it('returns null when impersonating without a known target id', async () => {
    await AsyncStorage.setItem('impersonation', JSON.stringify({ sessionId: 's1' }));
    expect(await apiService.getEffectiveUserId('admin-uid')).toBeNull();
  });
});
