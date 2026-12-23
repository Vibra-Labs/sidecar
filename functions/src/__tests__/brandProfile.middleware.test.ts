import express, { Express, NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { requireBrandProfile } from '../middleware/brandProfile';
import { AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO } from '../dao/firestore';
import { createAnalysisRoutes } from '../routes/analysis';
import { createAiRoutes } from '../routes/ai';

jest.mock('../middleware/auth', () => ({
  requireAuth: (req: Request & { user?: unknown; effectiveUserId?: string }, _res: Response, next: NextFunction) => {
    req.user = { uid: 'user-1' };
    req.effectiveUserId = 'user-1';
    next();
  },
}));
jest.mock('../services/aiAnalysis');
jest.mock('../middleware/rateLimiter', () => {
  const pass = (_req: Request, _res: Response, next: NextFunction): void => next();
  return { aiRateLimit: pass, standardRateLimit: pass };
});

interface MiddlewareDao {
  getBrandProfile: jest.Mock;
  isPremiumUser: jest.Mock;
}

interface FakeResponse {
  status: jest.Mock;
  json: jest.Mock;
}

function makeDao(profile: unknown): MiddlewareDao {
  return {
    getBrandProfile: profile instanceof Error ? jest.fn().mockRejectedValue(profile) : jest.fn().mockResolvedValue(profile),
    isPremiumUser: jest.fn().mockResolvedValue(true),
  };
}

async function runMiddleware(
  dao: MiddlewareDao,
  req: Partial<AuthenticatedRequest>
): Promise<{ res: FakeResponse; next: jest.Mock }> {
  const res: FakeResponse = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  const next = jest.fn();
  await requireBrandProfile(dao as unknown as FirestoreDAO)(
    { body: {}, query: {}, ...req } as AuthenticatedRequest,
    res as unknown as Response,
    next
  );
  return { res, next };
}

describe('requireBrandProfile middleware', () => {
  it('lets the request through when the brand profile is set up', async () => {
    const { res, next } = await runMiddleware(makeDao({ setupCompleted: true }), { user: { uid: 'u1' } as AuthenticatedRequest['user'] });
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', null],
    ['not completed', { setupCompleted: false }],
  ])('blocks with 400 BRAND_PROFILE_REQUIRED when the profile is %s', async (_label: string, profile: unknown) => {
    const { res, next } = await runMiddleware(makeDao(profile), { user: { uid: 'u1' } as AuthenticatedRequest['user'] });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'BRAND_PROFILE_REQUIRED' }));
    expect(next).not.toHaveBeenCalled();
  });

  it('looks up the impersonated user and the requested account (body before query)', async () => {
    const dao = makeDao({ setupCompleted: true });
    await runMiddleware(dao, {
      user: { uid: 'admin-1' } as AuthenticatedRequest['user'],
      effectiveUserId: 'customer-1',
      body: { accountId: 'body-account' },
      query: { accountId: 'query-account' },
    });
    expect(dao.getBrandProfile).toHaveBeenCalledWith('customer-1', 'body-account');

    await runMiddleware(dao, { user: { uid: 'u1' } as AuthenticatedRequest['user'], query: { accountId: 'query-account' } });
    expect(dao.getBrandProfile).toHaveBeenLastCalledWith('u1', 'query-account');
  });

  it('fails closed with 500 when the lookup throws', async () => {
    const { res, next } = await runMiddleware(makeDao(new Error('db down')), { user: { uid: 'u1' } as AuthenticatedRequest['user'] });
    expect(res.status).toHaveBeenCalledWith(500);
    expect(next).not.toHaveBeenCalled();
  });
});

describe('AI generation routes require a brand profile', () => {
  let dao: MiddlewareDao;
  let app: Express;

  beforeEach(() => {
    dao = makeDao(null);
    app = express();
    app.use(express.json());
    app.use('/analysis', createAnalysisRoutes(dao as unknown as FirestoreDAO));
    app.use('/ai', createAiRoutes(dao as unknown as FirestoreDAO));
  });

  it.each([
    ['/analysis/cold-start', { accountId: 'acc-1', count: 5 }],
    ['/analysis/ai-with-content', { accountId: 'acc-1', postCount: 5 }],
    ['/ai/analyze-image', { accountId: 'acc-1', image: 'x'.repeat(40), mimeType: 'image/jpeg' }],
    ['/ai/generate-single-post', { accountId: 'acc-1' }],
  ])('POST %s is blocked before the handler runs', async (path: string, body: Record<string, unknown>) => {
    const res = await request(app).post(path).send(body);

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('BRAND_PROFILE_REQUIRED');
    expect(dao.getBrandProfile).toHaveBeenCalledWith('user-1', 'acc-1');
    expect(dao.isPremiumUser).not.toHaveBeenCalled();
  });
});
