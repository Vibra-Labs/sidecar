/**
 * GET /bluesky/posts and GET /mastodon/posts archive pagination
 */
import express from 'express';
import request from 'supertest';
import { FirestoreDAO } from '../dao/firestore';
import { createBlueskyRoutes } from '../routes/bluesky';
import { createMastodonRoutes } from '../routes/mastodon';

jest.mock('../middleware/auth', () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.user = { uid: 'user-1' };
    req.effectiveUserId = 'user-1';
    next();
  },
  AuthenticatedRequest: class {},
}));

const makePosts = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    blueskyPostUri: `b${i}`,
    mastodonPostId: `m${i}`,
    text: 't',
    content: 'c',
    publishedAt: new Date(Date.UTC(2024, 5, 10) - i * 3600000),
    metrics: {},
  }));

const channels: Array<[string, (dao: FirestoreDAO) => express.Router, 'getBlueskyPosts' | 'getMastodonPosts', 'getBlueskyAccount' | 'getMastodonAccount']> = [
  ['bluesky', createBlueskyRoutes, 'getBlueskyPosts', 'getBlueskyAccount'],
  ['mastodon', createMastodonRoutes, 'getMastodonPosts', 'getMastodonAccount'],
];

describe.each(channels)('GET /%s/posts pagination', (_name, createRoutes, getter, accountGetter) => {
  let dao: any;
  let app: express.Application;

  beforeEach(() => {
    dao = {
      [accountGetter]: jest.fn().mockResolvedValue({ userId: 'user-1' }),
      [getter]: jest.fn().mockResolvedValue([]),
    };
    app = express();
    app.use(express.json());
    app.use('/', createRoutes(dao as FirestoreDAO));
  });

  test('caps limit at 500 and passes before as Date', async () => {
    const before = '2024-06-01T00:00:00.000Z';
    const res = await request(app).get('/posts').query({ accountId: 'acc', limit: '1000', before });

    expect(res.status).toBe(200);
    expect(dao[getter]).toHaveBeenCalledWith('acc', 500, new Date(before));
    expect(res.body.nextCursor).toBeNull();
  });

  test('does not return posts for an account owned by another user', async () => {
    dao[accountGetter].mockResolvedValue({ userId: 'someone-else' });

    const res = await request(app).get('/posts').query({ accountId: 'acc' });

    expect(res.status).toBe(404);
    expect(dao[getter]).not.toHaveBeenCalled();
  });

  test('rejects invalid before', async () => {
    const res = await request(app).get('/posts').query({ accountId: 'acc', before: 'nope' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_BEFORE');
    expect(dao[getter]).not.toHaveBeenCalled();
  });

  test('sets nextCursor when page is full', async () => {
    const posts = makePosts(2);
    dao[getter].mockResolvedValue(posts);

    const res = await request(app).get('/posts').query({ accountId: 'acc', limit: '2' });

    expect(res.body.posts).toHaveLength(2);
    expect(res.body.count).toBe(2);
    expect(res.body.nextCursor).toBe(posts[1].publishedAt.toISOString());
  });
});
