import { FacebookAPIClient } from '../clients/facebookClient';

global.fetch = jest.fn();
const mockFetch = fetch as jest.MockedFunction<typeof fetch>;

const ok = (body: unknown): Response =>
  ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }) as Response;

const fail = (status: number, body: unknown = ''): Response =>
  ({ ok: false, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) }) as Response;

const urlOf = (callIndex: number): string => String(mockFetch.mock.calls[callIndex][0]);
const jsonBodyOf = (callIndex: number): Record<string, unknown> =>
  JSON.parse((mockFetch.mock.calls[callIndex][1] as { body: string }).body);

describe('FacebookAPIClient', () => {
  let client: FacebookAPIClient;

  beforeEach(() => {
    client = new FacebookAPIClient();
    mockFetch.mockReset();
  });

  describe('error classification', () => {
    it.each([
      [401, 'Unauthorized', 'FACEBOOK_TOKEN_EXPIRED'],
      [400, { error: { code: 190, message: 'Error validating access token' } }, 'FACEBOOK_TOKEN_EXPIRED'],
      [403, { error: { message: 'Permission denied' } }, 'FACEBOOK_INSUFFICIENT_PERMISSIONS'],
      [429, 'Too many requests', 'FACEBOOK_RATE_LIMITED'],
      [500, 'Internal server error', 'Facebook API request failed: 500'],
    ])('maps HTTP %s to %s', async (status: number, body: unknown, expected: string) => {
      mockFetch.mockResolvedValueOnce(fail(status, body));

      await expect(client.getMe('token')).rejects.toThrow(expected);
    });
  });

  describe('getUserPages', () => {
    it('maps page data (including page tokens) and follows pagination', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({
          data: [{
            id: 'page123',
            name: 'My Page',
            access_token: 'page-token-123',
            category: 'Business',
            tasks: ['MANAGE'],
            picture: { data: { url: 'https://example.com/pic.jpg' } },
          }],
          paging: { next: 'https://graph.facebook.com/v21.0/me/accounts?after=abc' },
        }))
        .mockResolvedValueOnce(ok({ data: [{ id: 'page456', name: 'Second', access_token: 'page-token-456' }] }));

      const result = await client.getUserPages('user-token');

      expect(urlOf(0)).toContain('/v21.0/me/accounts?');
      expect(urlOf(0)).toContain('access_token=user-token');
      expect(urlOf(1)).toBe('https://graph.facebook.com/v21.0/me/accounts?after=abc');
      expect(result).toEqual([
        { id: 'page123', name: 'My Page', accessToken: 'page-token-123', category: 'Business', tasks: ['MANAGE'], pictureUrl: 'https://example.com/pic.jpg' },
        { id: 'page456', name: 'Second', accessToken: 'page-token-456', category: undefined, tasks: undefined, pictureUrl: undefined },
      ]);
    });
  });

  describe('getUserBusinessPages', () => {
    it('collects owned + client pages across businesses, deduped, tolerating per-business failures', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({ data: [{ id: 'b1', name: 'Biz 1' }, { id: 'b2', name: 'Biz 2' }] }))
        .mockResolvedValueOnce(ok({ data: [{ id: 'p1', name: 'P1', access_token: 't1' }] }))   // b1 owned
        .mockResolvedValueOnce(ok({ data: [{ id: 'p1', name: 'P1', access_token: 't1' }] }))   // b1 client (dup)
        .mockResolvedValueOnce(fail(403))                                                       // b2 owned fails
        .mockResolvedValueOnce(ok({ data: [{ id: 'p2', name: 'P2', access_token: 't2' }] }));  // b2 client

      const result = await client.getUserBusinessPages('user-token');

      expect(result.map((p) => p.id)).toEqual(['p1', 'p2']);
      expect(urlOf(1)).toContain('/b1/owned_pages');
      expect(urlOf(2)).toContain('/b1/client_pages');
    });

    it('returns [] instead of throwing when businesses cannot be listed', async () => {
      mockFetch.mockResolvedValueOnce(fail(403));

      await expect(client.getUserBusinessPages('user-token')).resolves.toEqual([]);
    });
  });

  describe('exchangeForLongLivedToken', () => {
    it('sends the fb_exchange_token grant with app credentials', async () => {
      mockFetch.mockResolvedValueOnce(ok({ access_token: 'long-lived-token', expires_in: 1000 }));

      const result = await client.exchangeForLongLivedToken('short-token', 'app-id', 'app-secret');

      const params = new URL(urlOf(0)).searchParams;
      expect(params.get('grant_type')).toBe('fb_exchange_token');
      expect(params.get('client_id')).toBe('app-id');
      expect(params.get('client_secret')).toBe('app-secret');
      expect(params.get('fb_exchange_token')).toBe('short-token');
      expect(result).toEqual({ accessToken: 'long-lived-token', expiresIn: 1000 });
    });

    it('defaults expiry to 60 days when Facebook omits it', async () => {
      mockFetch.mockResolvedValueOnce(ok({ access_token: 'token' }));

      expect((await client.exchangeForLongLivedToken('t', 'a', 's')).expiresIn).toBe(60 * 24 * 60 * 60);
    });
  });

  describe('publishing', () => {
    it('publishPost posts message + link to the page feed with the page token', async () => {
      mockFetch.mockResolvedValueOnce(ok({ id: 'post-123' }));

      const result = await client.publishPost('page-id', 'page-token', 'Hello', { link: 'https://example.com' });

      expect(result).toEqual({ postId: 'post-123' });
      expect(urlOf(0)).toBe('https://graph.facebook.com/v21.0/page-id/feed');
      expect(jsonBodyOf(0)).toEqual({ message: 'Hello', access_token: 'page-token', link: 'https://example.com' });
    });

    it('publishPost marks scheduled posts as unpublished', async () => {
      mockFetch.mockResolvedValueOnce(ok({ id: 'post-789' }));

      await client.publishPost('page-id', 'page-token', 'Future', { scheduledPublishTime: 1700000000 });

      expect(jsonBodyOf(0)).toMatchObject({ scheduled_publish_time: 1700000000, published: false });
    });

    it('publishPhoto posts the image url and caption to /photos', async () => {
      mockFetch.mockResolvedValueOnce(ok({ id: 'photo-123' }));

      const result = await client.publishPhoto('page-id', 'page-token', 'https://example.com/a.jpg', 'Caption');

      expect(result).toEqual({ postId: 'photo-123' });
      expect(urlOf(0)).toBe('https://graph.facebook.com/v21.0/page-id/photos');
      expect(jsonBodyOf(0)).toEqual({ url: 'https://example.com/a.jpg', access_token: 'page-token', caption: 'Caption' });
    });

    it('publishVideo posts file_url and metadata to /videos', async () => {
      mockFetch.mockResolvedValueOnce(ok({ id: 'video-123' }));

      const result = await client.publishVideo('page-id', 'page-token', 'https://example.com/v.mp4', { description: 'Desc' });

      expect(result).toEqual({ videoId: 'video-123' });
      expect(urlOf(0)).toBe('https://graph.facebook.com/v21.0/page-id/videos');
      expect(jsonBodyOf(0)).toEqual({ file_url: 'https://example.com/v.mp4', access_token: 'page-token', description: 'Desc' });
    });

    it.each([
      ['publishPost', 'FACEBOOK_PUBLISH_FAILED:403'],
      ['publishPhoto', 'FACEBOOK_PHOTO_PUBLISH_FAILED:403'],
      ['publishVideo', 'FACEBOOK_VIDEO_PUBLISH_FAILED:403'],
    ])('%s throws a status-tagged error on failure', async (method: string, expected: string) => {
      mockFetch.mockResolvedValueOnce(fail(403, 'nope'));
      const publish = (client as unknown as Record<string, (...args: string[]) => Promise<unknown>>)[method].bind(client);

      await expect(publish('page-id', 'page-token', 'x')).rejects.toThrow(expected);
    });
  });

  describe('analytics', () => {
    it('getPagePosts merges per-post engagement into each post', async () => {
      mockFetch.mockImplementation(async (input: RequestInfo | URL): Promise<Response> => {
        const url = String(input);
        if (url.includes('/page-id/posts')) {
          return ok({
            data: [
              { id: 'post-1', message: 'First', created_time: '2024-01-15T12:00:00+0000', permalink_url: 'https://fb/1', full_picture: 'pic' },
              { id: 'post-2', message: 'Second', created_time: '2024-01-14T10:00:00+0000' },
            ],
          });
        }
        if (url.includes('/post-1?')) {
          return ok({ likes: { summary: { total_count: 50 } }, comments: { summary: { total_count: 10 } }, shares: { count: 5 } });
        }
        return ok({ likes: { summary: { total_count: 25 } } });
      });

      const result = await client.getPagePosts('page-id', 'page-token', 10);

      expect(result[0]).toEqual({
        id: 'post-1',
        message: 'First',
        createdTime: '2024-01-15T12:00:00+0000',
        permalink: 'https://fb/1',
        fullPicture: 'pic',
        type: 'status',
        shares: { count: 5 },
        reactions: { summary: { total_count: 50 } },
        comments: { summary: { total_count: 10 } },
      });
      expect(result[1]).toMatchObject({
        id: 'post-2',
        shares: { count: 0 },
        reactions: { summary: { total_count: 25 } },
        comments: { summary: { total_count: 0 } },
      });
    });

    it('getPageInsights maps metric name -> first value', async () => {
      mockFetch.mockResolvedValueOnce(ok({
        data: [
          { name: 'page_fans', values: [{ value: 1000 }] },
          { name: 'page_impressions', values: [] },
        ],
      }));

      const result = await client.getPageInsights('page-id', 'page-token', ['page_fans', 'page_impressions'], 'week');

      expect(urlOf(0)).toContain('metric=page_fans,page_impressions&period=week');
      expect(result).toEqual({ page_fans: 1000, page_impressions: 0 });
    });

    it('getPageFollowers reads followers_count', async () => {
      mockFetch.mockResolvedValueOnce(ok({ followers_count: 321 }));

      expect(await client.getPageFollowers('page-id', 'page-token')).toBe(321);
    });

    it('getPageFollowers throws instead of reporting 0 when the API fails', async () => {
      mockFetch.mockResolvedValueOnce(fail(500, 'boom'));

      await expect(client.getPageFollowers('page-id', 'page-token')).rejects.toThrow('Facebook API request failed: 500');
    });

    it('getPageFollowers throws when followers_count is missing from the response', async () => {
      mockFetch.mockResolvedValueOnce(ok({ id: 'page-id' }));

      await expect(client.getPageFollowers('page-id', 'page-token')).rejects.toThrow('FACEBOOK_FOLLOWERS_UNAVAILABLE');
    });

    it('getPostEngagement returns null instead of zeros when the API fails', async () => {
      mockFetch.mockResolvedValueOnce(fail(500, 'boom'));

      await expect(client.getPostEngagement('post-1', 'page-token')).resolves.toBeNull();
    });

    it('getPagePosts leaves engagement unset (not 0) for posts whose engagement call failed', async () => {
      mockFetch.mockImplementation(async (input: RequestInfo | URL): Promise<Response> => {
        const url = String(input);
        if (url.includes('/page-id/posts')) {
          return ok({ data: [{ id: 'post-1', message: 'First', created_time: '2024-01-15T12:00:00+0000' }] });
        }
        return fail(500, 'boom');
      });

      const result = await client.getPagePosts('page-id', 'page-token', 10);

      expect(result[0].reactions).toBeUndefined();
      expect(result[0].comments).toBeUndefined();
      expect(result[0].shares).toBeUndefined();
    });
  });

  describe('token introspection', () => {
    it('debugToken converts expires_at (seconds) to a Date', async () => {
      mockFetch.mockResolvedValueOnce(ok({
        data: { is_valid: true, expires_at: 1705334400, scopes: ['pages_manage_posts'], user_id: 'u', app_id: 'a' },
      }));

      const result = await client.debugToken('input-token', 'app-token');

      expect(result).toEqual({
        isValid: true,
        expiresAt: new Date(1705334400 * 1000),
        scopes: ['pages_manage_posts'],
        userId: 'u',
        appId: 'a',
      });
    });

    it('getGrantedPermissions returns only granted permissions', async () => {
      mockFetch.mockResolvedValueOnce(ok({
        data: [
          { permission: 'pages_show_list', status: 'granted' },
          { permission: 'pages_manage_posts', status: 'declined' },
        ],
      }));

      expect(await client.getGrantedPermissions('token')).toEqual(['pages_show_list']);
    });
  });
});
