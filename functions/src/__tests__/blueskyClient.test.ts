import { BlueskyClient } from '../clients/blueskyClient';
import { BlueskyCredentials } from '../types/channel';

global.fetch = jest.fn();
const mockFetch = fetch as jest.MockedFunction<typeof fetch>;

const ok = (body: unknown): Response =>
  ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }) as Response;

const fail = (status: number, body: string = 'error'): Response =>
  ({ ok: false, status, text: async () => body }) as Response;

const session = (accessJwt: string = 'new-access-jwt'): Record<string, unknown> => ({
  did: 'did:plc:abc123',
  handle: 'testuser.bsky.social',
  accessJwt,
  refreshJwt: 'new-refresh-jwt',
  active: true,
});

const credentials = (overrides: Partial<BlueskyCredentials> = {}): BlueskyCredentials => ({
  type: 'bluesky',
  identifier: 'testuser.bsky.social',
  did: 'did:plc:abc123',
  accessJwt: 'access-jwt',
  refreshJwt: 'refresh-jwt',
  ...overrides,
});

interface FetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

const initOf = (callIndex: number): FetchInit => mockFetch.mock.calls[callIndex][1] as FetchInit;
const jsonBodyOf = (callIndex: number): Record<string, any> => JSON.parse(initOf(callIndex).body as string);

