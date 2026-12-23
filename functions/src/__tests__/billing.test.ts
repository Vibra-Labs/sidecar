/**
 * Stripe webhook -> subscription status / referral lifecycle, and the public sale config.
 * The webhook runs against the real FirestoreDAO + entitlements over an in-memory Firestore,
 * so each test checks what the user actually ends up entitled to.
 */
import express from 'express';
import request from 'supertest';
import { createBillingRoutes } from '../routes/billing';
import { FirestoreDAO } from '../dao/firestore';
import { stripeWebhook } from '../stripe/webhook';
import { FakeFirestore, DocData } from './helpers/fakeFirestore';

const mockState: { db: FakeFirestore } = { db: new FakeFirestore() };
const mockStripe = {
  webhooks: { constructEvent: jest.fn() },
  subscriptions: { retrieve: jest.fn() },
  subscriptionSchedules: { create: jest.fn() },
  paymentIntents: { retrieve: jest.fn() },
  paymentMethods: { retrieve: jest.fn() },
  prices: { retrieve: jest.fn() },
};

jest.mock('stripe', () => jest.fn(() => mockStripe));
jest.mock('firebase-admin/firestore', () => require('./helpers/fakeFirestore').firestoreModuleMock);
jest.mock('firebase-admin', () => ({ firestore: () => mockState.db }));
jest.mock('firebase-functions/v2/https', () => ({
  onRequest: (_options: unknown, handler: unknown) => handler,
}));
jest.mock('firebase-functions/params', () => ({ defineSecret: () => ({ value: () => '' }) }));
jest.mock('../services/slackAlerts', () => ({ alertPaymentFailed: jest.fn() }));

type Handler = (req: unknown, res: unknown) => Promise<void>;
interface WebhookResult { status: number }

const originalEnv = process.env;
let db: FakeFirestore;
let dao: FirestoreDAO;

beforeEach(() => {
  jest.clearAllMocks();
  db = new FakeFirestore();
  mockState.db = db;
  dao = new FirestoreDAO(db.asFirestore());
  process.env = {
    ...originalEnv,
    STRIPE_SECRET_KEY: 'sk_test',
    STRIPE_WEBHOOK_SECRET: 'whsec',
    STRIPE_PRICE_MONTHLY: 'price_monthly',
    STRIPE_PRICE_MONTHLY_PROMO: 'price_monthly_promo',
  };
  mockStripe.paymentIntents.retrieve.mockResolvedValue({ payment_method: null });
});

afterAll(() => {
  process.env = originalEnv;
});

const sendEvent = async (type: string, object: DocData): Promise<WebhookResult> => {
  mockStripe.webhooks.constructEvent.mockReturnValue({ type, data: { object } });
  const result: WebhookResult = { status: 200 };
  const res = {
    status(code: number) { result.status = code; return this; },
    send() { return this; },
    json() { return this; },
  };
  await (stripeWebhook as unknown as Handler)(
    { method: 'POST', headers: { 'stripe-signature': 'sig' }, rawBody: Buffer.from('{}') },
    res,
  );
  return result;
};

const stripeSub = (status: string, interval: string = 'month'): DocData => ({
  id: 'sub_1', status, current_period_start: 1700000000, current_period_end: 1702592000,
  items: { data: [{ price: { id: 'price_x', recurring: { interval } } }] },
});
const completeCheckout = (product: string, subStatus: string = 'trialing', interval?: string): Promise<WebhookResult> => {
  mockStripe.subscriptions.retrieve.mockResolvedValue(stripeSub(subStatus, interval));
  return sendEvent('checkout.session.completed', {
    client_reference_id: 'buyer', customer: 'cus_buyer', mode: 'subscription', subscription: 'sub_1',
    metadata: { firebaseUid: 'buyer', product },
  });
};

