/**
 * GET /billing/status must report the effective user's plan, so admins impersonating
 * a customer see the customer's subscription, not their own.
 */
import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { createBillingRoutes } from '../routes/billing';
import { FirestoreDAO, UserProfile } from '../dao/firestore';

jest.mock('stripe', () => jest.fn(() => ({})));
jest.mock('../services/slackAlerts', () => ({ alertPaymentFailed: jest.fn() }));

let mockEffectiveUserId: string | undefined;
jest.mock('../middleware/auth', () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction): void => {
    const authReq = req as Request & { user: { uid: string }; effectiveUserId?: string };
    authReq.user = { uid: 'admin-1' };
    authReq.effectiveUserId = mockEffectiveUserId;
    next();
  },
}));

const PROFILES: Record<string, Partial<UserProfile>> = {
  'admin-1': { userId: 'admin-1', subscription: { status: 'inactive' } as UserProfile['subscription'] },
  'customer-1': { userId: 'customer-1', subscription: { status: 'active', plan: 'professional' } as UserProfile['subscription'] },
};

function buildApp(): { app: express.Application; getUserProfile: jest.Mock } {
  const getUserProfile = jest.fn(async (uid: string) => (PROFILES[uid] as UserProfile) || null);
  const app = express();
  app.use('/billing', createBillingRoutes({ getUserProfile } as unknown as FirestoreDAO));
  return { app, getUserProfile };
}

describe('GET /billing/status', () => {
  test('returns the impersonated customer subscription', async () => {
    mockEffectiveUserId = 'customer-1';
    const { app, getUserProfile } = buildApp();

    const res = await request(app).get('/billing/status');

    expect(res.status).toBe(200);
    expect(getUserProfile).toHaveBeenCalledWith('customer-1');
    expect(res.body.subscription).toEqual({ status: 'active', plan: 'professional' });
  });

  test('falls back to the signed-in user when not impersonating', async () => {
    mockEffectiveUserId = undefined;
    const { app, getUserProfile } = buildApp();

    const res = await request(app).get('/billing/status');

    expect(getUserProfile).toHaveBeenCalledWith('admin-1');
    expect(res.body.subscription).toEqual({ status: 'inactive' });
  });
});
