import express, { Application } from 'express';
import request from 'supertest';

const mockVerifyToken = jest.fn();
jest.mock('firebase-admin', () => ({
  appCheck: () => ({ verifyToken: mockVerifyToken }),
}));

const mockWarn = jest.fn();
jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { warn: (...args: unknown[]) => mockWarn(...args), debug: jest.fn(), info: jest.fn(), error: jest.fn() },
}));

import {
  createAppCheckMiddleware,
  parseAppCheckMode,
  AppCheckMode,
} from '../middleware/appCheck';

function buildApp(mode?: AppCheckMode): Application {
  const app = express();
  app.use(createAppCheckMiddleware(mode ? { mode } : {}));
  app.all('*', (_req, res) => {
    res.json({ success: true });
  });
  return app;
}

describe('App Check middleware', () => {
  const originalMode = process.env.APP_CHECK_MODE;

  beforeEach(() => {
    mockVerifyToken.mockReset();
    mockWarn.mockReset();
    delete process.env.APP_CHECK_MODE;
  });

  afterAll(() => {
    process.env.APP_CHECK_MODE = originalMode;
  });

  describe('parseAppCheckMode', () => {
    it('defaults to off for unset or unknown values', () => {
      expect(parseAppCheckMode(undefined)).toBe('off');
      expect(parseAppCheckMode('')).toBe('off');
      expect(parseAppCheckMode('block')).toBe('off');
    });

    it('accepts monitor and enforce case-insensitively', () => {
      expect(parseAppCheckMode('monitor')).toBe('monitor');
      expect(parseAppCheckMode(' ENFORCE ')).toBe('enforce');
    });
  });

  describe('off mode', () => {
    it('is the default when APP_CHECK_MODE is unset and never verifies', async () => {
      const res = await request(buildApp()).get('/api/posts');
      expect(res.status).toBe(200);
      expect(mockVerifyToken).not.toHaveBeenCalled();
      expect(mockWarn).not.toHaveBeenCalled();
    });

    it('reads APP_CHECK_MODE from the environment', async () => {
      process.env.APP_CHECK_MODE = 'enforce';
      const res = await request(buildApp()).get('/api/posts');
      expect(res.status).toBe(401);
    });
  });

  describe('monitor mode', () => {
    it('passes a valid token through without logging', async () => {
      mockVerifyToken.mockResolvedValue({ appId: 'web' });
      const res = await request(buildApp('monitor')).get('/api/posts').set('X-Firebase-AppCheck', 'good');
      expect(res.status).toBe(200);
      expect(mockVerifyToken).toHaveBeenCalledWith('good');
      expect(mockWarn).not.toHaveBeenCalled();
    });

    it('logs but allows a missing token', async () => {
      const res = await request(buildApp('monitor')).get('/api/posts');
      expect(res.status).toBe(200);
      expect(mockWarn).toHaveBeenCalledWith(
        'App Check token check failed',
        expect.objectContaining({ appCheck: 'missing', mode: 'monitor', path: '/api/posts' })
      );
    });

    it('logs but allows an invalid token', async () => {
      mockVerifyToken.mockRejectedValue(new Error('bad token'));
      const res = await request(buildApp('monitor')).get('/api/posts').set('X-Firebase-AppCheck', 'bad');
      expect(res.status).toBe(200);
      expect(mockWarn).toHaveBeenCalledWith(
        'App Check token check failed',
        expect.objectContaining({ appCheck: 'invalid', mode: 'monitor' })
      );
    });
  });

  describe('enforce mode', () => {
    it('allows a valid token', async () => {
      mockVerifyToken.mockResolvedValue({ appId: 'web' });
      const res = await request(buildApp('enforce')).post('/posts').set('X-Firebase-AppCheck', 'good');
      expect(res.status).toBe(200);
    });

    it('rejects a missing token with 401 APP_CHECK_FAILED', async () => {
      const res = await request(buildApp('enforce')).post('/posts');
      expect(res.status).toBe(401);
      expect(res.body).toEqual(expect.objectContaining({ success: false, code: 'APP_CHECK_FAILED' }));
      expect(typeof res.body.error).toBe('string');
    });

    it('rejects an invalid token with 401', async () => {
      mockVerifyToken.mockRejectedValue(new Error('bad token'));
      const res = await request(buildApp('enforce')).post('/posts').set('X-Firebase-AppCheck', 'bad');
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('APP_CHECK_FAILED');
    });
  });

  describe('skip list (enforce mode, no token)', () => {
    const skipped: Array<[string, string]> = [
      ['GET', '/health'],
      ['GET', '/api/health'],
      ['GET', '/auth/threads/callback'],
      ['GET', '/api/auth/threads/callback'],
      ['GET', '/api/facebook/callback'],
      ['GET', '/mastodon/callback'],
      ['POST', '/api/telegram/webhook'],
      ['POST', '/stripeWebhook'],
      ['GET', '/api/link-in-bio/public/my-slug'],
      ['POST', '/link-in-bio/public/my-slug/click/link1'],
      ['GET', '/api/email-preferences/unsubscribe/user1/token1'],
      ['OPTIONS', '/api/posts'],
    ];

    it.each(skipped)('%s %s is not checked', async (method, path) => {
      const agent = request(buildApp('enforce'));
      const res = await (method === 'POST'
        ? agent.post(path)
        : method === 'OPTIONS'
          ? agent.options(path)
          : agent.get(path));
      expect(res.status).toBe(200);
      expect(mockVerifyToken).not.toHaveBeenCalled();
    });

    it('still checks look-alike paths that are not on the skip list', async () => {
      const app = buildApp('enforce');
      expect((await request(app).get('/api/link-in-bio/pages')).status).toBe(401);
      expect((await request(app).get('/api/email-preferences/status/user1')).status).toBe(401);
      expect((await request(app).get('/api/healthz')).status).toBe(401);
    });
  });
});
