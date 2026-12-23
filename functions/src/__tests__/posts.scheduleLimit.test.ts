/**
 * Free plan: at most LIMITS.FREE_TIER.MAX_SCHEDULED_POSTS posts queued at once.
 * Real DAO over an in-memory Firestore so the queued-post count is the production query.
 */
import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { createPostsRoutes } from '../routes/posts';
import { FirestoreDAO } from '../dao/firestore';
import { LIMITS } from '../config/limits';
import { FakeFirestore, FakeTimestamp } from './helpers/fakeFirestore';

jest.mock('firebase-admin/firestore', () => require('./helpers/fakeFirestore').firestoreModuleMock);
jest.mock('../middleware/auth', () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction): void => {
    const authReq = req as Request & { user: { uid: string }; effectiveUserId: string };
    authReq.user = { uid: 'alice' };
    authReq.effectiveUserId = 'alice';
    next();
  },
}));
jest.mock('../services/aiAnalysis', () => ({
  AIAnalysisService: jest.fn(() => ({ trackUserActivity: jest.fn() })),
}));

const CAP: number = LIMITS.FREE_TIER.MAX_SCHEDULED_POSTS;
const ACCOUNT_ID = 'alice_t1';

let db: FakeFirestore;
let app: express.Application;

const seedPosts = (count: number, status: string, prefix: string = status): void => {
  for (let i = 0; i < count; i++) {
    db.seed(`users/alice/scheduledPosts/${prefix}${i}`, { status, accountId: ACCOUNT_ID });
  }
};
const newPosts = (count: number): Array<Record<string, string>> =>
  Array.from({ length: count }, (_, i) => ({
    id: `new${i}`, accountId: ACCOUNT_ID, content: `hello ${i}`, scheduledFor: new Date().toISOString(),
  }));
const schedule = (count: number): request.Test =>
  request(app).post('/posts/schedule').send({ posts: newPosts(count) });
const savedNewPosts = (): number =>
  Array.from({ length: 10 }, (_, i) => db.read(`users/alice/scheduledPosts/new${i}`)).filter(Boolean).length;

beforeEach(() => {
  db = new FakeFirestore();
  const now = FakeTimestamp.now();
  db.seed('users/alice', { email: 'alice@example.com', subscription: { plan: 'free', status: 'inactive' } });
  db.seed(`users/alice/threadsAccounts/${ACCOUNT_ID}`, {
    userId: 'alice', threadsUserId: 't1', handle: 'alice', status: 'active',
    createdAt: now, updatedAt: now, tokenExpiresAt: now,
  });
  app = express();
  app.use(express.json());
  app.use('/posts', createPostsRoutes(new FirestoreDAO(db.asFirestore())));
});

describe('POST /posts/schedule free tier queued-post cap', () => {
  test('free user already at the cap is rejected and nothing is saved', async () => {
    seedPosts(CAP, 'scheduled');

    const res = await schedule(1);

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'FREE_TIER_SCHEDULE_LIMIT', limit: CAP, current: CAP });
    expect(savedNewPosts()).toBe(0);
  });

  test('a bulk request that would overflow the cap is rejected as a whole', async () => {
    seedPosts(CAP - 2, 'pending');

    const res = await schedule(3);

    expect(res.status).toBe(403);
    expect(res.body.current).toBe(CAP - 2);
    expect(savedNewPosts()).toBe(0);
  });

  test('free user can fill the queue exactly to the cap, then is blocked', async () => {
    seedPosts(CAP - 1, 'scheduled');

    const fill = await schedule(1);
    const overflow = await request(app).post('/posts/schedule').send({
      posts: [{ id: 'extra', accountId: ACCOUNT_ID, content: 'one more', scheduledFor: new Date().toISOString() }],
    });

    expect(fill.status).toBe(200);
    expect(db.read('users/alice/scheduledPosts/new0')).toMatchObject({ userId: 'alice', status: 'scheduled' });
    expect(overflow.status).toBe(403);
  });

  test('published and failed posts do not count against the cap', async () => {
    seedPosts(CAP - 1, 'scheduled');
    seedPosts(10, 'published');
    seedPosts(3, 'failed');

    const res = await schedule(1);

    expect(res.status).toBe(200);
  });

  test('premium user is not capped', async () => {
    db.seed('users/alice', { email: 'alice@example.com', subscription: { plan: 'professional', status: 'active' } });
    seedPosts(50, 'scheduled');

    const res = await schedule(3);

    expect(res.status).toBe(200);
    expect(savedNewPosts()).toBe(3);
  });
});
