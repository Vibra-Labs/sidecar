/**
 * PATCH /posts/scheduled/bulk must be reachable (not shadowed by /scheduled/:postId),
 * and GET /posts must honour admin impersonation (effectiveUserId) for Bluesky/Mastodon.
 * Real DAO over an in-memory Firestore.
 */
import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { createPostsRoutes } from '../routes/posts';
import { FirestoreDAO } from '../dao/firestore';
import { FakeFirestore, FakeTimestamp } from './helpers/fakeFirestore';

jest.mock('firebase-admin/firestore', () => require('./helpers/fakeFirestore').firestoreModuleMock);
// An admin ("admin") impersonating "alice": data access must use alice.
jest.mock('../middleware/auth', () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction): void => {
    const authReq = req as Request & { user: { uid: string }; effectiveUserId: string };
    authReq.user = { uid: 'admin' };
    authReq.effectiveUserId = 'alice';
    next();
  },
}));
jest.mock('../services/aiAnalysis', () => ({
  AIAnalysisService: jest.fn(() => ({ trackUserActivity: jest.fn() })),
}));

let db: FakeFirestore;
let app: express.Application;

beforeEach(() => {
  db = new FakeFirestore();
  db.seed('users/alice', { email: 'alice@example.com' });
  app = express();
  app.use(express.json());
  app.use('/posts', createPostsRoutes(new FirestoreDAO(db.asFirestore())));
});

describe('PATCH /posts/scheduled/bulk', () => {
  test('updates every listed post and returns the frontend response shape', async () => {
    db.seed('users/alice/scheduledPosts/p1', { content: 'one', status: 'scheduled' });
    db.seed('users/alice/scheduledPosts/p2', { content: 'two', status: 'scheduled' });

    const res = await request(app)
      .patch('/posts/scheduled/bulk')
      .send({ postIds: ['p1', 'p2'], updates: { status: 'paused' } });

    expect(res.status).toBe(200);
    expect(res.body.updated).toBe(2);
    expect(res.body.posts).toHaveLength(2);
    expect(db.read('users/alice/scheduledPosts/p1')?.status).toBe('paused');
    expect(db.read('users/alice/scheduledPosts/p2')?.status).toBe('paused');
  });

  test('still routes single-post updates to /scheduled/:postId', async () => {
    db.seed('users/alice/scheduledPosts/p1', { content: 'one', status: 'scheduled' });

    const res = await request(app).patch('/posts/scheduled/p1').send({ content: 'edited' });

    expect(res.status).toBe(200);
    expect(db.read('users/alice/scheduledPosts/p1')?.content).toBe('edited');
  });
});

describe('GET /posts while impersonating', () => {
  test.each([
    ['bluesky', 'blueskyAccounts', 'blueskyPosts'],
    ['mastodon', 'mastodonAccounts', 'mastodonPosts'],
  ])('%s posts of the impersonated user are returned', async (channel: string, accounts: string, posts: string) => {
    const now = FakeTimestamp.now();
    const accountId = 'alice_acc1';
    db.seed(`users/alice/${accounts}/${accountId}`, {
      userId: 'alice', status: 'active', createdAt: now, updatedAt: now,
    });
    db.seed(`${posts}/${accountId}_post1`, { accountId, userId: 'alice', text: 'hi', publishedAt: now });

    const res = await request(app).get('/posts').query({ accountId, channelType: channel });

    expect(res.status).toBe(200);
    expect(res.body.posts).toHaveLength(1);
  });
});
