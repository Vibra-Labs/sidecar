import { FirestoreDAO, ThreadsAccount } from '../dao/firestore';

jest.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    serverTimestamp: jest.fn(() => 'SERVER_TIMESTAMP'),
    delete: jest.fn(() => 'FIELD_DELETE'),
  },
}));

const USER_ID = 'user123';

interface FakeRef {
  path: string;
  get: jest.Mock;
  set: jest.Mock;
  update: jest.Mock;
  collection: (name: string) => { doc: (id: string) => FakeRef };
}

interface FakeBatch {
  set: jest.Mock;
  update: jest.Mock;
  delete: jest.Mock;
  commit: jest.Mock;
}

/** Fake Firestore that records refs by path so tests can assert which docs were written. */
function createDb(docExists: boolean = false): { db: FirebaseFirestore.Firestore; batch: FakeBatch; refs: Map<string, FakeRef> } {
  const refs = new Map<string, FakeRef>();
  const makeRef = (path: string): FakeRef => {
    if (!refs.has(path)) {
      refs.set(path, {
        path,
        get: jest.fn().mockResolvedValue({ exists: docExists, data: () => ({}) }),
        set: jest.fn().mockResolvedValue(undefined),
        update: jest.fn().mockResolvedValue(undefined),
        collection: (name: string) => ({ doc: (id: string) => makeRef(`${path}/${name}/${id}`) }),
      });
    }
    return refs.get(path)!;
  };
  const batch: FakeBatch = { set: jest.fn(), update: jest.fn(), delete: jest.fn(), commit: jest.fn().mockResolvedValue(undefined) };
  const db = {
    collection: (name: string) => ({ doc: (id: string) => makeRef(`${name}/${id}`) }),
    batch: () => batch,
  };
  return { db: db as unknown as FirebaseFirestore.Firestore, batch, refs };
}

