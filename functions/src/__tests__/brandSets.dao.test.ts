import { FirestoreDAO, BrandSet, BrandSetSlots } from '../dao/firestore';

jest.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    serverTimestamp: jest.fn(() => 'SERVER_TIMESTAMP'),
    delete: jest.fn(() => 'FIELD_DELETE'),
  },
}));

const USER_ID = 'user-1';
const SET_ID = 'set-1';

const emptySlots: BrandSetSlots = {
  threads: null, bluesky: null, instagram: null, facebook: null, mastodon: null, twitter: null, linkedin: null,
};

interface FakeRef {
  path: string;
  get: jest.Mock;
  update: jest.Mock;
  collection: (name: string) => { doc: (id: string) => FakeRef };
}

interface FakeDb {
  db: FirebaseFirestore.Firestore;
  batch: { update: jest.Mock; delete: jest.Mock; commit: jest.Mock };
  tx: { get: jest.Mock; update: jest.Mock };
  refs: Map<string, FakeRef>;
}

/** Fake Firestore that records refs by path so tests can assert which docs were written. */
function createDb(docsExist: boolean = true): FakeDb {
  const refs = new Map<string, FakeRef>();
  const makeRef = (path: string): FakeRef => {
    if (!refs.has(path)) {
      refs.set(path, {
        path,
        get: jest.fn().mockResolvedValue({ exists: docsExist, data: () => ({}) }),
        update: jest.fn().mockResolvedValue(undefined),
        collection: (name: string) => ({ doc: (id: string) => makeRef(`${path}/${name}/${id}`) }),
      });
    }
    return refs.get(path)!;
  };
  const batch = { update: jest.fn(), delete: jest.fn(), commit: jest.fn().mockResolvedValue(undefined) };
  const tx = { get: jest.fn(), update: jest.fn() };
  const db = {
    collection: (name: string) => ({ doc: (id: string) => makeRef(`${name}/${id}`) }),
    batch: () => batch,
    runTransaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };
  return { db: db as unknown as FirebaseFirestore.Firestore, batch, tx, refs };
}

