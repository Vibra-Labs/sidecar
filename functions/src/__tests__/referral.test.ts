/**
 * Referral program business rules, exercised against the real FirestoreDAO
 * backed by an in-memory Firestore (queries really filter documents).
 */
import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { FirestoreDAO, REFERRAL_LIMITS } from '../dao/firestore';
import { createReferralRoutes } from '../routes/referral';
import { FakeFirestore, FakeTimestamp, DocData } from './helpers/fakeFirestore';

jest.mock('firebase-admin/firestore', () => require('./helpers/fakeFirestore').firestoreModuleMock);

jest.mock('../middleware/auth', () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction): void => {
    const uid = String(req.headers['x-uid']);
    const authReq = req as Request & { user: { uid: string }; effectiveUserId: string };
    authReq.user = { uid };
    authReq.effectiveUserId = req.headers['x-effective-uid'] ? String(req.headers['x-effective-uid']) : uid;
    next();
  },
}));

jest.mock('../middleware/rateLimiter', () => ({
  standardRateLimit: (_req: Request, _res: Response, next: NextFunction): void => next(),
}));

const YEAR = new Date().getFullYear();
const minutesAgo = (minutes: number): FakeTimestamp => new FakeTimestamp(Date.now() - minutes * 60 * 1000);

let db: FakeFirestore;
let dao: FirestoreDAO;

beforeEach(() => {
  db = new FakeFirestore();
  dao = new FirestoreDAO(db.asFirestore());
});

const seedReferral = (id: string, data: DocData): void => {
  db.seed(`referrals/${id}`, { referredAt: minutesAgo(600), rewardCredited: false, rewardType: 'free_month', ...data });
};
const seedCode = (code: string, referrerId: string, isActive: boolean = true): void => {
  db.seed(`referralCodes/${code}`, { code, referrerId, isActive, usageCount: 0 });
};
const credits = (userId: string): unknown =>
  (db.read(`users/${userId}`)?.referralCredits as DocData | undefined)?.freeMonthsAvailable;
const ledger = (userId: string, year: number = YEAR): DocData | undefined => db.read(`referralLedgers/${userId}_${year}`);

describe('referral codes', () => {
  test('generates an 8-char unambiguous code once and reuses it afterwards', async () => {
    const code = await dao.generateReferralCode('alice');

    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(db.read(`referralCodes/${code}`)).toMatchObject({ referrerId: 'alice', isActive: true });
    expect(db.read('users/alice')?.referralCode).toBe(code);
    await expect(dao.generateReferralCode('alice')).resolves.toBe(code);
  });

  test.each([
    ['unknown code', 'NOPE2345', false],
    ['inactive code', 'OLDC0DE1', false],
    ['active code, typed in lowercase', 'abcd2345', true],
  ])('validateReferralCode: %s', async (_label, input, expectedValid) => {
    seedCode('ABCD2345', 'alice');
    seedCode('OLDC0DE1', 'alice', false);

    const result = await dao.validateReferralCode(input);

    expect(result.valid).toBe(expectedValid);
    expect(result.referrerId).toBe(expectedValid ? 'alice' : undefined);
  });
});

