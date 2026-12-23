/**
 * Stripe checkout & billing portal sessions.
 * The webhook links payments back to users via client_reference_id / metadata.firebaseUid,
 * so those fields and the product->price mapping are business-critical.
 */
import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { createBillingRoutes } from '../routes/billing';
import { FirestoreDAO, UserProfile } from '../dao/firestore';

const mockStripe = {
  checkout: { sessions: { create: jest.fn() } },
  billingPortal: { sessions: { create: jest.fn() } },
  customers: { create: jest.fn(), list: jest.fn() },
};

jest.mock('stripe', () => jest.fn(() => mockStripe));
jest.mock('../services/slackAlerts', () => ({ alertPaymentFailed: jest.fn() }));
jest.mock('../middleware/auth', () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction): void => {
    (req as Request & { user: { uid: string } }).user = { uid: 'user1' };
    next();
  },
}));

interface CheckoutArgs {
  customer: string;
  line_items: Array<{ price: string }>;
  client_reference_id: string;
  metadata: Record<string, string>;
  success_url: string;
  subscription_data?: { trial_period_days: number };
}

describe('Billing checkout and portal', () => {
  let app: express.Application;
  let profile: Partial<UserProfile> & { stripeCustomerId?: string };
  let updateUserProfile: jest.Mock;
  const originalEnv = process.env;

  const checkoutArgs = (): CheckoutArgs => mockStripe.checkout.sessions.create.mock.calls[0][0];
  const checkout = (body: Record<string, string>): request.Test =>
    request(app).post('/billing/create-checkout-session').set('Origin', 'https://app.test').send(body);

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = {
      ...originalEnv,
      STRIPE_MODE: 'live',
      FUNCTIONS_EMULATOR: 'false',
      STRIPE_SECRET_KEY: 'sk_test_123',
      STRIPE_PRICE_MONTHLY: 'price_monthly',
      STRIPE_PRICE_ANNUAL: 'price_annual',
      STRIPE_PRICE_MONTHLY_PROMO: 'price_monthly_promo',
      STRIPE_PRICE_ANNUAL_PROMO: 'price_annual_promo',
    };
    profile = { userId: 'user1', email: 'a@b.com', stripeCustomerId: 'cus_1' };
    updateUserProfile = jest.fn(async () => undefined);
    const dao: Partial<FirestoreDAO> = {
      getUserProfile: jest.fn(async () => profile as UserProfile),
      updateUserProfile,
    };
    mockStripe.checkout.sessions.create.mockResolvedValue({ url: 'https://checkout' });
    mockStripe.billingPortal.sessions.create.mockResolvedValue({ url: 'https://portal' });
    mockStripe.customers.list.mockResolvedValue({ data: [] });
    mockStripe.customers.create.mockResolvedValue({ id: 'cus_new' });
    app = express();
    app.use(express.json());
    app.use('/billing', createBillingRoutes(dao as FirestoreDAO));
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  test.each([
    ['monthly', 'price_monthly', { trial_period_days: 7 }],
    ['annual', 'price_annual', { trial_period_days: 7 }],
    ['promo-monthly', 'price_monthly_promo', undefined],
    ['promo-annual', 'price_annual_promo', undefined],
  ])('%s checkout uses %s with trial %j and is tied to the user', async (product, price, trial) => {
    const res = await checkout({ product });

    expect(res.status).toBe(200);
    expect(res.body.url).toBe('https://checkout');
    expect(checkoutArgs()).toMatchObject({
      customer: 'cus_1',
      line_items: [{ price }],
      client_reference_id: 'user1',
      metadata: { firebaseUid: 'user1', product },
    });
    expect(checkoutArgs().subscription_data).toEqual(trial === undefined ? undefined : trial);
  });

  test('rejects unknown products without creating a session', async () => {
    const res = await checkout({ product: 'lifetime-free' });

    expect(res.status).toBe(400);
    expect(mockStripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  test.each([
    ['/app/plans', 'https://app.test/app/plans?status=success'],
    ['https://evil.example/phish', 'https://app.test/app/upgrade?status=success'],
    ['//evil.example', 'https://app.test/app/upgrade?status=success'],
  ])('returnPath %s redirects to %s (no open redirect)', async (returnPath, successUrl) => {
    await checkout({ product: 'monthly', returnPath });

    expect(checkoutArgs().success_url).toBe(successUrl);
  });

  test('creates and saves a Stripe customer for a first-time buyer', async () => {
    profile = { userId: 'user1', email: 'a@b.com' };

    await checkout({ product: 'monthly' });

    expect(mockStripe.customers.create).toHaveBeenCalledWith(expect.objectContaining({ metadata: { firebaseUid: 'user1' } }));
    expect(updateUserProfile).toHaveBeenCalledWith('user1', { stripeCustomerId: 'cus_new' });
    expect(checkoutArgs().customer).toBe('cus_new');
  });

  test('portal returns to /app/upgrade for the user\'s customer', async () => {
    const res = await request(app).get('/billing/portal').set('Origin', 'https://app.test');

    expect(res.status).toBe(200);
    expect(mockStripe.billingPortal.sessions.create).toHaveBeenCalledWith({ customer: 'cus_1', return_url: 'https://app.test/app/upgrade' });
  });

  test('portal with no Stripe customer resets a stale paid status to free', async () => {
    profile = { userId: 'user1', email: 'a@b.com', subscription: { plan: 'professional', status: 'active' } } as typeof profile;

    const res = await request(app).get('/billing/portal').set('Origin', 'https://app.test');

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('SUBSCRIPTION_RESET');
    expect(updateUserProfile).toHaveBeenCalledWith('user1', { subscription: { status: 'inactive', plan: 'free' } });
    expect(mockStripe.billingPortal.sessions.create).not.toHaveBeenCalled();
  });
});
