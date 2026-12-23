/**
 * Instagram Client Tests
 *
 * Covers validation (caption limits, SSRF guard on media URLs, carousel rules),
 * the container -> poll -> publish flows, insights mapping, error classification
 * and the token exchange/refresh flows.
 */

import { InstagramAPIClient } from '../clients/instagramClient';
import { INSTAGRAM_MEDIA_REQUIREMENTS } from '../types/instagram';

const mockFetch = jest.fn();
global.fetch = mockFetch;

interface MockInit {
  method?: string;
  headers?: Record<string, string>;
  body?: URLSearchParams;
}

const ok = (body: unknown): Response =>
  ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }) as Response;

const fail = (status: number, body: unknown = ''): Response =>
  ({ ok: false, status, statusText: 'err', text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) }) as Response;

const urlOf = (i: number): string => String(mockFetch.mock.calls[i][0]);
const initOf = (i: number): MockInit => mockFetch.mock.calls[i][1] as MockInit;
const bodyOf = (i: number): URLSearchParams => initOf(i).body as URLSearchParams;

const { maxLength, maxHashtags, maxMentions } = INSTAGRAM_MEDIA_REQUIREMENTS.caption;
const tokens = (prefix: string, count: number): string =>
  Array.from({ length: count }, (_v: unknown, i: number) => `${prefix}t${i}`).join(' ');

