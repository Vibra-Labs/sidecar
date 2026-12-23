import express, { Express, NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { createThreadsRoutes } from '../routes/threads';
import { FirestoreDAO } from '../dao/firestore';

jest.mock('firebase-functions', () => ({ config: () => ({}) }));
jest.mock('../middleware/auth', () => ({
  // Admin impersonating customer-1: all data access must use effectiveUserId
  requireAuth: (req: Request & { user?: unknown; effectiveUserId?: string }, _res: Response, next: NextFunction) => {
    req.user = { uid: 'admin-1' };
    req.effectiveUserId = 'customer-1';
    next();
  },
}));

const mockGetRecentPosts = jest.fn();
const mockGetFollowersCount = jest.fn();
jest.mock('../clients/threadsClient', () => ({
  ThreadsAPIClient: jest.fn().mockImplementation(() => ({
    getRecentPosts: mockGetRecentPosts,
    getFollowersCount: mockGetFollowersCount,
  })),
}));

const USER_ID = 'customer-1';
const ACCOUNT_ID = `${USER_ID}_threads-123`;

interface ThreadsDao {
  getThreadsAccount: jest.Mock;
  getValidTokenForAccount: jest.Mock;
  getTokenForRefresh: jest.Mock;
  updateTokenAfterRefresh: jest.Mock;
  upsertThreadsPosts: jest.Mock;
  updateAccountFollowerCount: jest.Mock;
  updateAccountSyncTime: jest.Mock;
  getLatestPostDate: jest.Mock;
}

interface ApiPost {
  id: string;
  text: string;
  timestamp: string;
  metrics?: { views?: number; likes?: number; replies?: number };
}

function apiPost(id: string, metrics?: ApiPost['metrics']): ApiPost {
  return { id, text: `Post ${id}`, timestamp: '2026-10-01T00:00:00Z', metrics };
}

describe('POST /threads/sync', () => {
  let app: Express;
  let dao: ThreadsDao;
  const originalSecret = process.env.THREADS_CLIENT_SECRET;

  beforeEach(() => {
    delete process.env.THREADS_CLIENT_SECRET;
    mockGetRecentPosts.mockReset().mockResolvedValue([apiPost('p1', { likes: 3, views: 40 })]);
    mockGetFollowersCount.mockReset().mockResolvedValue(1000);
    dao = {
      getThreadsAccount: jest.fn().mockResolvedValue({ userId: USER_ID, threadsUserId: 'threads-123', status: 'active' }),
      getValidTokenForAccount: jest.fn().mockResolvedValue('valid-token'),
      getTokenForRefresh: jest.fn().mockResolvedValue(null),
      updateTokenAfterRefresh: jest.fn().mockResolvedValue(undefined),
      upsertThreadsPosts: jest.fn().mockResolvedValue(1),
      updateAccountFollowerCount: jest.fn().mockResolvedValue(undefined),
      updateAccountSyncTime: jest.fn().mockResolvedValue(undefined),
      getLatestPostDate: jest.fn().mockResolvedValue(new Date('2026-10-01T00:00:00Z')),
    };
    app = express();
    app.use(express.json());
    app.use('/threads', createThreadsRoutes(dao as unknown as FirestoreDAO));
  });

  afterAll(() => {
    process.env.THREADS_CLIENT_SECRET = originalSecret;
  });

  it('saves fetched posts and follower count for the effective user', async () => {
    const res = await request(app).post('/threads/sync').send({ accountId: ACCOUNT_ID });

    expect(res.status).toBe(200);
    expect(mockGetRecentPosts).toHaveBeenCalledWith('valid-token', expect.any(String), 100);
    expect(dao.upsertThreadsPosts).toHaveBeenCalledWith(USER_ID, ACCOUNT_ID, [apiPost('p1', { likes: 3, views: 40 })]);
    expect(dao.updateAccountFollowerCount).toHaveBeenCalledWith(ACCOUNT_ID, 1000);
    expect(res.body.fetched).toEqual({ posts: 1 });
    expect(res.body.warnings).toBeUndefined();
  });

  it('rejects a missing accountId', async () => {
    const res = await request(app).post('/threads/sync').send({});
    expect(res.status).toBe(400);
    expect(dao.getThreadsAccount).not.toHaveBeenCalled();
  });

  it.each([
    ['does not exist', null],
    ['belongs to another user', { userId: 'other-user', threadsUserId: 'x', status: 'active' }],
  ])('returns 403 and syncs nothing when the account %s', async (_label: string, account: unknown) => {
    dao.getThreadsAccount.mockResolvedValue(account);

    const res = await request(app).post('/threads/sync').send({ accountId: 'other-user_x' });

    expect(res.status).toBe(403);
    expect(dao.getValidTokenForAccount).not.toHaveBeenCalled();
    expect(dao.upsertThreadsPosts).not.toHaveBeenCalled();
  });

  it('refuses to sync a disconnected account', async () => {
    dao.getThreadsAccount.mockResolvedValue({ userId: USER_ID, threadsUserId: 'threads-123', status: 'disconnected' });

    const res = await request(app).post('/threads/sync').send({ accountId: ACCOUNT_ID });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('ACCOUNT_INACTIVE');
  });

  it('asks the user to reconnect when the token is expired and cannot be refreshed', async () => {
    dao.getValidTokenForAccount.mockResolvedValue(null);

    const res = await request(app).post('/threads/sync').send({ accountId: ACCOUNT_ID });

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('TOKEN_EXPIRED');
    expect(mockGetRecentPosts).not.toHaveBeenCalled();
  });

  it('warns the user when posts come back without metrics (missing insights permission)', async () => {
    mockGetRecentPosts.mockResolvedValue([apiPost('p1', { likes: 0, views: 0 }), apiPost('p2')]);

    const res = await request(app).post('/threads/sync').send({ accountId: ACCOUNT_ID });

    expect(res.status).toBe(200);
    expect(res.body.warnings.map((w: { code: string }) => w.code)).toContain('NO_INSIGHTS_DATA');
  });

  it('still syncs posts when the follower count call fails, and says so', async () => {
    mockGetFollowersCount.mockRejectedValue(new Error('OAuthException: permission denied'));

    const res = await request(app).post('/threads/sync').send({ accountId: ACCOUNT_ID });

    expect(res.status).toBe(200);
    expect(dao.upsertThreadsPosts).toHaveBeenCalled();
    expect(dao.updateAccountFollowerCount).not.toHaveBeenCalled();
    expect(res.body.followerCount.success).toBe(false);
    expect(res.body.warnings.map((w: { code: string }) => w.code)).toContain('FOLLOWER_COUNT_FAILED');
  });

  it.each([
    ['THREADS_TOKEN_EXPIRED', 401, 'TOKEN_EXPIRED'],
    ['THREADS_INSUFFICIENT_PERMISSIONS', 403, 'INSUFFICIENT_PERMISSIONS'],
    ['THREADS_RATE_LIMITED', 429, 'RATE_LIMITED'],
    ['socket hang up', 500, 'SYNC_FAILED'],
  ])('maps Threads API error %s to %d', async (message: string, status: number, code: string) => {
    mockGetRecentPosts.mockRejectedValue(new Error(message));

    const res = await request(app).post('/threads/sync').send({ accountId: ACCOUNT_ID });

    expect(res.status).toBe(status);
    expect(res.body.code).toBe(code);
    expect(dao.upsertThreadsPosts).not.toHaveBeenCalled();
  });
});
