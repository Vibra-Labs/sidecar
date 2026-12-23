/**
 * Posts API authorization: every route must scope reads/writes to the caller's
 * effective user (impersonated user when an admin is impersonating).
 *
 * Uses the real FirestoreDAO over an in-memory Firestore so ownership is decided by
 * the same document paths/fields production uses.
 */
import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { createPostsRoutes } from '../routes/posts';
import { FirestoreDAO } from '../dao/firestore';
import { publishPost } from '../services/publishingService';
import { FakeFirestore, FakeTimestamp, DocData } from './helpers/fakeFirestore';

jest.mock('firebase-admin/firestore', () => require('./helpers/fakeFirestore').firestoreModuleMock);

// Stand-in for requireAuth: x-uid is the verified user, x-effective-uid simulates an impersonation session.
jest.mock('../middleware/auth', () => ({
  requireAuth: (req: Request, res: Response, next: NextFunction): void => {
    const uid = req.headers['x-uid'];
    if (!uid) {
      res.status(401).json({ code: 'AUTH_REQUIRED' });
      return;
    }
    const authReq = req as Request & { user: { uid: string }; effectiveUserId: string };
    authReq.user = { uid: String(uid) };
    authReq.effectiveUserId = String(req.headers['x-effective-uid'] || uid);
    next();
  },
}));
jest.mock('../services/publishingService', () => ({
  publishPost: jest.fn(async () => ({ success: true, postId: 'remote1' })),
  trackPublishedPost: jest.fn(),
}));
jest.mock('../services/slackAlerts', () => ({ alertPublishFailed: jest.fn() }));
jest.mock('../services/aiAnalysis', () => ({
  AIAnalysisService: jest.fn(() => ({ trackUserActivity: jest.fn() })),
}));

const ts = (): FakeTimestamp => FakeTimestamp.fromDate(new Date('2024-01-01T00:00:00Z'));
const accountTimestamps = (): DocData => ({ createdAt: ts(), updatedAt: ts(), connectedAt: ts(), tokenExpiresAt: ts() });

let db: FakeFirestore;
let dao: FirestoreDAO;
let app: express.Application;

const seedThreadsAccount = (userId: string, status: string = 'active'): string => {
  const accountId = `${userId}_t1`;
  db.seed(`users/${userId}/threadsAccounts/${accountId}`, { userId, threadsUserId: 't1', handle: userId, status, ...accountTimestamps() });
  return accountId;
};
const seedThreadsPost = (userId: string, accountId: string, id: string, extra: DocData = {}): void => {
  db.seed(`users/${userId}/threadsPosts/${accountId}_${id}`, {
    userId, accountId, threadsPostId: id, text: `${userId} secret`, publishedAt: ts(), ingestedAt: ts(), ...extra,
  });
};
const seedScheduled = (userId: string, postId: string): void => {
  db.seed(`users/${userId}/scheduledPosts/${postId}`, { id: postId, userId, content: 'original', status: 'scheduled', accountId: `${userId}_t1` });
};

beforeEach(() => {
  jest.clearAllMocks();
  db = new FakeFirestore();
  dao = new FirestoreDAO(db.asFirestore());
  app = express();
  app.use(express.json());
  app.use('/api/posts', createPostsRoutes(dao));
});

describe('authentication', () => {
  test.each([
    ['get', '/api/posts?accountId=alice_t1'],
    ['post', '/api/posts/schedule'],
    ['post', '/api/posts/publish-now'],
    ['get', '/api/posts/scheduled'],
    ['patch', '/api/posts/scheduled/p1'],
    ['delete', '/api/posts/scheduled/p1'],
    ['delete', '/api/posts/generated/p1'],
  ] as const)('%s %s requires auth', async (method, path) => {
    const res = await request(app)[method](path).send({});
    expect(res.status).toBe(401);
  });
});

describe('GET /posts ownership', () => {
  test('returns the caller\'s own posts, dropping media without URLs', async () => {
    const accountId = seedThreadsAccount('alice');
    seedThreadsPost('alice', accountId, 'p1', { media: [{ url: 'https://img/1.jpg' }, { type: 'IMAGE' }] });

    const res = await request(app).get('/api/posts').set('x-uid', 'alice').query({ accountId });

    expect(res.status).toBe(200);
    expect(res.body.posts).toHaveLength(1);
    expect(res.body.posts[0]).toMatchObject({ id: 'p1', text: 'alice secret', media: [{ url: 'https://img/1.jpg' }] });
  });

  const otherUsersAccounts: Array<[string, string, string]> = [
    ['threads', 'threadsAccounts', 'bob_t1'],
    ['bluesky', 'blueskyAccounts', 'bob_did1'],
    ['instagram', 'instagramAccounts', 'bob_ig1'],
    ['mastodon', 'mastodonAccounts', 'bob_m1_mastodon.social'],
  ];

  test.each(otherUsersAccounts)('rejects reading another user\'s %s account', async (channelType, subcollection, accountId) => {
    db.seed(`users/bob/${subcollection}/${accountId}`, { userId: 'bob', status: 'active', ...accountTimestamps() });
    seedThreadsPost('bob', accountId, 'p1');

    const res = await request(app).get('/api/posts').set('x-uid', 'alice').query({ accountId, channelType });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ACCOUNT_NOT_FOUND');
    expect(res.body.posts).toBeUndefined();
  });

  test('rejects unknown accounts', async () => {
    const res = await request(app).get('/api/posts').set('x-uid', 'alice').query({ accountId: 'ghost_t1' });
    expect(res.status).toBe(403);
  });

  test('impersonating admin is scoped to the impersonated user, not their own uid', async () => {
    const aliceAccount = seedThreadsAccount('alice');
    const adminAccount = seedThreadsAccount('admin');
    seedThreadsPost('alice', aliceAccount, 'p1');

    const asAlice = await request(app).get('/api/posts')
      .set('x-uid', 'admin').set('x-effective-uid', 'alice').query({ accountId: aliceAccount });
    const ownWhileImpersonating = await request(app).get('/api/posts')
      .set('x-uid', 'admin').set('x-effective-uid', 'alice').query({ accountId: adminAccount });

    expect(asAlice.status).toBe(200);
    expect(asAlice.body.posts).toHaveLength(1);
    expect(ownWhileImpersonating.status).toBe(403);
  });

  test.each([
    ['2000', 500],
    ['250', 250],
    ['-10', 50],
  ])('limit=%s is passed to the DAO as %i', async (limit, expected) => {
    const accountId = seedThreadsAccount('alice');
    const spy = jest.spyOn(dao, 'getThreadsPosts');

    await request(app).get('/api/posts').set('x-uid', 'alice').query({ accountId, limit });

    expect(spy.mock.calls[0][1]).toBe(expected);
  });

  test.each([
    ['FAILED_PRECONDITION: The query requires an index', 400, 'INDEX_REQUIRED'],
    ['Database credentials: admin@secret.com', 500, 'FETCH_FAILED'],
  ])('maps Firestore error "%s" to %i without leaking details', async (message, status, code) => {
    const accountId = seedThreadsAccount('alice');
    jest.spyOn(dao, 'getThreadsPosts').mockRejectedValue(new Error(message));

    const res = await request(app).get('/api/posts').set('x-uid', 'alice').query({ accountId });

    expect(res.status).toBe(status);
    expect(res.body.code).toBe(code);
    expect(res.body.message).not.toContain('secret');
  });
});

