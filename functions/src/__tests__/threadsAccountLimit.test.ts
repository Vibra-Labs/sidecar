/**
 * Connected-account limits per plan: free 1, premium 3, admin 10 (per channel).
 */
import { FirestoreDAO } from '../dao/firestore';
import { ThreadsUser } from '../clients/threadsClient';
import { PlanLimitError } from '../utils/errors';
import { FakeFirestore } from './helpers/fakeFirestore';

jest.mock('firebase-admin/firestore', () => require('./helpers/fakeFirestore').firestoreModuleMock);

type Plan = 'free' | 'premium' | 'admin';

let db: FakeFirestore;
let dao: FirestoreDAO;

const setPlan = (plan: Plan): void => {
  db.seed('users/u1', {
    email: 'u1@example.com',
    isAdmin: plan === 'admin',
    subscription: plan === 'free' ? { plan: 'free', status: 'inactive' } : { plan: 'professional', status: 'active' },
  });
};
const seedAccounts = (subcollection: string, ids: string[], status: string = 'active'): void => {
  ids.forEach(id => db.seed(`users/u1/${subcollection}/u1_${id}`, { userId: 'u1', threadsUserId: id, status }));
};
const threadsUser = (threadsUserId: string): ThreadsUser =>
  ({ threadsUserId, handle: `h${threadsUserId}`, displayName: `Name ${threadsUserId}` } as ThreadsUser);

beforeEach(() => {
  db = new FakeFirestore();
  dao = new FirestoreDAO(db.asFirestore());
});

describe('addThreadsAccount plan limits', () => {
  test.each([
    ['free', ['1'], '1'],
    ['premium', ['1', '2', '3'], '2'],
  ] as const)('%s user at the limit can reconnect an existing account', async (plan, existing, reconnecting) => {
    setPlan(plan);
    seedAccounts('threadsAccounts', [...existing]);

    await expect(dao.addThreadsAccount('u1', threadsUser(reconnecting), new Date())).resolves.toBe(`u1_${reconnecting}`);
  });

  test.each([
    ['free', ['1'], /upgrade/i],
    ['premium', ['1', '2', '3'], /limited to 3/],
  ] as const)('%s user at the limit cannot connect a new account', async (plan, existing, message) => {
    setPlan(plan);
    seedAccounts('threadsAccounts', [...existing]);

    await expect(dao.addThreadsAccount('u1', threadsUser('9'), new Date())).rejects.toThrow(PlanLimitError);
    await expect(dao.addThreadsAccount('u1', threadsUser('9'), new Date())).rejects.toThrow(message);
    expect(db.read('users/u1/threadsAccounts/u1_9')).toBeUndefined();
  });

  test('premium user under the limit can connect a new account', async () => {
    setPlan('premium');
    seedAccounts('threadsAccounts', ['1', '2']);

    await dao.addThreadsAccount('u1', threadsUser('3'), new Date());

    expect(db.read('users/u1/threadsAccounts/u1_3')).toMatchObject({ userId: 'u1', status: 'active' });
  });
});

describe('getChannelAccountLimits', () => {
  test.each([
    ['free', 0, 1, true],
    ['free', 1, 1, false],
    ['premium', 2, 3, true],
    ['premium', 3, 3, false],
    ['admin', 9, 10, true],
  ] as const)('%s user with %i bluesky accounts: limit %i, canAddMore=%s', async (plan, count, limit, canAddMore) => {
    setPlan(plan);
    seedAccounts('blueskyAccounts', Array.from({ length: count }, (_, i) => `b${i}`));

    await expect(dao.getChannelAccountLimits('u1', 'bluesky')).resolves.toEqual({ current: count, limit, canAddMore });
  });

  test('disconnected/invalid accounts do not use up a slot', async () => {
    setPlan('free');
    seedAccounts('blueskyAccounts', ['old'], 'disconnected');
    seedAccounts('blueskyAccounts', ['bad'], 'invalid');

    await expect(dao.getChannelAccountLimits('u1', 'bluesky')).resolves.toMatchObject({ current: 0, canAddMore: true });
  });
});

describe('addThreadsAccount uses the same rule as getChannelAccountLimits', () => {
  test('free user whose only account is disconnected can connect a new one', async () => {
    setPlan('free');
    seedAccounts('threadsAccounts', ['old'], 'disconnected');

    await expect(dao.addThreadsAccount('u1', threadsUser('9'), new Date())).resolves.toBe('u1_9');
  });

  test('admin can connect more than 3 accounts (limit 10)', async () => {
    setPlan('admin');
    seedAccounts('threadsAccounts', ['1', '2', '3', '4']);

    await expect(dao.addThreadsAccount('u1', threadsUser('5'), new Date())).resolves.toBe('u1_5');
  });

  test('admin at 10 accounts cannot connect another', async () => {
    setPlan('admin');
    seedAccounts('threadsAccounts', Array.from({ length: 10 }, (_, i) => `a${i}`));

    await expect(dao.addThreadsAccount('u1', threadsUser('new'), new Date())).rejects.toThrow(PlanLimitError);
  });
});
