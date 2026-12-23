import express, { Express, NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { createAnalysisRoutes } from '../routes/analysis';
import { AIAnalysisService } from '../services/aiAnalysis';
import { FirestoreDAO } from '../dao/firestore';

jest.mock('../middleware/auth', () => ({
  requireAuth: (req: Request & { user?: unknown; effectiveUserId?: string }, _res: Response, next: NextFunction) => {
    req.user = { uid: 'user-1' };
    req.effectiveUserId = 'user-1';
    next();
  },
}));
jest.mock('../middleware/rateLimiter', () => {
  const pass = (_req: Request, _res: Response, next: NextFunction): void => next();
  return { aiRateLimit: pass, standardRateLimit: pass };
});
jest.mock('../services/aiClient', () => ({
  ...jest.requireActual('../services/aiClient'),
  isAIConfigured: (): boolean => true,
}));
jest.mock('../services/slackAlerts', () => ({ alertAIGenerationFailed: jest.fn() }));
jest.mock('../services/aiAnalysis');

const PERIOD_END: Date = new Date('2026-11-05T16:05:30Z');
const RECENT: Date = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

type UsageCheck = { allowed: boolean; remaining: number; used: number; limit: number };
const allowed = (limit: number): UsageCheck => ({ allowed: true, remaining: limit, used: 0, limit });
const exhausted = (limit: number): UsageCheck => ({ allowed: false, remaining: 0, used: limit, limit });

function createDao(latestAnalysis: unknown): Record<string, jest.Mock> {
  return {
    getThreadsAccount: jest.fn().mockResolvedValue({ userId: 'user-1', handle: 'me' }),
    getAiModelConfig: jest.fn().mockResolvedValue({}),
    isPremiumUser: jest.fn().mockResolvedValue(true),
    getUserBillingPeriod: jest.fn().mockResolvedValue({ periodStart: null, periodEnd: PERIOD_END, isActive: true }),
    getBrandProfile: jest.fn().mockResolvedValue({ setupCompleted: true }),
    getThreadsPosts: jest.fn().mockResolvedValue([{ id: 'p1', text: 'hello' }]),
    getLatestAiAnalysisByAccount: jest.fn().mockResolvedValue(latestAnalysis),
    addAiAnalysisResult: jest.fn().mockResolvedValue(undefined),
  };
}

function buildApp(dao: Record<string, jest.Mock>): Express {
  const app = express();
  app.use(express.json());
  app.use('/analysis', createAnalysisRoutes(dao as unknown as FirestoreDAO));
  return app;
}

const service = AIAnalysisService.prototype as unknown as Record<string, jest.Mock>;

describe('POST /analysis/ai-with-content usage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    service.checkContentGenerationLimit.mockResolvedValue(allowed(180));
    service.generateAnalysis.mockResolvedValue({ summary: 'fresh' });
    service.generateContentSuggestions.mockResolvedValue([{ text: 'a' }, { text: 'b' }]);
    service.incrementUsage.mockResolvedValue(undefined);
    service.incrementContentGenerationUsage.mockResolvedValue(undefined);
    service.trackUserActivity.mockResolvedValue(undefined);
  });

  it('generates posts when a recent analysis exists, even with no analyses left', async () => {
    // Mirrors the real check: asking for 0 analyses is allowed even at the limit
    service.checkUsageLimit.mockImplementation(async (_u: string, _d: unknown, _t: string, requested: number) =>
      requested > 0 ? exhausted(12) : { allowed: true, remaining: 0, used: 12, limit: 12 });
    const dao = createDao({ analysis: { summary: 'old' }, createdAt: { toDate: (): Date => RECENT } });

    const res = await request(buildApp(dao)).post('/analysis/ai-with-content').send({ accountId: 'acc-1', postCount: 2 });

    expect(res.status).toBe(200);
    expect(service.generateAnalysis).not.toHaveBeenCalled();
    expect(service.incrementUsage).not.toHaveBeenCalledWith('user-1', dao, 'analysis', expect.anything(), expect.anything());
    expect(service.incrementContentGenerationUsage).toHaveBeenCalledWith('user-1', dao, 2, PERIOD_END);
  });

  it('blocks with 429 when a new analysis is needed and none are left', async () => {
    service.checkUsageLimit.mockResolvedValue(exhausted(12));
    const dao = createDao(null);

    const res = await request(buildApp(dao)).post('/analysis/ai-with-content').send({ accountId: 'acc-1', postCount: 2 });

    expect(res.status).toBe(429);
    expect(res.body.code).toBe('USAGE_LIMIT_EXCEEDED');
    expect(service.generateContentSuggestions).not.toHaveBeenCalled();
  });

  it('charges one analysis when it runs a new analysis', async () => {
    service.checkUsageLimit.mockResolvedValue(allowed(12));
    const dao = createDao(null);

    const res = await request(buildApp(dao)).post('/analysis/ai-with-content').send({ accountId: 'acc-1', postCount: 2 });

    expect(res.status).toBe(200);
    expect(service.generateAnalysis).toHaveBeenCalled();
    expect(service.incrementUsage).toHaveBeenCalledWith('user-1', dao, 'analysis', 1, PERIOD_END);
  });
});