function account(threadsUserId: string, overrides: Partial<ThreadsAccount> = {}): ThreadsAccount {
  return {
    userId: USER_ID,
    threadsUserId,
    handle: `user${threadsUserId}`,
    displayName: `User ${threadsUserId}`,
    status: 'active',
    isPrimary: false,
    tokenExpiresAt: new Date(),
    connectedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as ThreadsAccount;
}

const accountPath = (threadsUserId: string): string => `users/${USER_ID}/threadsAccounts/${USER_ID}_${threadsUserId}`;

function batchWrite(batch: FakeBatch, method: 'set' | 'update', path: string): Record<string, unknown> | undefined {
  const call = batch[method].mock.calls.find((c: unknown[]) => (c[0] as FakeRef).path === path);
  return call ? (call[1] as Record<string, unknown>) : undefined;
}

describe('upsertThreadsAccount', () => {
  const user = { threadsUserId: 't1', handle: 'testuser', displayName: 'Test User' };

  it('creates a new active account under the user and makes the first one primary', async () => {
    const { db, refs } = createDb(false);
    const dao = new FirestoreDAO(db);
    jest.spyOn(dao, 'getUserThreadsAccounts').mockResolvedValue([]);
    const setPrimary = jest.spyOn(dao, 'setPrimaryThreadsAccount').mockResolvedValue(undefined);

    const accountId = await dao.upsertThreadsAccount(USER_ID, user, new Date('2030-01-01'));

    expect(accountId).toBe(`${USER_ID}_t1`);
    expect(refs.get(accountPath('t1'))?.set).toHaveBeenCalledWith(expect.objectContaining({
      userId: USER_ID, threadsUserId: 't1', status: 'active', isPrimary: true, createdAt: 'SERVER_TIMESTAMP',
    }));
    expect(setPrimary).toHaveBeenCalledWith(USER_ID, accountId);
  });

  it('reconnecting an existing account clears the needs-reauth flags and keeps createdAt', async () => {
    const { db, refs } = createDb(true);
    const dao = new FirestoreDAO(db);
    jest.spyOn(dao, 'getUserThreadsAccounts').mockResolvedValue([account('t1', { isPrimary: true }), account('t2')]);
    const setPrimary = jest.spyOn(dao, 'setPrimaryThreadsAccount').mockResolvedValue(undefined);

    await dao.upsertThreadsAccount(USER_ID, user, new Date('2030-01-01'));

    const ref = refs.get(accountPath('t1'));
    expect(ref?.set).not.toHaveBeenCalled();
    const update = ref?.update.mock.calls[0][0] as Record<string, unknown>;
    expect(update).toMatchObject({ status: 'active', needsReauth: false, statusReason: null, isPrimary: false });
    expect(update).not.toHaveProperty('createdAt');
    expect(setPrimary).not.toHaveBeenCalled();
  });
});

describe('setPrimaryThreadsAccount', () => {
  it('moves the primary flag and updates the user default account', async () => {
    const { db, batch } = createDb();
    const dao = new FirestoreDAO(db);
    jest.spyOn(dao, 'getUserThreadsAccounts').mockResolvedValue([account('1', { isPrimary: true }), account('2')]);

    await dao.setPrimaryThreadsAccount(USER_ID, `${USER_ID}_2`);

    expect(batchWrite(batch, 'update', accountPath('1'))).toEqual({ isPrimary: false });
    expect(batchWrite(batch, 'update', accountPath('2'))).toEqual({ isPrimary: true });
    expect(batchWrite(batch, 'set', `users/${USER_ID}`)).toMatchObject({ primaryAccountId: `${USER_ID}_2`, defaultAccountId: `${USER_ID}_2` });
    expect(batch.commit).toHaveBeenCalledTimes(1);
  });
});

describe('removeThreadsAccount', () => {
  it.each([
    ['does not exist', null],
    ['belongs to another user', account('1', { userId: 'someone-else' })],
  ])('refuses when the account %s', async (_label: string, found: ThreadsAccount | null) => {
    const { db, batch } = createDb();
    const dao = new FirestoreDAO(db);
    jest.spyOn(dao, 'getThreadsAccount').mockResolvedValue(found);

    await expect(dao.removeThreadsAccount(USER_ID, `${USER_ID}_1`)).rejects.toThrow('Account not found or access denied');
    expect(batch.commit).not.toHaveBeenCalled();
  });

  it('disconnects the account, deletes its token and promotes the next active account', async () => {
    const { db, batch } = createDb();
    const dao = new FirestoreDAO(db);
    jest.spyOn(dao, 'getThreadsAccount').mockResolvedValue(account('1', { isPrimary: true }));
    jest.spyOn(dao, 'getUserThreadsAccounts').mockResolvedValue([
      account('1', { isPrimary: true }),
      account('2', { status: 'disconnected' }),
      account('3'),
    ]);

    await dao.removeThreadsAccount(USER_ID, `${USER_ID}_1`);

    expect(batchWrite(batch, 'update', accountPath('1'))).toEqual({ status: 'disconnected' });
    expect(batch.delete.mock.calls.map((c: unknown[]) => (c[0] as FakeRef).path)).toEqual([`users/${USER_ID}/threadsTokens/${USER_ID}_1`]);
    expect(batchWrite(batch, 'update', accountPath('3'))).toEqual({ isPrimary: true });
    expect(batchWrite(batch, 'update', accountPath('2'))).toBeUndefined();
    expect(batchWrite(batch, 'set', `users/${USER_ID}`)).toMatchObject({ primaryAccountId: `${USER_ID}_3` });
    expect(batch.commit).toHaveBeenCalledTimes(1);
  });

  it('clears the primary reference when the last account is removed', async () => {
    const { db, batch } = createDb();
    const dao = new FirestoreDAO(db);
    jest.spyOn(dao, 'getThreadsAccount').mockResolvedValue(account('1', { isPrimary: true }));
    jest.spyOn(dao, 'getUserThreadsAccounts').mockResolvedValue([account('1', { isPrimary: true })]);

    await dao.removeThreadsAccount(USER_ID, `${USER_ID}_1`);

    expect(batchWrite(batch, 'set', `users/${USER_ID}`)).toMatchObject({ primaryAccountId: null, defaultAccountId: null });
  });
});

describe('getPrimaryThreadsAccount', () => {
  it('returns the active primary account and ignores a disconnected one', async () => {
    const dao = new FirestoreDAO(createDb().db);
    const getAccounts = jest.spyOn(dao, 'getUserThreadsAccounts');

    getAccounts.mockResolvedValue([account('1'), account('2', { isPrimary: true })]);
    expect((await dao.getPrimaryThreadsAccount(USER_ID))?.threadsUserId).toBe('2');

    getAccounts.mockResolvedValue([account('1', { isPrimary: true, status: 'disconnected' })]);
    expect(await dao.getPrimaryThreadsAccount(USER_ID)).toBeNull();
  });
});
