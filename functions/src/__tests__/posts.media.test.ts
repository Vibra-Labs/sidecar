import { EventEmitter } from 'events';
import { createPostsRoutes } from '../routes/posts';
import { FirestoreDAO } from '../dao/firestore';

// Minimal in-memory stubs for Firestore behavior used by the route
const makeDao = () => {
  const batchOps: any[] = [];
  const mockDb: any = {
    batch: () => ({
      set: (ref: any, data: any) => batchOps.push({ ref, data }),
      commit: async () => undefined,
    }),
    collection: () => ({
      doc: () => ({
        collection: () => ({
          doc: (id: string) => ({ id }),
        }),
      }),
    }),
  };

  const mockDao: Partial<FirestoreDAO> = {
    db: mockDb as any,
    isPremiumUser: jest.fn(async () => true),
    getThreadsAccount: jest.fn(async () => ({
      userId: 'user1',
      threadsUserId: 'threads-user',
      handle: 'test',
      displayName: 'Test',
      status: 'active' as const,
      tokenExpiresAt: new Date(),
      isPrimary: true,
      connectedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    })),
    batchCreateScheduledPosts: jest.fn(async (userId: string, posts: any[]) => {
      posts.forEach(post => {
        batchOps.push({ data: post.data, id: post.id });
      });
    }),
  };

  return { mockDao, batchOps };
};

// Mock auth middleware to inject user
jest.mock('../middleware/auth', () => ({
  requireAuth: (_req: any, _res: any, next: any) => next(),
  AuthenticatedRequest: jest.fn(),
}));

// Helper to call router without opening sockets
const invokeRoute = async (router: any, { method, url, body, query }: any) => {
  const req: any = Object.assign(new EventEmitter(), {
    method,
    url,
    originalUrl: url,
    path: url,
    body: body || {},
    query: query || {},
    params: {},
    user: { uid: 'user1' },
    effectiveUserId: 'user1',
    headers: {},
  });

  const resBody: any = {};
  let statusCode = 200;

  const res: any = Object.assign(new EventEmitter(), {
    status: (code: number) => {
      statusCode = code;
      return res;
    },
    json: (data: any) => {
      resBody.data = data;
      res.emit('finish');
      return res;
    },
    send: (data: any) => {
      resBody.data = data;
      res.emit('finish');
      return res;
    },
    getStatus: () => statusCode,
    getData: () => resBody.data,
  });

  await new Promise<void>((resolve, reject) => {
    res.on('finish', resolve);
    res.on('error', reject);
    router.handle(req, res, (err: any) => {
      if (err) reject(err);
    });
  });

  return { status: res.getStatus(), body: res.getData() };
};

describe('POST /posts/schedule media validation', () => {
  const setupRouter = () => {
    const { mockDao, batchOps } = makeDao();
    const router = createPostsRoutes(mockDao as FirestoreDAO);
    return { router, batchOps };
  };

  const scheduledFor = new Date(Date.now() + 3_600_000).toISOString();

  it.each([
    ['no content and no media', {}, 'INVALID_POST_DATA'],
    ['more than 10 media items', { media: Array.from({ length: 11 }, (_, i) => ({ url: `https://img/${i}.jpg` })) }, 'TOO_MUCH_MEDIA'],
  ])('rejects a post with %s', async (_label: string, extra: Record<string, unknown>, code: string) => {
    const { router, batchOps } = setupRouter();
    const res = await invokeRoute(router, {
      method: 'POST',
      url: '/schedule',
      body: { posts: [{ id: '1', accountId: 'acc1', scheduledFor, ...extra }] },
    });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe(code);
    expect(batchOps).toHaveLength(0);
  });

  it('saves content-only, media-only and content+media posts with their media', async () => {
    const { router, batchOps } = setupRouter();
    const payload = {
      posts: [
        { id: '1', accountId: 'acc1', scheduledFor, content: 'text only' },
        { id: '2', accountId: 'acc1', scheduledFor, media: [{ url: 'https://img/1.jpg' }] },
        {
          id: '3',
          accountId: 'acc1',
          scheduledFor,
          content: 'Post with image',
          media: [{ url: 'https://img/a.jpg', type: 'image' }, { url: 'https://img/b.jpg', type: 'image' }],
        },
      ],
    };

    const res = await invokeRoute(router, { method: 'POST', url: '/schedule', body: payload });

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(3);
    const saved = (id: string): { content?: string; media: Array<{ url: string }> } => batchOps.find(op => op.data.id === id)?.data;
    expect(saved('1').content).toBe('text only');
    expect(saved('2').media.map((m: { url: string }) => m.url)).toEqual(['https://img/1.jpg']);
    expect(saved('3').content).toBe('Post with image');
    expect(saved('3').media.map((m: { url: string }) => m.url)).toEqual(['https://img/a.jpg', 'https://img/b.jpg']);
  });
});
