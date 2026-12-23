/**
 * Instagram Routes Tests
 *
 * Exercises the real Express router (routes/instagram.ts) with a mocked DAO and
 * Instagram client: input validation, account ownership (effectiveUserId),
 * token refresh fallback, publish dispatch and error mapping.
 */

import express, { Express, NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { createInstagramRoutes } from '../routes/instagram';
import { FirestoreDAO } from '../dao/firestore';
import { INSTAGRAM_MEDIA_REQUIREMENTS } from '../types/instagram';

// Auth: real user is an admin impersonating "user-1"
jest.mock('../middleware/auth', () => ({
  requireAuth: (req: Request & Record<string, unknown>, _res: Response, next: NextFunction): void => {
    req.user = { uid: 'admin-uid' };
    req.effectiveUserId = 'user-1';
    next();
  },
}));

jest.mock('../utils/logger', () => {
  const log = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
  return { __esModule: true, default: log, ...log };
});

const mockClient = {
  publishImage: jest.fn(),
  publishVideo: jest.fn(),
  publishCarousel: jest.fn(),
  refreshLongLivedToken: jest.fn(),
  getRecentPosts: jest.fn(),
  getFollowersCount: jest.fn(),
  exchangeCodeForToken: jest.fn(),
  getUserProfile: jest.fn(),
};

jest.mock('../clients/instagramClient', () => ({
  InstagramAPIClient: jest.fn().mockImplementation(() => mockClient),
}));

interface MockDao {
  getInstagramAccount: jest.Mock;
  getValidInstagramToken: jest.Mock;
  getInstagramToken: jest.Mock;
  updateInstagramToken: jest.Mock;
  markInstagramAccountInvalid: jest.Mock;
  upsertInstagramPosts: jest.Mock;
  updateInstagramAccountFollowerCount: jest.Mock;
  updateInstagramAccountSyncTime: jest.Mock;
  addInstagramAccount: jest.Mock;
}

const ACCOUNT_ID = 'user-1_ig-1';
const activeAccount = { userId: 'user-1', instagramUserId: 'ig-1', status: 'active' };
const image = (n: number): { url: string; type: string } => ({ url: `https://cdn.example.com/${n}.jpg`, type: 'IMAGE' });

describe('Instagram routes', () => {
  let app: Express;
  let dao: MockDao;

  beforeEach(() => {
    jest.clearAllMocks();
    dao = {
      getInstagramAccount: jest.fn().mockResolvedValue(activeAccount),
      getValidInstagramToken: jest.fn().mockResolvedValue('valid-token'),
      getInstagramToken: jest.fn(),
      updateInstagramToken: jest.fn().mockResolvedValue(undefined),
      markInstagramAccountInvalid: jest.fn().mockResolvedValue(undefined),
      upsertInstagramPosts: jest.fn().mockResolvedValue(0),
      updateInstagramAccountFollowerCount: jest.fn().mockResolvedValue(undefined),
      updateInstagramAccountSyncTime: jest.fn().mockResolvedValue(undefined),
      addInstagramAccount: jest.fn(),
    };
    mockClient.publishImage.mockResolvedValue({ success: true, postId: 'post-1', permalink: 'https://instagram.com/p/1' });
    mockClient.publishVideo.mockResolvedValue({ success: true, postId: 'reel-1' });
    mockClient.publishCarousel.mockResolvedValue({ success: true, postId: 'carousel-1' });

    app = express();
    app.use(express.json());
    app.use('/instagram', createInstagramRoutes(dao as unknown as FirestoreDAO));
  });

  describe('POST /publish', () => {
    const publish = (body: Record<string, unknown>): request.Test =>
      request(app).post('/instagram/publish').send({ accountId: ACCOUNT_ID, ...body });

    it.each([
      ['no accountId', { accountId: undefined, media: [image(1)] }, 'MISSING_ACCOUNT_ID'],
      ['no media', { media: [] }, 'INVALID_MEDIA'],
      ['non-array media', { media: 'x' }, 'INVALID_MEDIA'],
      ['too many items', { media: Array.from({ length: INSTAGRAM_MEDIA_REQUIREMENTS.carousel.maxItems + 1 }, (_v: unknown, i: number) => image(i)) }, 'INVALID_MEDIA'],
      ['an http url', { media: [{ url: 'http://cdn.example.com/a.jpg', type: 'IMAGE' }] }, 'INVALID_MEDIA'],
      ['an unknown media type', { media: [{ url: 'https://cdn.example.com/a.gif', type: 'GIF' }] }, 'INVALID_MEDIA'],
      ['an over-long caption', { media: [image(1)], caption: 'a'.repeat(INSTAGRAM_MEDIA_REQUIREMENTS.caption.maxLength + 1) }, 'INVALID_CAPTION'],
      ['too many hashtags', { media: [image(1)], caption: Array.from({ length: 31 }, (_v: unknown, i: number) => `#t${i}`).join(' ') }, 'INVALID_CAPTION'],
    ])('rejects %s with 400 before touching the account', async (_label: string, body: Record<string, unknown>, code: string) => {
      const res = await publish(body);

      expect(res.status).toBe(400);
      expect(res.body.code).toBe(code);
      expect(dao.getInstagramAccount).not.toHaveBeenCalled();
      expect(mockClient.publishImage).not.toHaveBeenCalled();
    });

    it("refuses to publish to another user's account", async () => {
      dao.getInstagramAccount.mockResolvedValue({ ...activeAccount, userId: 'someone-else' });

      const res = await publish({ media: [image(1)] });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe('ACCOUNT_NOT_FOUND');
      expect(mockClient.publishImage).not.toHaveBeenCalled();
    });

    it('authorizes against the effective (impersonated) user, not the admin uid', async () => {
      const res = await publish({ media: [image(1)] });

      expect(res.status).toBe(200);
      expect(dao.getValidInstagramToken).toHaveBeenCalledWith('user-1', ACCOUNT_ID);
    });

    it('rejects inactive accounts', async () => {
      dao.getInstagramAccount.mockResolvedValue({ ...activeAccount, status: 'invalid' });

      const res = await publish({ media: [image(1)] });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('ACCOUNT_INACTIVE');
    });

    it('publishes a single image with the account IG user id and token', async () => {
      const res = await publish({ media: [image(1)], caption: 'Hello' });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, postId: 'post-1', permalink: 'https://instagram.com/p/1' });
      expect(mockClient.publishImage).toHaveBeenCalledWith('valid-token', 'ig-1', 'https://cdn.example.com/1.jpg', 'Hello');
    });

    it('publishes a single REELS item as a reel with its cover', async () => {
      await publish({ media: [{ url: 'https://cdn.example.com/r.mp4', type: 'REELS', coverUrl: 'https://cdn.example.com/c.jpg' }] });

      expect(mockClient.publishVideo).toHaveBeenCalledWith(
        'valid-token', 'ig-1', 'https://cdn.example.com/r.mp4', '', true, 'https://cdn.example.com/c.jpg'
      );
    });

    it('publishes multiple items as a carousel preserving order and types', async () => {
      await publish({ media: [{ url: 'https://cdn.example.com/v.mp4', type: 'VIDEO' }, image(2)], caption: 'Album' });

      expect(mockClient.publishCarousel).toHaveBeenCalledWith('valid-token', 'ig-1', [
        { url: 'https://cdn.example.com/v.mp4', type: 'VIDEO' },
        { url: 'https://cdn.example.com/2.jpg', type: 'IMAGE' },
      ], 'Album');
    });

    it('refreshes an expired token, persists it, and publishes with the new token', async () => {
      dao.getValidInstagramToken.mockResolvedValue(null);
      dao.getInstagramToken.mockResolvedValue({ accessToken: 'old-token' });
      mockClient.refreshLongLivedToken.mockResolvedValue({ access_token: 'new-token', expires_in: 3600 });

      const res = await publish({ media: [image(1)] });

      expect(res.status).toBe(200);
      expect(mockClient.refreshLongLivedToken).toHaveBeenCalledWith('old-token');
      expect(dao.updateInstagramToken).toHaveBeenCalledWith('user-1', ACCOUNT_ID, 'new-token', expect.any(Date));
      expect(mockClient.publishImage).toHaveBeenCalledWith('new-token', 'ig-1', expect.any(String), '');
    });

    it('marks the account invalid and returns 401 when the token refresh fails', async () => {
      dao.getValidInstagramToken.mockResolvedValue(null);
      dao.getInstagramToken.mockResolvedValue({ accessToken: 'old-token' });
      mockClient.refreshLongLivedToken.mockRejectedValue(new Error('TOKEN_REFRESH_REQUIRES_REAUTH'));

      const res = await publish({ media: [image(1)] });

      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ code: 'TOKEN_REFRESH_FAILED', accountStatus: 'invalid' });
      expect(dao.markInstagramAccountInvalid).toHaveBeenCalledWith('user-1', ACCOUNT_ID, 'TOKEN_REFRESH_REQUIRES_REAUTH');
      expect(mockClient.publishImage).not.toHaveBeenCalled();
    });

    it('returns 401 NO_TOKEN when there is no stored token at all', async () => {
      dao.getValidInstagramToken.mockResolvedValue(null);
      dao.getInstagramToken.mockResolvedValue(null);

      const res = await publish({ media: [image(1)] });

      expect(res.status).toBe(401);
      expect(res.body.code).toBe('NO_TOKEN');
    });

    it('surfaces a client publish failure as 500 PUBLISH_FAILED', async () => {
      mockClient.publishImage.mockResolvedValue({ success: false, error: 'INSTAGRAM_PUBLISH_FAILED:400' });

      const res = await publish({ media: [image(1)] });

      expect(res.status).toBe(500);
      expect(res.body).toEqual({ code: 'PUBLISH_FAILED', message: 'INSTAGRAM_PUBLISH_FAILED:400' });
    });
  });

  describe('POST /sync', () => {
    it("refuses to sync another user's account", async () => {
      dao.getInstagramAccount.mockResolvedValue({ ...activeAccount, userId: 'someone-else' });

      const res = await request(app).post('/instagram/sync').send({ accountId: ACCOUNT_ID });

      expect(res.status).toBe(403);
      expect(mockClient.getRecentPosts).not.toHaveBeenCalled();
    });

    it('stores fetched posts and the follower count for the effective user', async () => {
      const posts = [{ id: 'p1', text: 'hi', permalink: 'x', timestamp: '2024-01-01T00:00:00Z', metrics: { likes: 3 } }];
      mockClient.getRecentPosts.mockResolvedValue(posts);
      mockClient.getFollowersCount.mockResolvedValue(42);
      dao.upsertInstagramPosts.mockResolvedValue(1);

      const res = await request(app).post('/instagram/sync').send({ accountId: ACCOUNT_ID });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ fetched: { posts: 1 }, followerCount: { success: true, count: 42 } });
      expect(dao.upsertInstagramPosts).toHaveBeenCalledWith('user-1', ACCOUNT_ID, [expect.objectContaining({ id: 'p1', metrics: { likes: 3 } })]);
      expect(dao.updateInstagramAccountFollowerCount).toHaveBeenCalledWith(ACCOUNT_ID, 42);
      expect(dao.updateInstagramAccountSyncTime).toHaveBeenCalledWith('user-1', ACCOUNT_ID);
    });

    it('still completes the sync when the follower count fails (without writing a bogus count)', async () => {
      mockClient.getRecentPosts.mockResolvedValue([]);
      mockClient.getFollowersCount.mockRejectedValue(new Error('INSTAGRAM_RATE_LIMITED'));

      const res = await request(app).post('/instagram/sync').send({ accountId: ACCOUNT_ID });

      expect(res.status).toBe(200);
      expect(res.body.followerCount).toEqual({ success: false, error: 'INSTAGRAM_RATE_LIMITED' });
      expect(dao.updateInstagramAccountFollowerCount).not.toHaveBeenCalled();
    });

    it.each([
      ['INSTAGRAM_TOKEN_EXPIRED', 401, 'TOKEN_EXPIRED'],
      ['INSTAGRAM_RATE_LIMITED', 429, 'RATE_LIMITED'],
      ['boom', 500, 'SYNC_FAILED'],
    ])('maps client error %s to HTTP %s', async (message: string, status: number, code: string) => {
      mockClient.getRecentPosts.mockRejectedValue(new Error(message));

      const res = await request(app).post('/instagram/sync').send({ accountId: ACCOUNT_ID });

      expect(res.status).toBe(status);
      expect(res.body.code).toBe(code);
    });
  });

  describe('POST /connect', () => {
    beforeEach(() => {
      process.env.INSTAGRAM_APP_ID = 'app-id';
      process.env.INSTAGRAM_APP_SECRET = 'app-secret';
    });

    afterEach(() => {
      delete process.env.INSTAGRAM_APP_ID;
      delete process.env.INSTAGRAM_APP_SECRET;
    });

    it('saves the account for the effective user with the long-lived token', async () => {
      mockClient.exchangeCodeForToken.mockResolvedValue({ accessToken: 'long-token', userId: 'ig-1', expiresIn: 3600 });
      mockClient.getUserProfile.mockResolvedValue({ instagramUserId: 'ig-1', username: 'brand', accountType: 'BUSINESS' });
      dao.addInstagramAccount.mockResolvedValue(ACCOUNT_ID);

      const res = await request(app).post('/instagram/connect').send({ code: 'c', redirectUri: 'https://app/cb' });

      expect(res.status).toBe(200);
      expect(res.body.accountId).toBe(ACCOUNT_ID);
      expect(mockClient.exchangeCodeForToken).toHaveBeenCalledWith('c', 'https://app/cb', 'app-id', 'app-secret');
      expect(dao.addInstagramAccount).toHaveBeenCalledWith(
        'user-1', expect.objectContaining({ instagramUserId: 'ig-1', username: 'brand' }), 'long-token', expect.any(Date), expect.any(Array), { isPrimary: undefined }
      );
    });

    it('returns 403 ACCOUNT_LIMIT_REACHED when the plan limit blocks the new account', async () => {
      mockClient.exchangeCodeForToken.mockResolvedValue({ accessToken: 't', userId: 'ig-1', expiresIn: 1 });
      mockClient.getUserProfile.mockResolvedValue({ instagramUserId: 'ig-1', username: 'brand' });
      dao.addInstagramAccount.mockRejectedValue(new Error('Free plan is limited to 1 account'));

      const res = await request(app).post('/instagram/connect').send({ code: 'c', redirectUri: 'r' });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe('ACCOUNT_LIMIT_REACHED');
    });

    it('returns 401 when the code exchange fails', async () => {
      mockClient.exchangeCodeForToken.mockRejectedValue(new Error('INSTAGRAM_TOKEN_EXCHANGE_FAILED: bad code'));

      const res = await request(app).post('/instagram/connect').send({ code: 'c', redirectUri: 'r' });

      expect(res.status).toBe(401);
      expect(res.body.code).toBe('TOKEN_EXCHANGE_FAILED');
      expect(dao.addInstagramAccount).not.toHaveBeenCalled();
    });
  });
});