describe('recordReferral safeguards', () => {
  test.each([
    ['monthly', 'free_month'],
    ['annual', 'free_year'],
  ] as const)('records a pending %s referral with reward %s and bumps code usage', async (plan, rewardType) => {
    seedCode('CODE2345', 'alice');

    const id = await dao.recordReferral('alice', 'bob', 'CODE2345', plan, 'fp_1');

    expect(db.read(`referrals/${id}`)).toMatchObject({
      referrerId: 'alice', referredUserId: 'bob', status: 'pending', rewardCredited: false, rewardType,
    });
    expect(db.read('referralCodes/CODE2345')?.usageCount).toBe(1);
  });

  test('rejects a circular referral (bob referred alice, alice now refers bob)', async () => {
    seedReferral('r1', { referrerId: 'bob', referredUserId: 'alice', status: 'rewarded' });

    await expect(dao.recordReferral('alice', 'bob', 'CODE', 'monthly')).rejects.toThrow(/circular/i);
  });

  test('does not treat a same-direction earlier referral as circular', async () => {
    seedCode('CODE2345', 'alice');
    seedReferral('r1', { referrerId: 'alice', referredUserId: 'carol', status: 'rewarded' });

    await expect(dao.recordReferral('alice', 'bob', 'CODE2345', 'monthly')).resolves.toBeDefined();
  });

  test('rejects a user who was already referred by someone else', async () => {
    seedReferral('r1', { referrerId: 'carol', referredUserId: 'bob', status: 'pending' });

    await expect(dao.recordReferral('alice', 'bob', 'CODE', 'monthly')).rejects.toThrow(/already been referred/);
  });

  test('rejects a payment method the referrer already used for another referral', async () => {
    seedReferral('r1', { referrerId: 'alice', referredUserId: 'carol', stripePaymentMethodFingerprint: 'fp_dup' });

    await expect(dao.recordReferral('alice', 'bob', 'CODE', 'monthly', 'fp_dup')).rejects.toThrow(/payment method/);
  });

  describe('hourly rate limit', () => {
    const seedRecent = (count: number, ageMinutes: number): void => {
      for (let i = 0; i < count; i++) {
        seedReferral(`recent${i}`, { referrerId: 'alice', referredUserId: `u${i}`, referredAt: minutesAgo(ageMinutes) });
      }
    };

    test(`allows referral #${REFERRAL_LIMITS.MAX_REFERRALS_PER_HOUR} within the hour`, async () => {
      seedCode('CODE2345', 'alice');
      seedRecent(REFERRAL_LIMITS.MAX_REFERRALS_PER_HOUR - 1, 10);

      await expect(dao.recordReferral('alice', 'bob', 'CODE2345', 'monthly')).resolves.toBeDefined();
    });

    test(`blocks once ${REFERRAL_LIMITS.MAX_REFERRALS_PER_HOUR} referrals happened in the last hour`, async () => {
      seedRecent(REFERRAL_LIMITS.MAX_REFERRALS_PER_HOUR, 10);

      await expect(dao.recordReferral('alice', 'bob', 'CODE', 'monthly')).rejects.toThrow(/Too many referrals/);
    });

    test('referrals older than an hour do not count', async () => {
      seedCode('CODE2345', 'alice');
      seedRecent(REFERRAL_LIMITS.MAX_REFERRALS_PER_HOUR, 61);

      await expect(dao.recordReferral('alice', 'bob', 'CODE2345', 'monthly')).resolves.toBeDefined();
    });
  });
});

describe('reward granting (invoice.paid -> markReferralQualified)', () => {
  test.each([
    ['free_month', 1],
    ['free_year', 12],
  ])('a pending %s referral credits the referrer %i month(s) and is marked rewarded', async (rewardType, months) => {
    seedReferral('r1', { referrerId: 'alice', referredUserId: 'bob', status: 'pending', rewardType });

    await dao.markReferralQualified('bob');

    expect(db.read('referrals/r1')).toMatchObject({ status: 'rewarded', rewardCredited: true });
    expect(credits('alice')).toBe(months);
    expect(ledger('alice')).toMatchObject({ freeMonthsEarned: months, freeMonthsRemaining: months });
    expect(db.commits).toBe(1); // ledger, credits and status written atomically
  });

  test('a second invoice.paid does not credit the referrer twice', async () => {
    seedReferral('r1', { referrerId: 'alice', referredUserId: 'bob', status: 'pending' });

    await dao.markReferralQualified('bob');
    await dao.markReferralQualified('bob');
    await dao.processReferralReward('r1');

    expect(credits('alice')).toBe(1);
  });

  test('processReferralReward never re-credits a qualified referral already marked rewardCredited', async () => {
    seedReferral('r1', { referrerId: 'alice', referredUserId: 'bob', status: 'qualified', rewardCredited: true });

    await dao.processReferralReward('r1');

    expect(credits('alice')).toBeUndefined();
    expect(ledger('alice')).toBeUndefined();
  });

  test('processReferralReward ignores referrals that have not qualified yet', async () => {
    seedReferral('r1', { referrerId: 'alice', referredUserId: 'bob', status: 'pending' });

    await dao.processReferralReward('r1');

    expect(credits('alice')).toBeUndefined();
    expect(db.read('referrals/r1')?.status).toBe('pending');
  });

  test.each([
    ['monthly referral at 11/12 months', 11, 'free_month', true],
    ['monthly referral at the 12-month cap', 12, 'free_month', false],
    ['annual referral when only 6 months remain', 6, 'free_year', false],
  ])('annual cap: %s', async (_label, earned, rewardType, shouldCredit) => {
    db.seed(`referralLedgers/alice_${YEAR}`, { referrerId: 'alice', freeMonthsEarned: earned, freeMonthsRemaining: earned });
    seedReferral('r1', { referrerId: 'alice', referredUserId: 'bob', status: 'pending', rewardType });

    await dao.markReferralQualified('bob');

    expect(db.read('referrals/r1')?.status).toBe(shouldCredit ? 'rewarded' : 'rejected');
    expect(ledger('alice')?.freeMonthsEarned).toBe(shouldCredit ? earned + 1 : earned);
    expect(credits('alice')).toBe(shouldCredit ? 1 : undefined);
  });

  test('getReferralStats counts referrals by status and reports remaining yearly cap', async () => {
    seedCode('CODE2345', 'alice');
    db.seed(`referralLedgers/alice_${YEAR}`, { freeMonthsEarned: 5 });
    db.seed('users/alice', { referralCredits: { freeMonthsAvailable: 3 } });
    ['pending', 'qualified', 'rewarded', 'rewarded', 'rejected'].forEach((status, i) =>
      seedReferral(`r${i}`, { referrerId: 'alice', referredUserId: `u${i}`, status }));
    seedReferral('other', { referrerId: 'zed', referredUserId: 'u9', status: 'rewarded' });

    const stats = await dao.getReferralStats('alice');

    expect(stats).toEqual({
      referralCode: 'CODE2345',
      totalReferrals: 5,
      pendingReferrals: 1,
      qualifiedReferrals: 1,
      rewardedReferrals: 2,
      freeMonthsEarned: 5,
      freeMonthsRemaining: 3,
      yearlyCapRemaining: REFERRAL_LIMITS.MAX_FREE_MONTHS_PER_YEAR - 5,
    });
  });
});