describe('Stripe webhook', () => {
  test('rejects events with an invalid signature and changes nothing', async () => {
    mockStripe.webhooks.constructEvent.mockImplementation(() => { throw new Error('bad sig'); });
    const res = { status: jest.fn().mockReturnThis(), send: jest.fn().mockReturnThis(), json: jest.fn() };

    await (stripeWebhook as unknown as Handler)(
      { method: 'POST', headers: { 'stripe-signature': 'forged' }, rawBody: Buffer.from('{}') }, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(db.read('users/buyer')).toBeUndefined();
  });

  test('completed checkout (trial) makes the buyer premium and stores their customer id', async () => {
    const result = await completeCheckout('monthly', 'trialing');

    expect(result.status).toBe(200);
    expect(db.read('users/buyer')).toMatchObject({
      stripeCustomerId: 'cus_buyer',
      subscription: { plan: 'professional', status: 'active', subscriptionId: 'sub_1' },
    });
    await expect(dao.isPremiumUser('buyer')).resolves.toBe(true);
  });

  test('promo-monthly checkout schedules the switch to regular monthly pricing', async () => {
    await completeCheckout('promo-monthly', 'active');

    expect(mockStripe.subscriptionSchedules.create).toHaveBeenCalledWith({
      from_subscription: 'sub_1',
      phases: [{ items: [{ price: 'price_monthly_promo' }], iterations: 1 }, { items: [{ price: 'price_monthly' }] }],
    });
  });

  test.each([
    ['customer.subscription.updated', 'active', true],
    ['customer.subscription.updated', 'past_due', true],
    ['customer.subscription.updated', 'unpaid', false],
    ['customer.subscription.deleted', 'canceled', false],
  ])('%s with status %s -> premium=%s', async (type, status, premium) => {
    db.seed('users/buyer', { stripeCustomerId: 'cus_buyer', subscription: { plan: 'professional', status: 'active' } });
    db.seed('users/other', { stripeCustomerId: 'cus_other', subscription: { plan: 'professional', status: 'active' } });

    await sendEvent(type, { ...stripeSub(status), customer: 'cus_buyer' });

    await expect(dao.isPremiumUser('buyer')).resolves.toBe(premium);
    await expect(dao.isPremiumUser('other')).resolves.toBe(true);
  });

  describe('referral lifecycle', () => {
    beforeEach(() => {
      db.seed('referralCodes/ALIC2345', { code: 'ALIC2345', referrerId: 'alice', isActive: true, usageCount: 0 });
    });

    test('checkout records a pending annual referral and clears the pending code', async () => {
      db.seed('users/buyer', { pendingReferralCode: 'ALIC2345' });

      await completeCheckout('annual', 'trialing', 'year');

      const referrals = (await db.collection('referrals').get()).docs.map(d => d.data());
      expect(referrals).toEqual([expect.objectContaining({
        referrerId: 'alice', referredUserId: 'buyer', status: 'pending', rewardType: 'free_year',
      })]);
      expect(db.read('users/buyer')?.pendingReferralCode).toBeUndefined();
    });

    test('checkout ignores the buyer\'s own referral code', async () => {
      db.seed('referralCodes/BUYR2345', { code: 'BUYR2345', referrerId: 'buyer', isActive: true });
      db.seed('users/buyer', { pendingReferralCode: 'BUYR2345' });

      await completeCheckout('monthly');

      expect((await db.collection('referrals').get()).empty).toBe(true);
    });

    test('invoice.paid rewards the referrer; a refund takes it back', async () => {
      db.seed('users/buyer', { stripeCustomerId: 'cus_buyer' });
      db.seed('referrals/r1', { referrerId: 'alice', referredUserId: 'buyer', status: 'pending', rewardType: 'free_month', rewardCredited: false });

      await sendEvent('invoice.paid', { customer: 'cus_buyer' });
      expect((db.read('users/alice')?.referralCredits as DocData).freeMonthsAvailable).toBe(1);

      await sendEvent('charge.refunded', { customer: 'cus_buyer' });
      expect((db.read('users/alice')?.referralCredits as DocData).freeMonthsAvailable).toBe(0);
      expect(db.read('referrals/r1')?.status).toBe('revoked');
    });
  });
});

describe('GET /billing/sale-config', () => {
  const fetchSaleConfig = async (config: { name: string; endDate: string } | null): Promise<request.Response> => {
    const saleDao: Partial<FirestoreDAO> = { getConfigDoc: jest.fn(async () => config) };
    const app = express();
    app.use('/billing', createBillingRoutes(saleDao as FirestoreDAO));
    return request(app).get('/billing/sale-config');
  };

  test.each([
    ['future end date', { name: 'Spring Sale', endDate: '2099-12-31' }, true],
    ['past end date', { name: 'Old Sale', endDate: '2000-01-01' }, false],
    ['missing name', { name: '', endDate: '2099-12-31' }, false],
    ['invalid date', { name: 'Sale', endDate: 'soon' }, false],
  ])('%s -> isActive=%s', async (_label, config, isActive) => {
    mockStripe.prices.retrieve.mockResolvedValue({ id: 'price_monthly', unit_amount: 1500, currency: 'usd' });

    const res = await fetchSaleConfig(config);

    expect(res.status).toBe(200);
    expect(res.body.isActive).toBe(isActive);
  });

  test('falls back to env config and reports prices in dollars', async () => {
    process.env.SALE_NAME = 'Env Sale';
    process.env.SALE_END_DATE = '2099-12-31';
    mockStripe.prices.retrieve.mockResolvedValue({ id: 'price_monthly', unit_amount: 1500, currency: 'usd' });

    const res = await fetchSaleConfig(null);

    expect(res.body).toMatchObject({ name: 'Env Sale', isActive: true });
    expect(res.body.prices.monthly).toEqual({ id: 'price_monthly', amount: 15, currency: 'usd' });
  });
});
