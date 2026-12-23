/**
 * Free plan AI allowances (reset monthly): 3 analyses, 15 generated posts, 10 text improvements.
 * Numbers are intentionally literal: they are what the pricing page promises.
 */
import { FirestoreDAO } from '../dao/firestore';
import { FakeFirestore } from './helpers/fakeFirestore';

jest.mock('firebase-admin/firestore', () => require('./helpers/fakeFirestore').firestoreModuleMock);

const currentMonth = new Date().toISOString().substring(0, 7);
const MONTH_DOC = `users/u1/freeTierUsage/monthly-${currentMonth}`;

let db: FakeFirestore;
let dao: FirestoreDAO;

beforeEach(() => {
  db = new FakeFirestore();
  db.seed('users/u1', { email: 'u1@example.com', subscription: { plan: 'free', status: 'inactive' } });
  dao = new FirestoreDAO(db.asFirestore());
});

describe('monthly usage window', () => {
  test('counts only the current month, ignoring lifetime and prior-month docs', async () => {
    db.seed('users/u1/freeTierUsage/lifetime', { analysesUsed: 3, postsGenerated: 15 });
    db.seed('users/u1/freeTierUsage/monthly-2000-01', { analysesUsed: 3, postsGenerated: 15 });
    db.seed(MONTH_DOC, { analysesUsed: 1, postsGenerated: 4, improvementsUsed: 2 });

    const usage = await dao.getFreeTierUsage('u1');

    expect(usage).toMatchObject({
      analysesRemaining: 2, postsRemaining: 11, improvementsRemaining: 8,
      hasUsedFreeAnalysis: false, hasUsedAllFreePosts: false,
    });
  });

  test('increments accumulate on the current month doc', async () => {
    await dao.incrementFreeTierAnalysis('u1');
    await dao.incrementFreeTierAnalysis('u1');
    await dao.incrementFreeTierContentGeneration('u1', 4);

    expect(db.read(MONTH_DOC)).toMatchObject({ analysesUsed: 2, postsGenerated: 4 });
  });
});

describe('limit enforcement for free users', () => {
  test.each([
    [2, true, 1],
    [3, false, 0],
  ])('AI analysis with %i used this month: allowed=%s', async (used, allowed, remaining) => {
    db.seed(MONTH_DOC, { analysesUsed: used });

    await expect(dao.canUseFreeTierAnalysis('u1')).resolves.toMatchObject({ allowed, remaining });
  });

  test.each([
    [13, 2, true],
    [13, 3, false],
    [15, 1, false],
  ])('post generation with %i used, requesting %i: allowed=%s', async (used, requested, allowed) => {
    db.seed(MONTH_DOC, { postsGenerated: used });

    const result = await dao.canUseFreeTierContentGeneration('u1', requested);

    expect(result.allowed).toBe(allowed);
    expect(result.remaining).toBe(15 - used);
  });

  test.each([
    [9, true, 10],
    [10, false, 10],
  ])('reserving a text improvement with %i used: reserved=%s', async (used, reserved, usedAfter) => {
    db.seed(MONTH_DOC, { improvementsUsed: used });

    const result = await dao.reserveFreeTierImprovement('u1');

    expect(result.reserved).toBe(reserved);
    expect(db.read(MONTH_DOC)?.improvementsUsed).toBe(usedAfter);
  });

  test.each([
    [5, 4],
    [0, 0],
  ])('releasing a text improvement (AI failure rollback) with %i used leaves %i, never negative', async (used, usedAfter) => {
    db.seed(MONTH_DOC, { improvementsUsed: used });

    await dao.releaseFreeTierImprovement('u1');

    expect(db.read(MONTH_DOC)?.improvementsUsed).toBe(usedAfter);
  });

  test('premium users bypass free allowances', async () => {
    db.seed('users/u1', { email: 'u1@example.com', subscription: { plan: 'professional', status: 'active' } });
    db.seed(MONTH_DOC, { analysesUsed: 3, postsGenerated: 15, improvementsUsed: 10 });

    await expect(dao.canUseFreeTierAnalysis('u1')).resolves.toMatchObject({ allowed: true });
    await expect(dao.canUseFreeTierContentGeneration('u1', 5)).resolves.toMatchObject({ allowed: true });
    await expect(dao.canUseFreeTierImprovement('u1')).resolves.toMatchObject({ allowed: true });
  });
});

describe('isPremiumUser', () => {
  test('trialing subscription is premium', async () => {
    db.seed('users/u1', { email: 'u1@example.com', subscription: { plan: 'professional', status: 'trialing' } });
    await expect(dao.isPremiumUser('u1')).resolves.toBe(true);
  });

  test('beta testers need betaUsers premiumAccess; no hardcoded emails', async () => {
    db.seed('users/beta', { email: 'beta@y.com', subscription: { plan: 'free', status: 'inactive' } });
    db.seed('betaUsers/beta@y.com', { status: 'active', premiumAccess: true });
    db.seed('users/edgar', { email: 'owner@example.com', subscription: { plan: 'free', status: 'inactive' } });
    db.seed('users/plain', { email: 'plain@y.com', subscription: { plan: 'free', status: 'inactive' } });
    db.seed('betaUsers/plain@y.com', { status: 'active' });

    await expect(dao.isPremiumUser('beta')).resolves.toBe(true);
    await expect(dao.isPremiumUser('edgar')).resolves.toBe(false);
    await expect(dao.isPremiumUser('plain')).resolves.toBe(false);
  });
});
