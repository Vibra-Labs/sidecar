import request from 'supertest';
import express, { Express, NextFunction, Request, Response } from 'express';
import { createAiRoutes } from '../routes/ai';
import { AIAnalysisService } from '../services/aiAnalysis';
import { createConfigRoutes } from '../routes/admin/config';
import { FirestoreDAO } from '../dao/firestore';
import { generateJSON, isAIConfigured, AIClientError } from '../services/aiClient';
import { normalizeAIModelConfig, lightModelOptions } from '../services/aiModelConfig';
import { AI_MODELS } from '../config/aiModels';
import { UsageCheckUnavailableError } from '../utils/errors';

jest.mock('../services/aiClient', () => {
  const actual = jest.requireActual('../services/aiClient');
  return { ...actual, generateJSON: jest.fn(), isAIConfigured: jest.fn(() => true) };
});
jest.mock('../services/aiAnalysis');
// Tests can set this to simulate an admin impersonating user-1
let mockIsImpersonating = false;
jest.mock('../middleware/auth', () => ({
  requireAuth: (req: Request & { user?: unknown; effectiveUserId?: string; isImpersonating?: boolean }, _res: Response, next: NextFunction) => {
    req.user = { uid: mockIsImpersonating ? 'admin-1' : 'user-1', email: 'admin@example.com' };
    req.effectiveUserId = 'user-1';
    req.isImpersonating = mockIsImpersonating;
    next();
  },
}));
jest.mock('../middleware/rateLimiter', () => {
  const pass = (_req: Request, _res: Response, next: NextFunction): void => next();
  return {
    aiRateLimit: pass,
    adminRateLimit: pass,
    createRateLimit: () => pass,
    ipKeyGenerator: () => 'ip',
  };
});

const mockGenerateJSON = generateJSON as jest.MockedFunction<typeof generateJSON>;
const mockIsAIConfigured = isAIConfigured as jest.MockedFunction<typeof isAIConfigured>;
const MockAIAnalysisService = AIAnalysisService as jest.MockedClass<typeof AIAnalysisService>;

interface PremiumUsageMock {
  checkContentGenerationLimit: jest.Mock;
  incrementContentGenerationUsage: jest.Mock;
  reserveTextImprovement: jest.Mock;
  releaseTextImprovement: jest.Mock;
}