describe('InstagramAPIClient', () => {
  let client: InstagramAPIClient;

  beforeEach(() => {
    client = new InstagramAPIClient();
    mockFetch.mockReset();
    // Skip real delays/poll intervals
    jest.spyOn(global, 'setTimeout').mockImplementation(((cb: () => void) => {
      cb();
      return 0;
    }) as unknown as typeof setTimeout);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    client.cleanup();
  });

  describe('validateCaption', () => {
    it.each([
      ['max length', 'a'.repeat(maxLength), true],
      ['over max length', 'a'.repeat(maxLength + 1), false],
      ['max hashtags', tokens('#', maxHashtags), true],
      ['too many hashtags', tokens('#', maxHashtags + 1), false],
      ['max mentions', tokens('@', maxMentions), true],
      ['too many mentions', tokens('@', maxMentions + 1), false],
    ])('%s -> valid=%s', (_label: string, caption: string, expected: boolean) => {
      expect(client.validateCaption(caption).valid).toBe(expected);
    });
  });

  describe('validateMediaUrl (SSRF guard)', () => {
    it.each([
      'http://example.com/image.jpg',
      'https://localhost/image.jpg',
      'https://127.0.0.1/image.jpg',
      'https://10.0.0.1/image.jpg',
      'https://192.168.1.1/image.jpg',
      'https://172.16.0.1/image.jpg',
      'https://172.20.5.4/image.jpg',
      'https://172.31.255.255/image.jpg',
      'https://169.254.169.254/latest/meta-data',
      'https://0.0.0.0/image.jpg',
      'https://2130706433/image.jpg', // 127.0.0.1 as a decimal integer
      'https://[::1]/image.jpg',
      'https://[::]/image.jpg',
      'https://[fc00::1]/image.jpg',
      'https://[fd12:3456::1]/image.jpg',
      'https://[fe80::1]/image.jpg',
      'https://[::ffff:127.0.0.1]/image.jpg',
      'https://[::ffff:10.0.0.1]/image.jpg',
      'not-a-valid-url',
      '',
    ])('rejects %s', (url: string) => {
      expect(client.validateMediaUrl(url).valid).toBe(false);
    });

    it.each([
      'https://firebasestorage.googleapis.com/v0/b/bucket/o/image.jpg',
      'https://s3.amazonaws.com/bucket/image.jpg',
      'https://172.15.0.1/image.jpg',
      'https://172.32.0.1/image.jpg',
      'https://8.8.8.8/image.jpg',
      'https://[2606:4700::1111]/image.jpg',
    ])('accepts %s', (url: string) => {
      expect(client.validateMediaUrl(url)).toEqual({ valid: true });
    });
  });

  describe('validateCarouselItems', () => {
    const img = (n: number): { url: string; type: 'IMAGE' } => ({ url: `https://example.com/${n}.jpg`, type: 'IMAGE' });

    it('accepts mixed IMAGE/VIDEO items within limits', () => {
      const result = client.validateCarouselItems([img(1), { url: 'https://example.com/v.mp4', type: 'VIDEO' }]);
      expect(result).toEqual({ valid: true, errors: [] });
    });

    it.each([
      ['a single item', [img(1)]],
      ['more than the max', Array.from({ length: INSTAGRAM_MEDIA_REQUIREMENTS.carousel.maxItems + 1 }, (_v: unknown, i: number) => img(i))],
      ['an invalid type', [img(1), { url: 'https://example.com/2.jpg', type: 'GIF' as 'IMAGE' }]],
      ['a missing url', [img(1), { url: '', type: 'IMAGE' as const }]],
      ['a private url', [img(1), { url: 'https://10.0.0.1/x.jpg', type: 'IMAGE' as const }]],
    ])('rejects %s', (_label: string, items: Array<{ url: string; type: 'IMAGE' | 'VIDEO' }>) => {
      expect(client.validateCarouselItems(items).valid).toBe(false);
    });
  });

  describe('API requests', () => {
    it('sends the token as a Bearer header, never in the URL', async () => {
      mockFetch.mockResolvedValueOnce(ok({ id: 'ig1', username: 'brand' }));

      await client.getUserProfile('secret-token');

      expect(urlOf(0)).not.toContain('secret-token');
      expect(initOf(0).headers?.Authorization).toBe('Bearer secret-token');
    });

    it.each([
      [401, 'Unauthorized', 'INSTAGRAM_TOKEN_EXPIRED'],
      [400, { error: { code: 190, message: 'expired' } }, 'INSTAGRAM_TOKEN_EXPIRED'],
      [403, 'Forbidden', 'INSTAGRAM_INSUFFICIENT_PERMISSIONS'],
      [429, 'Slow down', 'INSTAGRAM_RATE_LIMITED'],
      [500, 'boom', 'Instagram API request failed: 500'],
    ])('maps HTTP %s to %s', async (status: number, body: unknown, expected: string) => {
      mockFetch.mockResolvedValueOnce(fail(status, body));

      await expect(client.getUserProfile('token')).rejects.toThrow(expected);
    });
  });

  describe('createVideoContainer', () => {
    it('creates a Reels container shared to feed with caption and cover', async () => {
      mockFetch.mockResolvedValueOnce(ok({ id: 'reel_container' }));

      const id = await client.createVideoContainer(
        'token', 'user_123', 'https://example.com/v.mp4', 'Caption', false, true, 'https://example.com/cover.jpg'
      );

      expect(id).toBe('reel_container');
      expect(urlOf(0)).toBe('https://graph.instagram.com/user_123/media');
      expect(initOf(0).headers?.Authorization).toBe('Bearer token');
      const body = bodyOf(0);
      expect(body.get('media_type')).toBe('REELS');
      expect(body.get('share_to_feed')).toBe('true');
      expect(body.get('caption')).toBe('Caption');
      expect(body.get('cover_url')).toBe('https://example.com/cover.jpg');
    });

    it('marks carousel items and omits the caption', async () => {
      mockFetch.mockResolvedValueOnce(ok({ id: 'child' }));

      await client.createVideoContainer('token', 'user_123', 'https://example.com/v.mp4', 'ignored', true);

      expect(bodyOf(0).get('media_type')).toBe('VIDEO');
      expect(bodyOf(0).get('is_carousel_item')).toBe('true');
      expect(bodyOf(0).has('caption')).toBe(false);
    });

    it.each([
      ['an http URL', 'http://example.com/v.mp4', 'ok', 'INSTAGRAM_INVALID_VIDEO_URL'],
      ['an over-long caption', 'https://example.com/v.mp4', 'a'.repeat(maxLength + 1), 'INSTAGRAM_INVALID_CAPTION'],
    ])('rejects %s without calling the API', async (_label: string, url: string, caption: string, expected: string) => {
      await expect(client.createVideoContainer('token', 'user_123', url, caption)).rejects.toThrow(expected);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('throws when the API returns no container id', async () => {
      mockFetch.mockResolvedValueOnce(ok({}));

      await expect(client.createVideoContainer('token', 'u', 'https://example.com/v.mp4')).rejects.toThrow('INSTAGRAM_CREATE_VIDEO_NO_ID');
    });
  });

  describe('waitForContainerReady', () => {
    it('polls until the container is FINISHED', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({ status: 'IN_PROGRESS' }))
        .mockResolvedValueOnce(ok({ status: 'FINISHED', status_code: 'OK' }));

      const result = await client.waitForContainerReady('token', 'c1', 5000, 10);

      expect(result).toEqual({ id: 'c1', status: 'FINISHED', statusCode: 'OK' });
      expect(urlOf(0)).toBe('https://graph.instagram.com/c1?fields=status,status_code');
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it.each([
      ['ERROR', 'INSTAGRAM_CONTAINER_ERROR: INVALID_FORMAT'],
      ['EXPIRED', 'INSTAGRAM_CONTAINER_EXPIRED'],
    ])('fails fast on %s', async (status: string, expected: string) => {
      mockFetch.mockResolvedValueOnce(ok({ status, status_code: 'INVALID_FORMAT' }));

      await expect(client.waitForContainerReady('token', 'c1', 5000, 10)).rejects.toThrow(expected);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('times out when processing exceeds maxWaitMs', async () => {
      const now = jest.spyOn(Date, 'now');
      now.mockReturnValueOnce(0).mockReturnValueOnce(0).mockReturnValue(10_000);
      mockFetch.mockResolvedValue(ok({ status: 'IN_PROGRESS' }));

      await expect(client.waitForContainerReady('token', 'c1', 5000, 10)).rejects.toThrow('INSTAGRAM_CONTAINER_TIMEOUT');
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('stops polling when cancelled', async () => {
      jest.restoreAllMocks(); // real timers for this one
      mockFetch.mockResolvedValue(ok({ status: 'IN_PROGRESS' }));

      const promise = client.waitForContainerReady('token', 'c1', 60000, 1000);
      await new Promise((resolve) => setImmediate(resolve));
      client.cancelPolling('c1');

      await expect(promise).rejects.toThrow('INSTAGRAM_POLLING_CANCELLED');
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('publishing flows', () => {
    it('publishImage: creates container, publishes it, and returns the permalink', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({ id: 'container_1' }))
        .mockResolvedValueOnce(ok({ id: 'post_1' }))
        .mockResolvedValueOnce(ok({ permalink: 'https://instagram.com/p/post_1' }));

      const result = await client.publishImage('token', 'user_123', 'https://example.com/a.jpg', 'Caption');

      expect(result).toEqual({ success: true, postId: 'post_1', permalink: 'https://instagram.com/p/post_1' });
      expect(bodyOf(0).get('image_url')).toBe('https://example.com/a.jpg');
      expect(bodyOf(0).get('caption')).toBe('Caption');
      expect(urlOf(1)).toBe('https://graph.instagram.com/user_123/media_publish');
      expect(bodyOf(1).get('creation_id')).toBe('container_1');
    });

    it('publishImage: still succeeds when the permalink lookup fails', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({ id: 'container_1' }))
        .mockResolvedValueOnce(ok({ id: 'post_1' }))
        .mockResolvedValueOnce(fail(500));

      expect(await client.publishImage('token', 'u', 'https://example.com/a.jpg')).toEqual({
        success: true, postId: 'post_1', permalink: undefined,
      });
    });

    it('publishImage: returns a failure result when publishing fails', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({ id: 'container_1' }))
        .mockResolvedValueOnce(fail(400, { error: { message: 'bad' } }));

      expect(await client.publishImage('token', 'u', 'https://example.com/a.jpg')).toEqual({
        success: false, error: 'INSTAGRAM_PUBLISH_FAILED:400',
      });
    });

    it('publishVideo: waits for processing before publishing', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({ id: 'container_1' }))
        .mockResolvedValueOnce(ok({ status: 'IN_PROGRESS' }))
        .mockResolvedValueOnce(ok({ status: 'FINISHED' }))
        .mockResolvedValueOnce(ok({ id: 'reel_1' }))
        .mockResolvedValueOnce(ok({ permalink: 'https://instagram.com/reel/reel_1' }));

      const result = await client.publishVideo('token', 'user_123', 'https://example.com/v.mp4', 'Caption', true);

      expect(result).toEqual({ success: true, postId: 'reel_1', permalink: 'https://instagram.com/reel/reel_1' });
      expect(bodyOf(0).get('media_type')).toBe('REELS');
      expect(bodyOf(3).get('creation_id')).toBe('container_1');
    });

    it('publishVideo: does not publish when processing errors', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({ id: 'container_1' }))
        .mockResolvedValueOnce(ok({ status: 'ERROR', status_code: 'PROCESSING_FAILED' }));

      const result = await client.publishVideo('token', 'u', 'https://example.com/v.mp4');

      expect(result).toEqual({ success: false, error: 'INSTAGRAM_CONTAINER_ERROR: PROCESSING_FAILED' });
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('publishCarousel: builds children in item order (video + image) and publishes the carousel', async () => {
      let videoPolls = 0;
      mockFetch.mockImplementation(async (input: string, init?: MockInit): Promise<Response> => {
        const body = init?.body;
        if (input.endsWith('/media') && body?.get('media_type') === 'CAROUSEL') return ok({ id: 'carousel_1' });
        if (input.endsWith('/media') && body?.has('video_url')) return ok({ id: 'video_child' });
        if (input.endsWith('/media') && body?.has('image_url')) return ok({ id: 'image_child' });
        if (input.includes('video_child?fields=status')) {
          videoPolls += 1;
          return ok({ status: videoPolls > 1 ? 'FINISHED' : 'IN_PROGRESS' });
        }
        if (input.includes('?fields=status')) return ok({ status: 'FINISHED' });
        if (input.endsWith('/media_publish')) return ok({ id: 'post_1' });
        if (input.includes('?fields=permalink')) return ok({ permalink: 'https://instagram.com/p/post_1' });
        throw new Error(`unexpected request ${input}`);
      });

      const result = await client.publishCarousel('token', 'user_123', [
        { url: 'https://example.com/v.mp4', type: 'VIDEO' },
        { url: 'https://example.com/a.jpg', type: 'IMAGE' },
      ], 'Caption');

      expect(result).toEqual({ success: true, postId: 'post_1', permalink: 'https://instagram.com/p/post_1' });

      const createBodies = mockFetch.mock.calls
        .filter(([url]: [string]) => url.endsWith('/media'))
        .map(([, init]: [string, MockInit]) => init.body as URLSearchParams);
      const children = createBodies.filter((b: URLSearchParams) => b.get('is_carousel_item') === 'true');
      expect(children).toHaveLength(2);
      children.forEach((b: URLSearchParams) => expect(b.has('caption')).toBe(false));

      const carousel = createBodies.find((b: URLSearchParams) => b.get('media_type') === 'CAROUSEL');
      expect(carousel?.get('children')).toBe('video_child,image_child');
      expect(carousel?.get('caption')).toBe('Caption');

      const publishCall = mockFetch.mock.calls.find(([url]: [string]) => url.endsWith('/media_publish'));
      expect((publishCall?.[1] as MockInit).body?.get('creation_id')).toBe('carousel_1');
    });

    it.each([
      ['too few items', [{ url: 'https://example.com/1.jpg', type: 'IMAGE' as const }], ''],
      ['an over-long caption', [
        { url: 'https://example.com/1.jpg', type: 'IMAGE' as const },
        { url: 'https://example.com/2.jpg', type: 'IMAGE' as const },
      ], 'a'.repeat(maxLength + 1)],
    ])('publishCarousel: rejects %s without calling the API', async (
      _label: string, items: Array<{ url: string; type: 'IMAGE' | 'VIDEO' }>, caption: string
    ) => {
      const result = await client.publishCarousel('token', 'u', items, caption);

      expect(result.success).toBe(false);
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('insights', () => {
    it('maps Instagram metrics onto channel metrics', async () => {
      mockFetch.mockResolvedValueOnce(ok({
        data: [
          { name: 'impressions', values: [{ value: 1000 }] },
          { name: 'reach', values: [{ value: 400 }] },
          { name: 'likes', values: [{ value: 80 }] },
          { name: 'comments', values: [{ value: 7 }] },
          { name: 'shares', values: [{ value: 3 }] },
        ],
      }));

      const metrics = await client.getPostInsights('token', 'post_1', 'IMAGE');

      expect(metrics).toEqual({ impressions: 1000, views: 400, likes: 80, replies: 7, reposts: 3 });
      expect(urlOf(0)).not.toContain('plays');
    });

    it('requests plays for videos and uses them as views when reach is missing', async () => {
      mockFetch.mockResolvedValueOnce(ok({ data: [{ name: 'plays', values: [{ value: 500 }] }] }));

      const metrics = await client.getPostInsights('token', 'post_1', 'REELS');

      expect(urlOf(0)).toContain('plays');
      expect(metrics.views).toBe(500);
    });

    it('maps OAuth/permission errors to INSTAGRAM_INSIGHTS_PERMISSION_DENIED', async () => {
      mockFetch.mockResolvedValueOnce(fail(400, { error: { type: 'OAuthException', message: 'does not have permission' } }));

      await expect(client.getPostInsights('token', 'post_1')).rejects.toThrow('INSTAGRAM_INSIGHTS_PERMISSION_DENIED');
    });

    it('getRecentPosts drops old posts and keeps posts with zeroed metrics when insights fail', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({
          data: [
            { id: 'new', caption: 'hi', media_type: 'IMAGE', permalink: 'p', timestamp: '2024-02-01T00:00:00Z' },
            { id: 'old', caption: 'old', media_type: 'IMAGE', permalink: 'p', timestamp: '2023-01-01T00:00:00Z' },
          ],
        }))
        .mockResolvedValueOnce(fail(500));

      const posts = await client.getRecentPosts({ type: 'oauth', accessToken: 'token' }, new Date('2024-01-01T00:00:00Z'));

      expect(posts).toHaveLength(1);
      expect(posts[0]).toMatchObject({ id: 'new', text: 'hi', metrics: { likes: 0, replies: 0, impressions: 0 } });
    });
  });

  describe('account connection & tokens', () => {
    it('exchangeCodeForToken exchanges the code then upgrades to a long-lived token', async () => {
      mockFetch
        .mockResolvedValueOnce(ok({ access_token: 'short', user_id: 12345 }))
        .mockResolvedValueOnce(ok({ access_token: 'long', expires_in: 5000 }));

      const result = await client.exchangeCodeForToken('the-code', 'https://app/cb', 'cid', 'csecret');

      expect(urlOf(0)).toBe('https://api.instagram.com/oauth/access_token');
      const form = bodyOf(0);
      expect(form.get('code')).toBe('the-code');
      expect(form.get('redirect_uri')).toBe('https://app/cb');
      expect(form.get('grant_type')).toBe('authorization_code');
      const longLived = new URL(urlOf(1));
      expect(longLived.searchParams.get('grant_type')).toBe('ig_exchange_token');
      expect(longLived.searchParams.get('access_token')).toBe('short');
      expect(result).toEqual({ accessToken: 'long', userId: '12345', expiresIn: 5000 });
    });

    it('exchangeCodeForToken rejects a response without user_id', async () => {
      mockFetch.mockResolvedValueOnce(ok({ access_token: 'short' }));

      await expect(client.exchangeCodeForToken('c', 'r', 'id', 's')).rejects.toThrow('INSTAGRAM_INVALID_TOKEN_RESPONSE');
    });

    it.each([
      [400, 'TOKEN_REFRESH_REQUIRES_REAUTH'],
      [401, 'TOKEN_REFRESH_REQUIRES_REAUTH'],
      [500, 'INSTAGRAM_TOKEN_REFRESH_FAILED'],
    ])('refreshLongLivedToken maps HTTP %s to %s', async (status: number, expected: string) => {
      mockFetch.mockResolvedValueOnce(fail(status, 'err'));

      await expect(client.refreshLongLivedToken('token')).rejects.toThrow(expected);
    });

    it('getAccessibleInstagramAccounts returns only pages with a linked IG account, with the page token', async () => {
      mockFetch.mockImplementation(async (input: string): Promise<Response> => {
        if (input.includes('/me/accounts')) {
          return ok({ data: [
            { id: 'page1', name: 'With IG', access_token: 'page-token-1' },
            { id: 'page2', name: 'No IG', access_token: 'page-token-2' },
          ] });
        }
        if (input.includes('/page1?')) {
          return ok({ instagram_business_account: { id: 'ig1', username: 'brand', followers_count: 10 } });
        }
        return ok({});
      });

      const accounts = await client.getAccessibleInstagramAccounts('user-token');

      expect(accounts).toEqual([{
        instagramUserId: 'ig1',
        username: 'brand',
        name: null,
        profilePictureUrl: null,
        followersCount: 10,
        accountType: 'BUSINESS',
        pageId: 'page1',
        pageName: 'With IG',
        pageAccessToken: 'page-token-1',
      }]);
      expect(mockFetch.mock.calls.some(([url]: [string]) => url.includes('/page1?') && url.includes('access_token=page-token-1'))).toBe(true);
    });
  });
});
