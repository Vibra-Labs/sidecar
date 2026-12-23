import { ThreadsAPIClient } from '../clients/threadsClient';

global.fetch = jest.fn();
const mockFetch = fetch as jest.MockedFunction<typeof fetch>;

const ok = (body: unknown): Response =>
  ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }) as Response;

const fail = (status: number, body: unknown = ''): Response =>
  ({
    ok: false,
    status,
    statusText: 'err',
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  }) as Response;

const bodyOf = (callIndex: number): URLSearchParams =>
  mockFetch.mock.calls[callIndex][1]?.body as URLSearchParams;

const urlOf = (callIndex: number): string => String(mockFetch.mock.calls[callIndex][0]);

describe('ThreadsAPIClient', () => {
  let client: ThreadsAPIClient;

  beforeEach(() => {
    client = new ThreadsAPIClient();
    jest.clearAllMocks();
    mockFetch.mockReset();
    // Skip the real propagation/poll delays
    jest.spyOn(global, 'setTimeout').mockImplementation(((cb: () => void) => {
      cb();
      return 0;
    }) as unknown as typeof setTimeout);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('error classification', () => {
    it.each([
      [401, 'Invalid token', 'THREADS_TOKEN_EXPIRED'],
      [400, { error: { code: 190, message: 'Session has expired' } }, 'THREADS_TOKEN_EXPIRED'],
      [403, 'Forbidden', 'THREADS_INSUFFICIENT_PERMISSIONS'],
      [429, 'Rate limit exceeded', 'THREADS_RATE_LIMITED'],
      [500, 'boom', 'Threads API request failed: 500 boom'],
    ])('maps HTTP %s to %s', async (status: number, body: unknown, expected: string) => {
      mockFetch.mockResolvedValueOnce(fail(status, body));

      await expect(client.getMe('token')).rejects.toThrow(expected);
    });
  });

  describe('getMe', () => {
    it('requests the profile with the token and maps the response', async () => {
      mockFetch.mockResolvedValueOnce(ok({
        id: 'threads123',
        username: 'testuser',
        name: 'Test User',
        threads_profile_picture_url: 'https://example.com/avatar.jpg',
      }));

      const result = await client.getMe('access-token');

      expect(result).toEqual({
        threadsUserId: 'threads123',
        handle: 'testuser',
        displayName: 'Test User',
        avatarUrl: 'https://example.com/avatar.jpg',
      });
      expect(urlOf(0)).toBe(
        'https://graph.threads.net/v1.0/me?fields=id,username,name,threads_profile_picture_url&access_token=access-token'
      );
    });

    it('falls back to username when name is missing', async () => {
      mockFetch.mockResolvedValueOnce(ok({ id: 't1', username: 'handle' }));

      expect((await client.getMe('token')).displayName).toBe('handle');
    });

    it('rejects a response without id/username', async () => {
      mockFetch.mockResolvedValueOnce(ok({ name: 'No Id' }));

      await expect(client.getMe('token')).rejects.toThrow('THREADS_INVALID_USER_RESPONSE');
    });

    it('rejects a missing token without calling the API', async () => {
      await expect(client.getMe('')).rejects.toThrow('THREADS_MISSING_TOKEN');
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('getRecentPosts', () => {
    it('drops posts older than sinceIso and attaches parsed insights', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({
          data: [
            { id: 'old', text: 'Old', permalink: 'p0', timestamp: '2022-01-01T00:00:00Z', media_type: 'TEXT' },
            { id: 'new', text: 'New', permalink: 'p1', timestamp: '2023-01-02T00:00:00Z', media_type: 'IMAGE', media_url: 'm' },
          ],
        }))
        .mockResolvedValueOnce(ok({
          data: [
            { name: 'views', values: [{ value: 150 }] },
            { name: 'likes', values: [{ value: 25 }] },
            { name: 'replies', values: [{ value: 5 }] },
            { name: 'reposts', values: [{ value: 2 }] },
            { name: 'quotes', values: [{ value: 1 }] },
          ],
        }));

      const result = await client.getRecentPosts('access-token', '2023-01-01T00:00:00Z', 10);

      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({
        id: 'new',
        mediaType: 'IMAGE',
        mediaUrl: 'm',
        metrics: { views: 150, likes: 25, replies: 5, reposts: 2, quotes: 1 },
      });
      expect(urlOf(0)).toContain('limit=10');
      expect(urlOf(1)).toBe(
        'https://graph.threads.net/v1.0/new/insights?metric=views,likes,replies,reposts,quotes&access_token=access-token'
      );
    });

    it('keeps the post with zeroed metrics when insights fail (sync must not lose posts)', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({ data: [{ id: 'p1', permalink: 'x', timestamp: '2023-01-02T00:00:00Z' }] }))
        .mockResolvedValueOnce(fail(403));

      const result = await client.getRecentPosts('token', '2023-01-01T00:00:00Z');

      expect(result).toHaveLength(1);
      expect(result[0].metrics).toEqual({ views: 0, likes: 0, replies: 0, reposts: 0, quotes: 0 });
    });
  });

  describe('getPostInsights', () => {
    it('maps a "does not have permission" API error to INSIGHTS_PERMISSION_DENIED', async () => {
      mockFetch.mockResolvedValueOnce(fail(400, { error: { message: 'Application does not have permission' } }));

      await expect(client.getPostInsights('token', 'post1')).rejects.toThrow('INSIGHTS_PERMISSION_DENIED');
    });
  });

  describe('getFollowersCount', () => {
    it('reads followers_count from the threads_insights endpoint', async () => {
      mockFetch.mockResolvedValueOnce(ok({
        data: [{ name: 'followers_count', period: 'day', total_value: { value: 1234 } }],
      }));

      const result = await client.getFollowersCount('access-token', 'threads123');

      expect(result).toBe(1234);
      expect(urlOf(0)).toBe(
        'https://graph.threads.net/v1.0/threads123/threads_insights?metric=followers_count&access_token=access-token'
      );
    });

    it.each([
      ['string value', [{ name: 'followers_count', total_value: { value: '42' } }], 42],
      ['zero', [{ name: 'followers_count', total_value: { value: 0 } }], 0],
    ])('parses %s', async (_label: string, data: unknown[], expected: number) => {
      mockFetch.mockResolvedValueOnce(ok({ data }));

      expect(await client.getFollowersCount('token', 'u1')).toBe(expected);
    });

    it.each([
      ['metric missing', []],
      ['null value', [{ name: 'followers_count', total_value: { value: null } }]],
      ['negative value', [{ name: 'followers_count', total_value: { value: -5 } }]],
    ])('throws instead of reporting 0 followers when %s', async (_label: string, data: unknown[]) => {
      mockFetch.mockResolvedValueOnce(ok({ data }));

      await expect(client.getFollowersCount('token', 'u1')).rejects.toThrow('THREADS_FOLLOWERS_UNAVAILABLE');
    });

    it('propagates API errors instead of reporting 0 followers', async () => {
      mockFetch.mockResolvedValueOnce(fail(401));

      await expect(client.getFollowersCount('token', 'u1')).rejects.toThrow('THREADS_TOKEN_EXPIRED');
    });
  });

  describe('publishText', () => {
    it('rejects empty/whitespace text without calling the API', async () => {
      await expect(client.publishText('token', 'u1', '   ')).rejects.toThrow('EMPTY_CONTENT');
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('creates a TEXT container then publishes that creation id', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({ id: 'creation-1' }))
        .mockResolvedValueOnce(ok({ id: 'post-1' }));

      const result = await client.publishText('token', 'u1', 'Hello');

      expect(result).toEqual({ postId: 'post-1' });
      expect(urlOf(0)).toBe('https://graph.threads.net/v1.0/u1/threads');
      expect(bodyOf(0).get('media_type')).toBe('TEXT');
      expect(bodyOf(0).get('text')).toBe('Hello');
      expect(bodyOf(0).get('access_token')).toBe('token');
      expect(urlOf(1)).toBe('https://graph.threads.net/v1.0/u1/threads_publish');
      expect(bodyOf(1).get('creation_id')).toBe('creation-1');
    });

    it('retries publish once after a 400 (container propagation delay)', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({ id: 'creation-1' }))
        .mockResolvedValueOnce(fail(400, { error: { message: 'Media Not Found', code: 24 } }))
        .mockResolvedValueOnce(ok({ id: 'post-1' }));

      expect(await client.publishText('token', 'u1', 'Hello')).toEqual({ postId: 'post-1' });
      expect(mockFetch).toHaveBeenCalledTimes(3);
    });

    it('does not retry a non-400 publish failure', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({ id: 'creation-1' }))
        .mockResolvedValueOnce(fail(500, 'server'));

      await expect(client.publishText('token', 'u1', 'Hello')).rejects.toThrow('THREADS_PUBLISH_FAILED:500');
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });
  });

  describe('publishImage', () => {
    it('polls the container until FINISHED before publishing', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({ id: 'c1' }))                    // create container
        .mockResolvedValueOnce(ok({ status: 'IN_PROGRESS' }))       // poll
        .mockResolvedValueOnce(ok({ status: 'FINISHED' }))          // poll
        .mockResolvedValueOnce(ok({ id: 'post-1' }));               // publish

      const result = await client.publishImage('token', 'u1', 'https://img/1.jpg', 'caption');

      expect(result).toEqual({ postId: 'post-1' });
      expect(bodyOf(0).get('media_type')).toBe('IMAGE');
      expect(bodyOf(0).get('image_url')).toBe('https://img/1.jpg');
      expect(bodyOf(0).get('text')).toBe('caption');
      expect(bodyOf(0).get('is_carousel_item')).toBeNull();
      expect(urlOf(1)).toContain('/v1.0/c1?fields=status,error_message');
      expect(bodyOf(3).get('creation_id')).toBe('c1');
    });

    it.each([
      [{ status: 'ERROR', error_message: 'bad image' }, 'THREADS_CONTAINER_ERROR: bad image'],
      [{ status: 'EXPIRED' }, 'THREADS_CONTAINER_EXPIRED'],
    ])('aborts without publishing when the container is %o', async (status: object, expected: string) => {
      mockFetch
        .mockResolvedValueOnce(ok({ id: 'c1' }))
        .mockResolvedValueOnce(ok(status));

      await expect(client.publishImage('token', 'u1', 'https://img/1.jpg')).rejects.toThrow(expected);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('retries publish on a "resource not found" propagation error', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({ id: 'c1' }))
        .mockResolvedValueOnce(ok({ status: 'FINISHED' }))
        .mockResolvedValueOnce(fail(400, { error: { message: 'cannot be found', code: 24, error_subcode: 4279009 } }))
        .mockResolvedValueOnce(ok({ id: 'post-1' }));

      expect(await client.publishImage('token', 'u1', 'https://img/1.jpg')).toEqual({ postId: 'post-1' });
    });

    it('does not retry other publish errors', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({ id: 'c1' }))
        .mockResolvedValueOnce(ok({ status: 'FINISHED' }))
        .mockResolvedValueOnce(fail(400, { error: { message: 'Invalid parameter', code: 100 } }));

      await expect(client.publishImage('token', 'u1', 'https://img/1.jpg')).rejects.toThrow('THREADS_PUBLISH_FAILED:400');
      expect(mockFetch).toHaveBeenCalledTimes(3);
    });
  });

  describe('publishCarousel', () => {
    it.each([
      [['a'], 'THREADS_CAROUSEL_MIN_IMAGES'],
      [Array.from({ length: 11 }, (_v: unknown, i: number) => `img${i}`), 'THREADS_CAROUSEL_MAX_IMAGES'],
    ])('rejects %#: wrong image count before calling the API', async (urls: string[], expected: string) => {
      await expect(client.publishCarousel('token', 'u1', urls)).rejects.toThrow(expected);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('creates carousel-item children, then a CAROUSEL container referencing them, then publishes', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({ id: 'child-1' }))
        .mockResolvedValueOnce(ok({ id: 'child-2' }))
        .mockResolvedValueOnce(ok({ status: 'FINISHED' }))
        .mockResolvedValueOnce(ok({ status: 'FINISHED' }))
        .mockResolvedValueOnce(ok({ id: 'carousel-1' }))
        .mockResolvedValueOnce(ok({ status: 'FINISHED' }))
        .mockResolvedValueOnce(ok({ id: 'post-1' }));

      const result = await client.publishCarousel('token', 'u1', ['https://a', 'https://b'], 'caption');

      expect(result).toEqual({ postId: 'post-1' });
      expect(bodyOf(0).get('is_carousel_item')).toBe('true');
      expect(bodyOf(0).get('text')).toBeNull(); // caption goes on the carousel, not children
      expect(bodyOf(4).get('media_type')).toBe('CAROUSEL');
      expect(bodyOf(4).get('children')).toBe(JSON.stringify(['child-1', 'child-2']));
      expect(bodyOf(4).get('text')).toBe('caption');
      expect(bodyOf(6).get('creation_id')).toBe('carousel-1');
    });
  });

  describe('searchPosts', () => {
    it('builds the keyword search query and maps results + cursor', async () => {
      mockFetch.mockResolvedValueOnce(ok({
        data: [{ id: 's1', permalink: 'p', timestamp: 't', username: 'bob', has_replies: true, is_quote_post: false, is_reply: false }],
        paging: { cursors: { after: 'next-cursor' } },
      }));

      const result = await client.searchPosts('token', ['ai', 'tools'], {
        limit: 5,
        cursor: 'cur',
        since: new Date('2024-01-01T00:00:00Z'),
      });

      const params = new URL(urlOf(0)).searchParams;
      expect(params.get('q')).toBe('ai tools');
      expect(params.get('limit')).toBe('5');
      expect(params.get('after')).toBe('cur');
      expect(params.get('since')).toBe('1704067200');
      expect(result).toEqual({
        posts: [{ id: 's1', text: '', permalink: 'p', timestamp: 't', mediaType: undefined, username: 'bob', hasReplies: true, isQuotePost: false, isReply: false }],
        nextCursor: 'next-cursor',
      });
    });
  });

  describe('publishReply', () => {
    it('creates a reply container targeting the original post and returns the permalink', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({ id: 'creation-1' }))
        .mockResolvedValueOnce(ok({ id: 'reply-1' }))
        .mockResolvedValueOnce(ok({ permalink: 'https://threads.net/reply-1' }));

      const result = await client.publishReply('token', 'u1', 'orig-1', 'Nice!');

      expect(bodyOf(0).get('reply_to_id')).toBe('orig-1');
      expect(bodyOf(0).get('text')).toBe('Nice!');
      expect(result).toEqual({ replyId: 'reply-1', permalink: 'https://threads.net/reply-1' });
    });
  });
});