describe('refunds and chargebacks', () => {
  const seedRewarded = (rewardType: string, creditedAt: Date): void => {
    seedReferral('r1', {
      referrerId: 'alice', referredUserId: 'bob', status: 'rewarded', rewardCredited: true, rewardType,
      rewardCreditedAt: FakeTimestamp.fromDate(creditedAt),
    });
  };

  test('revokes a credited reward from the referrer', async () => {
    seedRewarded('free_month', new Date());
    db.seed('users/alice', { referralCredits: { freeMonthsAvailable: 5 } });
    db.seed(`referralLedgers/alice_${YEAR}`, { freeMonthsEarned: 3, freeMonthsRemaining: 3 });

    await dao.handleReferralRefund('bob', 'charge.refunded');

    expect(db.read('referrals/r1')).toMatchObject({ status: 'revoked', monthsRevoked: 1, revokeReason: 'Payment refunded' });
    expect(credits('alice')).toBe(4);
    expect(ledger('alice')).toMatchObject({ freeMonthsEarned: 2, freeMonthsRemaining: 2 });
  });

  test('never drives credits negative when the referrer already spent them', async () => {
    seedRewarded('free_year', new Date());
    db.seed('users/alice', { referralCredits: { freeMonthsAvailable: 2 } });
    db.seed(`referralLedgers/alice_${YEAR}`, { freeMonthsEarned: 12, freeMonthsRemaining: 2 });

    await dao.handleReferralRefund('bob', 'charge.dispute.created');

    expect(credits('alice')).toBe(0);
    expect(ledger('alice')).toMatchObject({ freeMonthsEarned: 0, freeMonthsRemaining: 0 });
    expect(db.read('referrals/r1')).toMatchObject({ monthsRevoked: 2, originalMonthsAwarded: 12, revokeReason: 'Payment disputed' });
  });

  test('deducts from the ledger of the year the reward was credited', async () => {
    seedRewarded('free_month', new Date(YEAR - 1, 11, 20));
    db.seed('users/alice', { referralCredits: { freeMonthsAvailable: 5 } });
    db.seed(`referralLedgers/alice_${YEAR - 1}`, { freeMonthsEarned: 3, freeMonthsRemaining: 3 });

    await dao.handleReferralRefund('bob', 'charge.refunded');

    expect(ledger('alice', YEAR - 1)?.freeMonthsEarned).toBe(2);
    expect(ledger('alice', YEAR)).toBeUndefined();
  });

  test('a refund before the reward was credited rejects the referral without touching credits', async () => {
    seedReferral('r1', { referrerId: 'alice', referredUserId: 'bob', status: 'qualified', rewardCredited: false });
    db.seed('users/alice', { referralCredits: { freeMonthsAvailable: 5 } });

    await dao.handleReferralRefund('bob', 'charge.refunded');

    expect(db.read('referrals/r1')).toMatchObject({ status: 'rejected', rejectionReason: 'Payment refunded' });
    expect(credits('alice')).toBe(5);
  });
});