describe('BlueskyClient', () => {
  let client: BlueskyClient;

  beforeEach(() => {
    client = new BlueskyClient();
    mockFetch.mockReset();
  });

  describe('createSession', () => {
    it('authenticates with identifier + app password and caches the session', async () => {
      mockFetch.mockResolvedValueOnce(ok(session()));

      const first = await client.createSession('testuser.bsky.social', 'app-password-123');
      const second = await client.createSession('testuser.bsky.social', 'app-password-123');

      expect(first.accessJwt).toBe('new-access-jwt');
      expect(second).toBe(first);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch.mock.calls[0][0]).toBe('https://bsky.social/xrpc/com.atproto.server.createSession');
      expect(jsonBodyOf(0)).toEqual({ identifier: 'testuser.bsky.social', password: 'app-password-123' });
    });

    it.each([
      [401, 'BLUESKY_INVALID_CREDENTIALS'],
      [400, 'BLUESKY_BAD_REQUEST'],
      [500, 'BLUESKY_AUTH_FAILED: 500'],
    ])('maps HTTP %s to %s', async (status: number, expected: string) => {
      mockFetch.mockResolvedValueOnce(fail(status));

      await expect(client.createSession('testuser.bsky.social', 'pw')).rejects.toThrow(expected);
    });
  });

  describe('session handling', () => {
    it('refreshes stored tokens and uses the refreshed access JWT for API calls', async () => {
      mockFetch
        .mockResolvedValueOnce(ok(session('refreshed-jwt')))
        .mockResolvedValueOnce(ok({ handle: 'testuser.bsky.social' }))
        .mockResolvedValueOnce(ok({ handle: 'testuser.bsky.social', displayName: 'Test User', avatar: 'a.jpg' }));

      const me = await client.getMe(credentials());

      expect(mockFetch.mock.calls[0][0]).toBe('https://bsky.social/xrpc/com.atproto.server.refreshSession');
      expect(initOf(0).headers?.Authorization).toBe('Bearer refresh-jwt');
      expect(initOf(2).headers?.Authorization).toBe('Bearer refreshed-jwt');
      expect(me).toEqual({
        channelType: 'bluesky',
        channelUserId: 'did:plc:abc123',
        handle: 'testuser.bsky.social',
        displayName: 'Test User',
        avatarUrl: 'a.jpg',
      });
    });

    it('falls back to app-password login when refresh fails', async () => {
      mockFetch
        .mockResolvedValueOnce(fail(400))                          // refresh fails
        .mockResolvedValueOnce(ok(session('password-jwt')))        // createSession
        .mockResolvedValueOnce(ok({ uri: 'at://did:plc:abc123/app.bsky.feed.post/rk1' }));

      const result = await client.publishText(credentials({ appPassword: 'pw' }), 'did', 'Hello');

      expect(result.success).toBe(true);
      expect(mockFetch.mock.calls[1][0]).toContain('createSession');
      expect(initOf(2).headers?.Authorization).toBe('Bearer password-jwt');
    });

    it('hands the rotated refresh and access JWTs to onSessionUpdate so they can be saved', async () => {
      const onSessionUpdate = jest.fn().mockResolvedValue(undefined);
      mockFetch
        .mockResolvedValueOnce(ok(session('refreshed-jwt')))
        .mockResolvedValueOnce(ok({ uri: 'at://did:plc:abc123/app.bsky.feed.post/rk1' }));

      const result = await client.publishText(credentials({ onSessionUpdate }), 'did', 'Hello');

      expect(result.success).toBe(true);
      expect(onSessionUpdate).toHaveBeenCalledWith({ accessJwt: 'refreshed-jwt', refreshJwt: 'new-refresh-jwt' });
    });

    it('also saves the session created by app-password fallback, and a failed save does not fail the post', async () => {
      const onSessionUpdate = jest.fn().mockRejectedValue(new Error('firestore down'));
      mockFetch
        .mockResolvedValueOnce(fail(400))
        .mockResolvedValueOnce(ok(session('password-jwt')))
        .mockResolvedValueOnce(ok({ uri: 'at://did:plc:abc123/app.bsky.feed.post/rk1' }));

      const result = await client.publishText(credentials({ appPassword: 'pw', onSessionUpdate }), 'did', 'Hello');

      expect(result.success).toBe(true);
      expect(onSessionUpdate).toHaveBeenCalledWith({ accessJwt: 'password-jwt', refreshJwt: 'new-refresh-jwt' });
    });

    it('reports a missing app password when there is nothing to authenticate with', async () => {
      const result = await client.publishText(
        credentials({ accessJwt: undefined, refreshJwt: undefined, did: undefined }),
        'did',
        'Hello'
      );

      expect(result).toEqual({ success: false, error: 'BLUESKY_MISSING_APP_PASSWORD' });
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('getRecentPosts', () => {
    const feedItem = (rkey: string, createdAt: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
      post: {
        uri: `at://did:plc:abc123/app.bsky.feed.post/${rkey}`,
        cid: rkey,
        author: { did: 'did:plc:abc123', handle: 'testuser.bsky.social' },
        record: { text: `text ${rkey}`, createdAt },
        likeCount: 10,
        replyCount: 5,
        repostCount: 2,
        indexedAt: createdAt,
      },
      ...extra,
    });

    it('returns original posts since the date with metrics, skipping old posts and reposts', async () => {
      const reply = feedItem('reply', '2024-01-16T00:00:00Z');
      (reply.post as Record<string, any>).record.reply = {
        root: { uri: 'at://root', cid: 'r' },
        parent: { uri: 'at://parent', cid: 'p' },
      };

      mockFetch
        .mockResolvedValueOnce(ok(session()))
        .mockResolvedValueOnce(ok({
          feed: [
            feedItem('new', '2024-01-15T12:00:00Z'),
            reply,
            feedItem('repost', '2024-01-15T12:00:00Z', { reason: { $type: 'app.bsky.feed.defs#reasonRepost' } }),
            feedItem('old', '2023-12-01T10:00:00Z'),
          ],
        }));

      const result = await client.getRecentPosts(credentials(), new Date('2024-01-01T00:00:00Z'), 50);

      expect(String(mockFetch.mock.calls[1][0])).toBe(
        'https://bsky.social/xrpc/app.bsky.feed.getAuthorFeed?actor=did:plc:abc123&limit=50'
      );
      expect(result.map((p) => p.id)).toEqual([
        'at://did:plc:abc123/app.bsky.feed.post/new',
        'at://did:plc:abc123/app.bsky.feed.post/reply',
      ]);
      expect(result[0]).toMatchObject({
        text: 'text new',
        permalink: 'https://bsky.app/profile/testuser.bsky.social/post/new',
        isReply: false,
        metrics: { likes: 10, replies: 5, reposts: 2, quotes: 0 },
      });
      expect(result[1]).toMatchObject({ isReply: true, replyToId: 'at://parent' });
    });
  });

  describe('publishText', () => {
    it.each([
      ['', 'EMPTY_CONTENT'],
      ['   ', 'EMPTY_CONTENT'],
      ['a'.repeat(301), 'POST_TOO_LONG'],
    ])('rejects invalid text %# without calling the API', async (text: string, error: string) => {
      const result = await client.publishText(credentials(), 'did', text);

      expect(result).toEqual({ success: false, error });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('creates a post record in the user repo with link/hashtag facets at UTF-8 byte offsets', async () => {
      mockFetch
        .mockResolvedValueOnce(ok(session()))
        .mockResolvedValueOnce(ok({ uri: 'at://did:plc:abc123/app.bsky.feed.post/newpost', cid: 'c' }));

      const text = 'Hi 👋 https://x.co #tag';
      const result = await client.publishText(credentials(), 'did:plc:abc123', text);

      expect(result).toEqual({
        success: true,
        postId: 'at://did:plc:abc123/app.bsky.feed.post/newpost',
        permalink: 'https://bsky.app/profile/testuser.bsky.social/post/newpost',
      });

      const body = jsonBodyOf(1);
      expect(body.repo).toBe('did:plc:abc123');
      expect(body.collection).toBe('app.bsky.feed.post');
      expect(body.record.text).toBe(text);
      // "Hi 👋 " is 8 bytes in UTF-8 (emoji = 4 bytes)
      expect(body.record.facets).toEqual([
        { index: { byteStart: 8, byteEnd: 20 }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: 'https://x.co' }] },
        { index: { byteStart: 21, byteEnd: 25 }, features: [{ $type: 'app.bsky.richtext.facet#tag', tag: 'tag' }] },
      ]);
    });

    it('computes facet byte offsets on the trimmed text that is actually posted', async () => {
      mockFetch
        .mockResolvedValueOnce(ok(session()))
        .mockResolvedValueOnce(ok({ uri: 'at://did:plc:abc123/app.bsky.feed.post/newpost' }));

      await client.publishText(credentials(), 'did', '   Hi https://x.co  ');

      const body = jsonBodyOf(1);
      expect(body.record.text).toBe('Hi https://x.co');
      expect(body.record.facets).toEqual([
        { index: { byteStart: 3, byteEnd: 15 }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: 'https://x.co' }] },
      ]);
    });

    it.each([
      [401, 'BLUESKY_TOKEN_EXPIRED'],
      [429, 'BLUESKY_RATE_LIMITED'],
      [500, 'BLUESKY_API_ERROR: 500'],
    ])('returns a failure result for HTTP %s', async (status: number, error: string) => {
      mockFetch
        .mockResolvedValueOnce(ok(session()))
        .mockResolvedValueOnce(fail(status));

      expect(await client.publishText(credentials(), 'did', 'Hello')).toEqual({ success: false, error });
    });
  });

  describe('publishWithImages', () => {
    const imageResponse = (bytes: number): Response =>
      ({
        ok: true,
        headers: { get: (name: string) => (name === 'content-type' ? 'image/png' : null) },
        arrayBuffer: async () => new ArrayBuffer(bytes),
      }) as unknown as Response;

    it.each([
      ['more than 4 images', 'Test', ['1', '2', '3', '4', '5'], 'BLUESKY_MAX_4_IMAGES'],
      ['text over 300 chars', 'a'.repeat(301), ['1'], 'POST_TOO_LONG'],
    ])('rejects %s without calling the API', async (_label: string, text: string, urls: string[], error: string) => {
      expect(await client.publishWithImages(credentials(), 'did', text, urls)).toEqual({ success: false, error });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('uploads each image as a blob and embeds them in the post', async () => {
      const blob = { ref: { $link: 'bafkrei' }, mimeType: 'image/png', size: 10 };
      mockFetch
        .mockResolvedValueOnce(ok(session()))
        .mockResolvedValueOnce(imageResponse(10))
        .mockResolvedValueOnce(ok({ blob }))
        .mockResolvedValueOnce(ok({ uri: 'at://did:plc:abc123/app.bsky.feed.post/img', cid: 'c' }));

      const result = await client.publishWithImages(credentials(), 'did', 'With image', ['https://example.com/a.png']);

      expect(result).toMatchObject({ success: true, postId: 'at://did:plc:abc123/app.bsky.feed.post/img' });
      expect(mockFetch.mock.calls[2][0]).toBe('https://bsky.social/xrpc/com.atproto.repo.uploadBlob');
      expect(initOf(2).headers).toEqual({ Authorization: 'Bearer new-access-jwt', 'Content-Type': 'image/png' });
      expect(jsonBodyOf(3).record.embed).toEqual({
        $type: 'app.bsky.embed.images',
        images: [{ alt: '', image: blob }],
      });
    });

    it('fails without uploading when an image exceeds the 1MB limit', async () => {
      mockFetch
        .mockResolvedValueOnce(ok(session()))
        .mockResolvedValueOnce(imageResponse(1_000_001));

      const result = await client.publishWithImages(credentials(), 'did', 'Big', ['https://example.com/big.png']);

      expect(result).toEqual({ success: false, error: 'BLUESKY_IMAGE_TOO_LARGE' });
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });
  });
});