/** Premium usage tracked by AIAnalysisService (billing-period quota). */
function mockPremiumUsage(overrides: Partial<PremiumUsageMock> = {}): PremiumUsageMock {
  const usage: PremiumUsageMock = {
    checkContentGenerationLimit: jest.fn().mockResolvedValue({ allowed: true, remaining: 100, used: 80, limit: 180 }),
    incrementContentGenerationUsage: jest.fn().mockResolvedValue(undefined),
    reserveTextImprovement: jest.fn().mockResolvedValue({ reserved: true, used: 1, remaining: 1999, limit: 2000, periodEnd: '2026-11-01' }),
    releaseTextImprovement: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  MockAIAnalysisService.mockImplementation(() => usage as unknown as AIAnalysisService);
  return usage;
}

const brandProfile = {
  userId: 'user-1',
  brandName: 'Bean There Coffee',
  description: 'Neighborhood coffee roaster',
  setupCompleted: true,
  targetAudience: 'Remote workers',
  tone: 'friendly',
  writingStyle: 'conversational',
  contentPillars: ['brewing tips', 'single-origin beans'],
  topicsToFocus: [],
  topicsToAvoid: ['politics'],
  callToActionStyle: 'subtle',
  hashtagStrategy: 'minimal',
};

function aiResult(data: unknown): Awaited<ReturnType<typeof generateJSON>> {
  return { data, usage: { inputTokens: 1, outputTokens: 1 }, model: 'gemini-3.8-flash', provider: 'gemini' };
}

function createDao(overrides: Record<string, unknown> = {}): FirestoreDAO {
  return {
    getBrandProfile: jest.fn().mockResolvedValue(brandProfile),
    getConfigDoc: jest.fn().mockResolvedValue({ provider: 'gemini', geminiModel: 'gemini-3-pro-preview' }),
    getConfig: jest.fn().mockResolvedValue(null),
    setConfig: jest.fn().mockResolvedValue(undefined),
    addAdminAuditLog: jest.fn().mockResolvedValue(undefined),
    isPremiumUser: jest.fn().mockResolvedValue(false),
    getUserBillingPeriod: jest.fn().mockResolvedValue({ periodEnd: new Date('2026-11-01T00:00:00Z') }),
    canUseFreeTierContentGeneration: jest.fn().mockResolvedValue({ allowed: true, remaining: 5 }),
    incrementFreeTierContentGeneration: jest.fn().mockResolvedValue(undefined),
    getFreeTierUsage: jest.fn().mockResolvedValue({ postsRemaining: 4 }),
    reserveFreeTierImprovement: jest.fn().mockResolvedValue({ reserved: true, remaining: 9 }),
    releaseFreeTierImprovement: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as FirestoreDAO;
}

function buildApp(dao: FirestoreDAO): Express {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/ai', createAiRoutes(dao));
  const allowAdmin = async (_req: Request, _res: Response, next: NextFunction): Promise<void> => next();
  app.use('/admin', createConfigRoutes(dao, allowAdmin));
  return app;
}

beforeEach(() => {
  mockGenerateJSON.mockReset();
  mockIsAIConfigured.mockReturnValue(true);
  mockIsImpersonating = false;
});

describe('POST /ai/generate-single-post', () => {
  it('sends brand context and the admin model (upgraded if retired) to aiClient', async () => {
    const dao = createDao();
    mockGenerateJSON.mockResolvedValue(aiResult({ post: 'Our Ethiopian beans just landed. What brew method do you use?' }));

    const res = await request(buildApp(dao)).post('/ai/generate-single-post').send({ accountId: 'acc-1' });

    expect(res.status).toBe(200);
    expect(res.body.post).toBe('Our Ethiopian beans just landed. What brew method do you use?');
    expect(res.body.metadata.postsRemaining).toBe(4);
    const opts = mockGenerateJSON.mock.calls[0][0];
    expect(opts.provider).toBe('gemini');
    expect(opts.model).toBe(AI_MODELS.GEMINI_DEFAULT);
    expect(opts.prompt).toContain('Bean There Coffee');
    expect(dao.incrementFreeTierContentGeneration).toHaveBeenCalledWith('user-1', 1);
  });

  it('wraps the user prompt and caps length to the platform', async () => {
    mockGenerateJSON.mockResolvedValue(aiResult({ post: 'ok post' }));
    await request(buildApp(createDao())).post('/ai/generate-single-post')
      .send({ accountId: 'acc-1', prompt: 'Announce the latte', platform: 'bluesky', maxLength: 500 });

    const { prompt } = mockGenerateJSON.mock.calls[0][0];
    expect(prompt).toContain('<user_request>\nAnnounce the latte\n</user_request>');
    expect(prompt).toContain('300 characters');
  });

  it('trims an over-long post at a word boundary, never with "..."', async () => {
    const longPost = 'Fresh beans every morning. '.repeat(30).trim();
    mockGenerateJSON.mockResolvedValue(aiResult({ post: longPost }));

    const res = await request(buildApp(createDao())).post('/ai/generate-single-post')
      .send({ accountId: 'acc-1', maxLength: 100 });

    expect(res.status).toBe(200);
    expect(res.body.post.length).toBeLessThanOrEqual(100);
    expect(res.body.post.endsWith('...')).toBe(false);
    expect(res.body.post.endsWith('.')).toBe(true);
  });

  it('returns an error (and charges nothing) when the model output is unusable', async () => {
    const dao = createDao();
    mockGenerateJSON.mockResolvedValue(aiResult({ unexpected: true }));

    const res = await request(buildApp(dao)).post('/ai/generate-single-post').send({ accountId: 'acc-1' });

    expect(res.status).toBe(502);
    expect(res.body.code).toBe('GENERATION_FAILED');
    expect(dao.incrementFreeTierContentGeneration).not.toHaveBeenCalled();
  });

  it('maps AI client failures (bad JSON, upstream errors) to 502', async () => {
    mockGenerateJSON.mockRejectedValue(new AIClientError('AI returned invalid JSON'));
    const res = await request(buildApp(createDao())).post('/ai/generate-single-post').send({ accountId: 'acc-1' });
    expect(res.status).toBe(502);
    expect(res.body.code).toBe('AI_UPSTREAM_ERROR');
  });

  it('rejects an oversized prompt before calling the model', async () => {
    const res = await request(buildApp(createDao())).post('/ai/generate-single-post')
      .send({ accountId: 'acc-1', prompt: 'x'.repeat(2001) });
    expect(res.status).toBe(400);
    expect(mockGenerateJSON).not.toHaveBeenCalled();
  });

  it('returns 503 when no AI provider is configured', async () => {
    mockIsAIConfigured.mockReturnValue(false);
    const res = await request(buildApp(createDao())).post('/ai/generate-single-post').send({ accountId: 'acc-1' });
    expect(res.status).toBe(503);
  });
});

describe('POST /ai/analyze-image', () => {
  const image = Buffer.from('fake-image-bytes-for-testing').toString('base64');

  it('sends the image and returns up to 3 suggestions', async () => {
    const dao = createDao({ isPremiumUser: jest.fn().mockResolvedValue(true) });
    mockGenerateJSON.mockResolvedValue(aiResult({ suggestions: ['"Latte art Monday"', 'Two', 'Three', 'Four'] }));

    const res = await request(buildApp(dao)).post('/ai/analyze-image').send({ image, mimeType: 'image/png' });

    expect(res.status).toBe(200);
    expect(res.body.suggestions).toEqual(['Latte art Monday', 'Two', 'Three']);
    const opts = mockGenerateJSON.mock.calls[0][0];
    expect(opts.imageDataUrl).toBe(`data:image/png;base64,${image}`);
    expect(opts.prompt).toContain('Bean There Coffee');
  });

  it('returns an error instead of fake captions when the model gives nothing usable', async () => {
    const dao = createDao({ isPremiumUser: jest.fn().mockResolvedValue(true) });
    mockGenerateJSON.mockResolvedValue(aiResult({ suggestions: [] }));

    const res = await request(buildApp(dao)).post('/ai/analyze-image').send({ image, mimeType: 'image/png' });

    expect(res.status).toBe(502);
    expect(res.body.code).toBe('AI_EMPTY_RESPONSE');
  });
});

describe('POST /ai/improve-text', () => {
  const originalText = 'we got new beans in today, come by and try them out';

  it('wraps the draft and filters out near-copies of the original', async () => {
    mockGenerateJSON.mockResolvedValue(aiResult({
      suggestions: [originalText, 'New beans just landed. Stop by and taste the difference.', 'Today only: a fresh single-origin on the bar.'],
    }));

    const res = await request(buildApp(createDao())).post('/ai/improve-text').send({ originalText, improvements: ['clarity'] });

    expect(res.status).toBe(200);
    expect(res.body.suggestions).toHaveLength(2);
    expect(res.body.suggestions).not.toContain(originalText);
    expect(mockGenerateJSON.mock.calls[0][0].prompt).toContain(`<post_draft>\n${originalText}\n</post_draft>`);
  });

  it('releases the reservation when every suggestion is unusable', async () => {
    const dao = createDao();
    mockGenerateJSON.mockResolvedValue(aiResult({ suggestions: [originalText] }));

    const res = await request(buildApp(dao)).post('/ai/improve-text').send({ originalText });

    expect(res.status).toBe(502);
    expect(res.body.code).toBe('IMPROVEMENT_FAILED');
    expect(dao.releaseFreeTierImprovement).toHaveBeenCalledWith('user-1');
  });

  it('releases the reservation on upstream errors', async () => {
    const dao = createDao();
    mockGenerateJSON.mockRejectedValue(new AIClientError('Gemini request failed (500)', 500));

    const res = await request(buildApp(dao)).post('/ai/improve-text').send({ originalText });

    expect(res.status).toBe(502);
    expect(dao.releaseFreeTierImprovement).toHaveBeenCalled();
  });
});

describe('AI usage limits on routes', () => {
  const originalText = 'we got new beans in today, come by and try them out';

  describe('POST /ai/generate-single-post', () => {
    it('blocks a free user who used all free posts, before calling the model or charging', async () => {
      const dao = createDao({
        canUseFreeTierContentGeneration: jest.fn().mockResolvedValue({ allowed: false, remaining: 0, message: 'Out of free posts' }),
      });

      const res = await request(buildApp(dao)).post('/ai/generate-single-post').send({ accountId: 'acc-1' });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FREE_TIER_CONTENT_EXHAUSTED');
      expect(dao.canUseFreeTierContentGeneration).toHaveBeenCalledWith('user-1', 1);
      expect(mockGenerateJSON).not.toHaveBeenCalled();
      expect(dao.incrementFreeTierContentGeneration).not.toHaveBeenCalled();
    });

    it('blocks a premium user over the billing-period quota (429), before calling the model', async () => {
      const usage = mockPremiumUsage({
        checkContentGenerationLimit: jest.fn().mockResolvedValue({ allowed: false, remaining: 0, used: 180, limit: 180 }),
      });
      const dao = createDao({ isPremiumUser: jest.fn().mockResolvedValue(true) });

      const res = await request(buildApp(dao)).post('/ai/generate-single-post').send({ accountId: 'acc-1' });

      expect(res.status).toBe(429);
      expect(res.body.code).toBe('CONTENT_LIMIT_EXCEEDED');
      expect(usage.checkContentGenerationLimit).toHaveBeenCalledWith('user-1', dao, 1, new Date('2026-11-01T00:00:00Z'));
      expect(mockGenerateJSON).not.toHaveBeenCalled();
      expect(usage.incrementContentGenerationUsage).not.toHaveBeenCalled();
    });

    it('returns 503 "try again" (not limit exceeded) when the premium usage check is unavailable', async () => {
      mockPremiumUsage({
        checkContentGenerationLimit: jest.fn().mockRejectedValue(new UsageCheckUnavailableError()),
      });
      const dao = createDao({ isPremiumUser: jest.fn().mockResolvedValue(true) });

      const res = await request(buildApp(dao)).post('/ai/generate-single-post').send({ accountId: 'acc-1' });

      expect(res.status).toBe(503);
      expect(res.body.code).toBe('USAGE_CHECK_UNAVAILABLE');
      expect(mockGenerateJSON).not.toHaveBeenCalled();
    });

    it('charges a premium user against the billing-period quota, not the free tier', async () => {
      const usage = mockPremiumUsage();
      const dao = createDao({ isPremiumUser: jest.fn().mockResolvedValue(true) });
      mockGenerateJSON.mockResolvedValue(aiResult({ post: 'Fresh beans today.' }));

      const res = await request(buildApp(dao)).post('/ai/generate-single-post').send({ accountId: 'acc-1' });

      expect(res.status).toBe(200);
      expect(dao.canUseFreeTierContentGeneration).not.toHaveBeenCalled();
      expect(usage.incrementContentGenerationUsage).toHaveBeenCalledWith('user-1', dao, 1, new Date('2026-11-01T00:00:00Z'));
      expect(dao.incrementFreeTierContentGeneration).not.toHaveBeenCalled();
    });

    it('does not use up the user\'s credits while an admin is impersonating', async () => {
      mockIsImpersonating = true;
      const dao = createDao();
      mockGenerateJSON.mockResolvedValue(aiResult({ post: 'Fresh beans today.' }));

      const res = await request(buildApp(dao)).post('/ai/generate-single-post').send({ accountId: 'acc-1' });

      expect(res.status).toBe(200);
      expect(dao.getBrandProfile).toHaveBeenCalledWith('user-1', 'acc-1', false);
      expect(dao.incrementFreeTierContentGeneration).not.toHaveBeenCalled();
    });
  });

  describe('POST /ai/improve-text', () => {
    it('blocks a free user with no improvements left, before calling the model', async () => {
      const dao = createDao({ reserveFreeTierImprovement: jest.fn().mockResolvedValue({ reserved: false, used: 10, remaining: 0 }) });

      const res = await request(buildApp(dao)).post('/ai/improve-text').send({ originalText });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FREE_TIER_IMPROVEMENTS_EXHAUSTED');
      expect(mockGenerateJSON).not.toHaveBeenCalled();
      expect(dao.releaseFreeTierImprovement).not.toHaveBeenCalled();
    });

    it('blocks a premium user at the safety cap (429), before calling the model', async () => {
      const usage = mockPremiumUsage({
        reserveTextImprovement: jest.fn().mockResolvedValue({ reserved: false, used: 2000, remaining: 0, limit: 2000, periodEnd: '2026-11-01' }),
      });
      const dao = createDao({ isPremiumUser: jest.fn().mockResolvedValue(true) });

      const res = await request(buildApp(dao)).post('/ai/improve-text').send({ originalText });

      expect(res.status).toBe(429);
      expect(res.body.code).toBe('IMPROVEMENT_LIMIT_EXCEEDED');
      expect(dao.reserveFreeTierImprovement).not.toHaveBeenCalled();
      expect(mockGenerateJSON).not.toHaveBeenCalled();
      expect(usage.releaseTextImprovement).not.toHaveBeenCalled();
    });

    it('releases a premium reservation when the model fails', async () => {
      const usage = mockPremiumUsage();
      const dao = createDao({ isPremiumUser: jest.fn().mockResolvedValue(true) });
      mockGenerateJSON.mockRejectedValue(new AIClientError('Gemini request failed (500)', 500));

      const res = await request(buildApp(dao)).post('/ai/improve-text').send({ originalText });

      expect(res.status).toBe(502);
      expect(usage.releaseTextImprovement).toHaveBeenCalledWith('user-1', dao, new Date('2026-11-01T00:00:00Z'));
    });
  });
});

describe('admin AI model config', () => {
  const originalEnv = process.env;
  afterEach(() => {
    process.env = originalEnv;
  });

  it('light model prefers Gemini and uses OpenAI only when Gemini is not configured', () => {
    process.env = { ...originalEnv, GEMINI_API_KEY: 'g', OPENAI_API_KEY: 'o' };
    expect(lightModelOptions()).toEqual({ provider: 'gemini', model: AI_MODELS.GEMINI_LIGHT });
    process.env = { ...originalEnv, GEMINI_API_KEY: '', OPENAI_API_KEY: 'o' };
    expect(lightModelOptions()).toEqual({ provider: 'openai', model: AI_MODELS.OPENAI_LIGHT });
  });

  it('defaults to Gemini and upgrades retired stored models', () => {
    expect(normalizeAIModelConfig(null)).toEqual({
      provider: 'gemini',
      openaiModel: AI_MODELS.OPENAI_DEFAULT,
      geminiModel: AI_MODELS.GEMINI_DEFAULT,
    });
    expect(normalizeAIModelConfig({ provider: 'openai', openaiModel: 'gpt-4o-mini' }).openaiModel).toBe(AI_MODELS.OPENAI_DEFAULT);
  });

  it('GET shows stale stored values as the current models, plus the option list', async () => {
    const dao = createDao({ getConfig: jest.fn().mockResolvedValue({ provider: 'gemini', geminiModel: 'gemini-3-pro-preview', openaiModel: 'gpt-4o-mini' }) });
    const res = await request(buildApp(dao)).get('/admin/ai-model');

    expect(res.status).toBe(200);
    expect(res.body.geminiModel).toBe(AI_MODELS.GEMINI_DEFAULT);
    expect(res.body.openaiModel).toBe(AI_MODELS.OPENAI_DEFAULT);
  });

  it('POST rejects unknown models and saves valid ones', async () => {
    const dao = createDao();
    const app = buildApp(dao);

    const bad = await request(app).post('/admin/ai-model').send({ provider: 'gemini', geminiModel: 'gemini-2.0-flash-exp' });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('INVALID_MODEL');

    const good = await request(app).post('/admin/ai-model').send({ provider: 'gemini', geminiModel: 'gemini-3.8-flash' });
    expect(good.status).toBe(200);
    expect(dao.setConfig).toHaveBeenCalledWith('ai-model', expect.objectContaining({
      provider: 'gemini',
      geminiModel: 'gemini-3.8-flash',
      openaiModel: AI_MODELS.OPENAI_DEFAULT,
    }));
  });
});
