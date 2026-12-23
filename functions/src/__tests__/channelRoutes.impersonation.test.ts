/**
 * Admin impersonation: channel routes must read/write the impersonated user's
 * data (effectiveUserId), not the admin's own uid.
 */
import { Request, Response, Router } from 'express';
import { createBlueskyRoutes } from '../routes/bluesky';
import { createMastodonRoutes } from '../routes/mastodon';
import { createFacebookRoutes } from '../routes/facebook';
import { FirestoreDAO } from '../dao/firestore';

jest.mock('../dao/firestore');
jest.mock('../clients/blueskyClient');
jest.mock('../clients/mastodonClient');
jest.mock('../clients/facebookClient');
jest.mock('../middleware/auth', () => ({ requireAuth: jest.fn() }));
jest.mock('../middleware/rateLimiter', () => ({
  strictRateLimit: jest.fn(),
  standardRateLimit: jest.fn(),
  lenientRateLimit: jest.fn(),
  authRateLimit: jest.fn(),
}));
jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

type Handler = (req: Request, res: Response) => Promise<void>;
interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: Handler }> };
}
interface MockResponse {
  status: jest.Mock;
  json: jest.Mock;
}

const ADMIN_ID = 'adminUser12345678901234';
const TARGET_ID = 'targetUser1234567890123';
const ACCOUNT_ID = `${TARGET_ID}_acc1`;

const mockDAO = {
  getBlueskyAccount: jest.fn(),
  getBlueskyPosts: jest.fn(),
  getUserBlueskyAccounts: jest.fn(),
  getMastodonAccount: jest.fn(),
  getMastodonPosts: jest.fn(),
  getUserMastodonAccounts: jest.fn(),
  getUserFacebookPages: jest.fn(),
  getChannelAccountLimits: jest.fn(),
};

async function call(router: Router, method: string, path: string, query: Record<string, string> = {}): Promise<MockResponse> {
  const layer = (router.stack as unknown as RouteLayer[]).find(
    (l: RouteLayer) => l.route?.path === path && l.route.methods[method],
  );
  if (!layer?.route) throw new Error(`route ${method} ${path} not found`);
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;
  const res: MockResponse = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  const req = {
    body: {}, query, params: {}, user: { uid: ADMIN_ID }, effectiveUserId: TARGET_ID, isImpersonating: true,
  } as unknown as Request;
  await handler(req, res as unknown as Response);
  return res;
}

describe('channel routes honour effectiveUserId while impersonating', () => {
  const dao = mockDAO as unknown as FirestoreDAO;

  beforeEach(() => {
    jest.clearAllMocks();
    mockDAO.getChannelAccountLimits.mockResolvedValue({ current: 0, limit: 5, canAddMore: true });
    mockDAO.getBlueskyAccount.mockResolvedValue({ userId: TARGET_ID });
    mockDAO.getMastodonAccount.mockResolvedValue({ userId: TARGET_ID });
    mockDAO.getBlueskyPosts.mockResolvedValue([]);
    mockDAO.getMastodonPosts.mockResolvedValue([]);
    mockDAO.getUserBlueskyAccounts.mockResolvedValue([]);
    mockDAO.getUserMastodonAccounts.mockResolvedValue([]);
    mockDAO.getUserFacebookPages.mockResolvedValue([]);
  });

  test.each([
    ['bluesky', createBlueskyRoutes],
    ['mastodon', createMastodonRoutes],
  ])('%s GET /posts returns the impersonated user\'s account posts', async (_name: string, create: (d: FirestoreDAO) => Router) => {
    const res = await call(create(dao), 'get', '/posts', { accountId: ACCOUNT_ID });

    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ posts: [] }));
  });

  test('bluesky GET /accounts lists the impersonated user\'s accounts', async () => {
    await call(createBlueskyRoutes(dao), 'get', '/accounts');
    expect(mockDAO.getUserBlueskyAccounts).toHaveBeenCalledWith(TARGET_ID);
  });

  test('mastodon GET /accounts lists the impersonated user\'s accounts', async () => {
    await call(createMastodonRoutes(dao), 'get', '/accounts');
    expect(mockDAO.getUserMastodonAccounts).toHaveBeenCalledWith(TARGET_ID);
  });

  test('facebook GET /pages lists the impersonated user\'s pages', async () => {
    await call(createFacebookRoutes(dao), 'get', '/pages');
    expect(mockDAO.getUserFacebookPages).toHaveBeenCalledWith(TARGET_ID);
  });
});