describe('scheduled post ownership', () => {
  test('GET /scheduled lists only the caller\'s posts', async () => {
    seedScheduled('alice', 'a1');
    seedScheduled('bob', 'b1');

    const res = await request(app).get('/api/posts/scheduled').set('x-uid', 'alice');

    expect(res.status).toBe(200);
    expect(res.body.posts.map((p: { id: string }) => p.id)).toEqual(['a1']);
  });

  test('PATCH cannot modify another user\'s post', async () => {
    seedScheduled('bob', 'b1');

    const res = await request(app).patch('/api/posts/scheduled/b1').set('x-uid', 'alice').send({ content: 'hijacked' });

    expect(res.status).toBe(404);
    expect(db.read('users/bob/scheduledPosts/b1')?.content).toBe('original');
  });

  test('PATCH on own post only applies whitelisted fields', async () => {
    seedScheduled('alice', 'a1');

    const res = await request(app).patch('/api/posts/scheduled/a1').set('x-uid', 'alice')
      .send({ content: 'edited', accountId: 'bob_t1', userId: 'bob' });

    expect(res.status).toBe(200);
    expect(db.read('users/alice/scheduledPosts/a1')).toMatchObject({ content: 'edited', accountId: 'alice_t1', userId: 'alice' });
  });

  test('DELETE cannot remove another user\'s post, but removes own', async () => {
    seedScheduled('alice', 'p1');
    seedScheduled('bob', 'p2');

    const other = await request(app).delete('/api/posts/scheduled/p2').set('x-uid', 'alice');
    const own = await request(app).delete('/api/posts/scheduled/p1').set('x-uid', 'alice');

    expect(other.status).toBe(404);
    expect(db.read('users/bob/scheduledPosts/p2')).toBeDefined();
    expect(own.status).toBe(200);
    expect(db.read('users/alice/scheduledPosts/p1')).toBeUndefined();
  });

  test('DELETE /generated cannot remove another user\'s generated post', async () => {
    db.seed('users/bob/generatedPosts/g1', { content: 'draft' });

    const res = await request(app).delete('/api/posts/generated/g1').set('x-uid', 'alice');

    expect(res.status).toBe(404);
    expect(db.read('users/bob/generatedPosts/g1')).toBeDefined();
  });
});

describe('publishing to accounts the caller does not own', () => {
  test('POST /schedule rejects another user\'s account and writes nothing', async () => {
    seedThreadsAccount('bob');
    db.seed('users/alice', { subscription: { plan: 'professional', status: 'active' } });

    const res = await request(app).post('/api/posts/schedule').set('x-uid', 'alice')
      .send({ posts: [{ id: 'x1', accountId: 'bob_t1', content: 'spam', scheduledFor: new Date().toISOString() }] });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ACCOUNT_NOT_FOUND');
    expect(db.read('users/alice/scheduledPosts/x1')).toBeUndefined();
    expect(db.read('users/bob/scheduledPosts/x1')).toBeUndefined();
  });

  test('POST /schedule refuses a disconnected account of the caller', async () => {
    seedThreadsAccount('alice', 'invalid');
    db.seed('users/alice', { subscription: { plan: 'professional', status: 'active' } });

    const res = await request(app).post('/api/posts/schedule').set('x-uid', 'alice')
      .send({ posts: [{ id: 'x1', accountId: 'alice_t1', content: 'hi', scheduledFor: new Date().toISOString() }] });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('ACCOUNT_INACTIVE');
    expect(db.read('users/alice/scheduledPosts/x1')).toBeUndefined();
  });

  test('POST /publish-now rejects another user\'s account without publishing', async () => {
    seedThreadsAccount('bob');

    const res = await request(app).post('/api/posts/publish-now').set('x-uid', 'alice')
      .send({ accountId: 'bob_t1', channelType: 'threads', content: 'spam' });

    expect(res.status).toBe(403);
    expect(publishPost).not.toHaveBeenCalled();
  });
});