describe('POST /referral/apply', () => {
  const app = (): express.Application => {
    const server = express();
    server.use(express.json());
    server.use('/referral', createReferralRoutes(dao));
    return server;
  };

  test('rejects a user applying their own code', async () => {
    seedCode('ALIC2345', 'alice');

    const res = await request(app()).post('/referral/apply').set('x-uid', 'alice').send({ code: 'alic2345' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('SELF_REFERRAL');
    expect(db.read('users/alice')?.pendingReferralCode).toBeUndefined();
  });

  test.each([
    ['CIRCULAR_REFERRAL', { referrerId: 'bob', referredUserId: 'alice' }],
    ['ALREADY_REFERRED', { referrerId: 'carol', referredUserId: 'bob' }],
  ])('rejects with %s', async (code, existing) => {
    seedCode('ALIC2345', 'alice');
    seedReferral('r1', { status: 'rewarded', ...existing });

    const res = await request(app()).post('/referral/apply').set('x-uid', 'bob').send({ code: 'ALIC2345' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe(code);
    expect(db.read('users/bob')?.pendingReferralCode).toBeUndefined();
  });

  test('stores a valid code (upper-cased) for processing after payment', async () => {
    seedCode('ALIC2345', 'alice');

    const res = await request(app()).post('/referral/apply').set('x-uid', 'bob').send({ code: 'alic2345' });

    expect(res.status).toBe(200);
    expect(db.read('users/bob')?.pendingReferralCode).toBe('ALIC2345');
  });
});

describe('GET /referral/history', () => {
  const app = (): express.Application => {
    const server = express();
    server.use(express.json());
    server.use('/referral', createReferralRoutes(dao));
    return server;
  };
  const daysAgo = (days: number): FakeTimestamp => minutesAgo(days * 24 * 60);

  test('returns masked referrals newest first, with signed-up users and rewards', async () => {
    seedCode('ALIC2345', 'alice');
    seedReferral('r1', { referrerId: 'alice', referredUserId: 'bob', status: 'rewarded', rewardCredited: true, rewardType: 'free_year', referredAt: daysAgo(10) });
    seedReferral('r2', { referrerId: 'alice', referredUserId: 'carol', status: 'pending', referredAt: daysAgo(2) });
    seedReferral('r3', { referrerId: 'zed', referredUserId: 'dave', status: 'rewarded', referredAt: daysAgo(1) });
    db.seed('users/bob', { email: 'bob.secret@example.com', displayName: 'Bob' });
    db.seed('users/carol', { email: 'carol@example.com', displayName: 'Carol King' });
    db.seed('users/erin', { email: 'erin@mail.io', pendingReferralCode: 'ALIC2345', createdAt: daysAgo(1) });

    const res = await request(app()).get('/referral/history').set('x-uid', 'alice');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: [
        { label: 'e***@mail.io', signedUpAt: expect.any(String), status: 'signed_up', rewardMonths: null },
        { label: 'Carol K.', signedUpAt: expect.any(String), status: 'pending', rewardMonths: null },
        { label: 'b***@example.com', signedUpAt: expect.any(String), status: 'rewarded', rewardMonths: 12 },
      ],
    });
    const body = JSON.stringify(res.body);
    for (const secret of ['bob.secret', 'bob', 'carol@', 'erin', 'dave']) {
      expect(body).not.toContain(secret);
    }
  });

  test('does not list a signed-up user twice once their referral is recorded', async () => {
    seedCode('ALIC2345', 'alice');
    seedReferral('r1', { referrerId: 'alice', referredUserId: 'bob', status: 'pending' });
    db.seed('users/bob', { email: 'bob@example.com', pendingReferralCode: 'ALIC2345' });

    const res = await request(app()).get('/referral/history').set('x-uid', 'alice');

    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].status).toBe('pending');
  });

  test('returns an empty list when the user has no referrals', async () => {
    const res = await request(app()).get('/referral/history').set('x-uid', 'alice');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [] });
  });

  test('uses the impersonated (effective) user for data access', async () => {
    seedReferral('r1', { referrerId: 'bob', referredUserId: 'carol', status: 'qualified' });

    const res = await request(app()).get('/referral/history').set('x-uid', 'admin').set('x-effective-uid', 'bob');

    expect(res.body.data).toEqual([{ label: null, signedUpAt: expect.any(String), status: 'subscribed', rewardMonths: null }]);
  });

  test('caps the list at 50 entries', async () => {
    for (let i = 0; i < 55; i++) {
      seedReferral(`r${i}`, { referrerId: 'alice', referredUserId: `u${i}`, status: 'pending', referredAt: daysAgo(i) });
    }

    const res = await request(app()).get('/referral/history').set('x-uid', 'alice');

    expect(res.body.data).toHaveLength(50);
  });

  test('returns a 500 with the standard error shape when loading fails', async () => {
    jest.spyOn(dao, 'getReferralHistory').mockRejectedValueOnce(new Error('boom'));

    const res = await request(app()).get('/referral/history').set('x-uid', 'alice');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ success: false, code: 'HISTORY_ERROR', error: 'Failed to load referral history' });
  });
});