function brandSet(slots: Partial<BrandSetSlots>): BrandSet {
  return {
    id: SET_ID,
    userId: USER_ID,
    name: 'Brand',
    description: null,
    color: '#6366f1',
    logoUrl: null,
    slots: { ...emptySlots, ...slots },
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

const paths = (calls: unknown[][]): string[] => calls.map((call) => (call[0] as FakeRef).path);

describe('canCreateBrandSet (plan limits)', () => {
  it.each([
    ['free user', { plan: 'free' }, 0, false, 0, false],
    ['no subscription', undefined, 0, false, 0, false],
    ['pro at base limit', { plan: 'professional', addOnSets: 0 }, 1, false, 1, false],
    ['pro under base limit', { plan: 'professional' }, 0, true, 1, false],
    ['pro with add-ons, under limit', { plan: 'professional', addOnSets: 2 }, 2, true, 3, false],
    ['pro with add-ons, at limit', { plan: 'professional', addOnSets: 2 }, 3, false, 3, false],
    ['admin on free plan', { plan: 'free' }, 50, true, 999, true],
  ])('%s', async (_label: string, subscription: Record<string, unknown> | undefined, current: number, allowed: boolean, max: number, isAdmin: boolean) => {
    const dao = new FirestoreDAO(createDb().db);
    jest.spyOn(dao, 'getUserProfile').mockResolvedValue({ subscription } as unknown as Awaited<ReturnType<FirestoreDAO['getUserProfile']>>);
    jest.spyOn(dao, 'getBrandSetCount').mockResolvedValue(current);
    jest.spyOn(dao, 'isAdminUser').mockResolvedValue(isAdmin);

    const result = await dao.canCreateBrandSet(USER_ID);

    expect(result).toMatchObject({ allowed, current, max });
  });
});

describe('assignAccountToBrandSet', () => {
  it('rejects an unknown channel type', async () => {
    const dao = new FirestoreDAO(createDb().db);
    await expect(dao.assignAccountToBrandSet(USER_ID, SET_ID, 'acc-1', 'myspace')).rejects.toThrow('Invalid channel type');
  });

  it('rejects an account the user does not own, before writing', async () => {
    const { db, tx, refs } = createDb(false);
    const dao = new FirestoreDAO(db);

    await expect(dao.assignAccountToBrandSet(USER_ID, SET_ID, 'someone-elses-acc', 'threads'))
      .rejects.toThrow('does not belong to this user');
    // Ownership is checked under the caller's own user document
    expect(refs.get(`users/${USER_ID}/threadsAccounts/someone-elses-acc`)?.get).toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('refuses to overwrite a slot that holds a different account', async () => {
    const { db, tx } = createDb();
    const dao = new FirestoreDAO(db);
    tx.get.mockResolvedValue({ exists: true, data: () => brandSet({ threads: 'existing-acc' }) });

    await expect(dao.assignAccountToBrandSet(USER_ID, SET_ID, 'new-acc', 'threads')).rejects.toThrow('already occupied');
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('links both sides: the set slot and the account (Facebook uses userId_pageId doc ids)', async () => {
    const { db, tx } = createDb();
    const dao = new FirestoreDAO(db);
    tx.get.mockResolvedValue({ exists: true, data: () => brandSet({}) });

    await dao.assignAccountToBrandSet(USER_ID, SET_ID, 'page-9', 'facebook');

    expect(tx.update).toHaveBeenCalledWith(
      expect.objectContaining({ path: `users/${USER_ID}/brandSets/${SET_ID}` }),
      expect.objectContaining({ 'slots.facebook': 'page-9' })
    );
    expect(tx.update).toHaveBeenCalledWith(
      expect.objectContaining({ path: `users/${USER_ID}/facebookPages/${USER_ID}_page-9` }),
      expect.objectContaining({ brandSetId: SET_ID })
    );
  });
});

describe('deleteBrandSet', () => {
  it('throws when the set does not exist', async () => {
    const dao = new FirestoreDAO(createDb().db);
    jest.spyOn(dao, 'getBrandSet').mockResolvedValue(null);
    await expect(dao.deleteBrandSet(USER_ID, 'missing')).rejects.toThrow('Brand set not found');
  });

  it('unlinks every assigned account and deletes the set in one batch', async () => {
    const { db, batch } = createDb();
    const dao = new FirestoreDAO(db);
    jest.spyOn(dao, 'getBrandSet').mockResolvedValue(brandSet({ threads: 'acc-1', bluesky: 'acc-2' }));

    await dao.deleteBrandSet(USER_ID, SET_ID);

    expect(paths(batch.update.mock.calls).sort()).toEqual([
      `users/${USER_ID}/blueskyAccounts/acc-2`,
      `users/${USER_ID}/threadsAccounts/acc-1`,
    ]);
    expect(batch.update.mock.calls.every((call: unknown[]) => (call[1] as Record<string, unknown>).brandSetId === 'FIELD_DELETE')).toBe(true);
    expect(paths(batch.delete.mock.calls)).toEqual([`users/${USER_ID}/brandSets/${SET_ID}`]);
    expect(batch.commit).toHaveBeenCalledTimes(1);
  });
});

describe('removeAccountFromBrandSet', () => {
  it('clears the slot and the account link', async () => {
    const { db, batch } = createDb();
    const dao = new FirestoreDAO(db);
    jest.spyOn(dao, 'getBrandSets').mockResolvedValue([brandSet({ threads: 'acc-1' })]);

    await dao.removeAccountFromBrandSet(USER_ID, 'acc-1');

    expect(batch.update).toHaveBeenCalledWith(
      expect.objectContaining({ path: `users/${USER_ID}/brandSets/${SET_ID}` }),
      expect.objectContaining({ 'slots.threads': null })
    );
    expect(batch.update).toHaveBeenCalledWith(
      expect.objectContaining({ path: `users/${USER_ID}/threadsAccounts/acc-1` }),
      expect.objectContaining({ brandSetId: 'FIELD_DELETE' })
    );
    expect(batch.commit).toHaveBeenCalled();
  });

  it('writes nothing when the account is not in any set', async () => {
    const { db, batch } = createDb();
    const dao = new FirestoreDAO(db);
    jest.spyOn(dao, 'getBrandSets').mockResolvedValue([brandSet({ threads: 'other-acc' })]);

    await dao.removeAccountFromBrandSet(USER_ID, 'acc-1');

    expect(batch.update).not.toHaveBeenCalled();
    expect(batch.commit).not.toHaveBeenCalled();
  });
});

describe('cleanupBrandSetSlotForDeletedAccount', () => {
  it('clears only the slot holding the disconnected account', async () => {
    const { db, refs } = createDb();
    const dao = new FirestoreDAO(db);
    jest.spyOn(dao, 'getBrandSets').mockResolvedValue([
      { ...brandSet({ threads: 'other-acc' }), id: 'set-a' },
      { ...brandSet({ threads: 'acc-1' }), id: 'set-b' },
    ]);

    await dao.cleanupBrandSetSlotForDeletedAccount(USER_ID, 'acc-1', 'threads');

    expect(refs.get(`users/${USER_ID}/brandSets/set-b`)?.update).toHaveBeenCalledWith(expect.objectContaining({ 'slots.threads': null }));
    expect(refs.get(`users/${USER_ID}/brandSets/set-a`)).toBeUndefined();
  });
});
