/**
 * Legacy single-account → multi-account migration (admin endpoint).
 * Guards data integrity: dry runs never write, already-migrated users are
 * untouched, legacy tokens move with the account, and one bad user does not
 * abort the run.
 */

import { migrateToMultiAccounts, rollbackMultiAccountMigration } from '../scripts/migrateToMultiAccounts';
import { EncryptedData, readCredential } from '../utils/crypto';

type DocData = Record<string, unknown>;
interface FakeDocRef {
  path: string;
  get: () => Promise<{ exists: boolean; data: () => DocData | undefined }>;
  set: (data: DocData) => Promise<void>;
  update: (data: DocData) => Promise<void>;
  collection: (name: string) => FakeCollection;
}
interface FakeCollection {
  doc: (id: string) => FakeDocRef;
  get: () => Promise<{ empty: boolean; docs: Array<{ id: string; ref: FakeDocRef; data: () => DocData }> }>;
}

const mockStore = new Map<string, DocData>();
const mockWrites: string[] = [];
const mockFailWritesUnder: { prefix: string | null } = { prefix: null };

function mockDocRef(path: string): FakeDocRef {
  const guard = (): void => {
    mockWrites.push(path);
    if (mockFailWritesUnder.prefix && path.startsWith(mockFailWritesUnder.prefix)) throw new Error('Firestore write failed');
  };
  return {
    path,
    get: async () => ({ exists: mockStore.has(path), data: () => mockStore.get(path) }),
    set: async (data: DocData) => { guard(); mockStore.set(path, { ...data }); },
    update: async (data: DocData) => { guard(); mockStore.set(path, { ...mockStore.get(path), ...data }); },
    collection: (name: string) => mockCollection(`${path}/${name}`),
  };
}

function mockCollection(path: string): FakeCollection {
  return {
    doc: (id: string) => mockDocRef(`${path}/${id}`),
    get: async () => {
      const docs = [...mockStore.entries()]
        .filter(([p]) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes('/'))
        .map(([p, d]) => ({ id: p.split('/').pop() as string, ref: mockDocRef(p), data: () => d }));
      return { empty: docs.length === 0, docs };
    },
  };
}

const mockBatch = jest.fn(() => {
  const ops: Array<() => void> = [];
  return {
    delete: (ref: FakeDocRef) => { ops.push(() => { mockWrites.push(ref.path); mockStore.delete(ref.path); }); },
    update: (ref: FakeDocRef, data: DocData) => { ops.push(() => { mockWrites.push(ref.path); mockStore.set(ref.path, { ...mockStore.get(ref.path), ...data }); }); },
    commit: async () => { ops.forEach((op: () => void) => op()); },
  };
});

jest.mock('firebase-admin', () => {
  const firestore = Object.assign(
    jest.fn(() => ({ collection: (name: string) => mockCollection(name), batch: mockBatch })),
    { FieldValue: { serverTimestamp: () => 'SERVER_TS', delete: () => 'DELETE' } },
  );
  return { firestore, initializeApp: jest.fn() };
});

const legacyUser = (threadsUserId: string): DocData => ({
  connectedAccount: { threadsUserId, handle: `h${threadsUserId}`, displayName: 'Test', connectedAt: 'then' },
});

beforeEach(() => {
  mockStore.clear();
  mockWrites.length = 0;
  mockFailWritesUnder.prefix = null;
  mockBatch.mockClear();
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('migrateToMultiAccounts', () => {
  it('creates a primary account + token for legacy users and leaves others alone', async () => {
    mockStore.set('users/u1', legacyUser('111'));
    mockStore.set('threadsTokens/u1', { accessToken: 'legacy-token', permissions: ['threads_basic'] });
    mockStore.set('users/u2', { email: 'no-account@example.com' });
    mockStore.set('users/u3', legacyUser('333'));
    mockStore.set('users/u3/threadsAccounts/u3_333', { handle: 'already' });

    const result = await migrateToMultiAccounts(false);

    expect(result).toEqual({ usersProcessed: 3, accountsMigrated: 1, errors: [] });
    expect(mockStore.get('users/u1/threadsAccounts/u1_111')).toMatchObject({
      userId: 'u1', threadsUserId: '111', isPrimary: true, status: 'active',
    });
    expect(mockStore.get('users/u1')).toMatchObject({ primaryAccountId: 'u1_111', defaultAccountId: 'u1_111' });
    const token = mockStore.get('users/u1/threadsTokens/u1_111');
    expect(token).not.toHaveProperty('accessToken');
    expect(readCredential(token?.encAccessToken as EncryptedData)).toBe('legacy-token');
    expect(mockWrites.some((p: string) => p.startsWith('users/u2') || p.startsWith('users/u3'))).toBe(false);
  });

  it('leaves a token it cannot decrypt untouched', async () => {
    const unreadable = { encAccessToken: { v: 2, iv: 'AAAAAAAAAAAAAAAA', tag: 'AAAAAAAAAAAAAAAAAAAAAA==', data: 'AAAA' } };
    mockStore.set('users/u1', legacyUser('111'));
    mockStore.set('users/u1/threadsTokens/u1_111', unreadable);

    await migrateToMultiAccounts(false);

    expect(mockStore.get('users/u1/threadsTokens/u1_111')).toEqual(unreadable);
  });

  it('dry run reports what would migrate but writes nothing', async () => {
    mockStore.set('users/u1', legacyUser('111'));

    const result = await migrateToMultiAccounts(true);

    expect(result.accountsMigrated).toBe(1);
    expect(mockWrites).toEqual([]);
  });

  it('records a failing user and continues with the rest', async () => {
    mockStore.set('users/u1', legacyUser('111'));
    mockStore.set('users/u2', legacyUser('222'));
    mockFailWritesUnder.prefix = 'users/u1/';

    const result = await migrateToMultiAccounts(false);

    expect(result.accountsMigrated).toBe(1);
    expect(result.errors).toEqual([expect.stringContaining('Failed to migrate user u1')]);
    expect(mockStore.has('users/u2/threadsAccounts/u2_222')).toBe(true);
  });
});

describe('rollbackMultiAccountMigration', () => {
  beforeEach(() => {
    mockStore.set('users/u1', { primaryAccountId: 'a1', defaultAccountId: 'a1' });
    mockStore.set('users/u1/threadsAccounts/a1', {});
    mockStore.set('users/u1/threadsAccounts/a2', {});
    mockStore.set('users/u1/threadsTokens/a1', {});
  });

  it('dry run counts accounts but deletes nothing', async () => {
    const result = await rollbackMultiAccountMigration(true);

    expect(result.accountsRemoved).toBe(2);
    expect(mockBatch).not.toHaveBeenCalled();
    expect(mockStore.has('users/u1/threadsAccounts/a1')).toBe(true);
  });

  it('removes accounts, tokens and primary-account pointers', async () => {
    const result = await rollbackMultiAccountMigration(false);

    expect(result).toEqual({ usersProcessed: 1, accountsRemoved: 2, errors: [] });
    expect([...mockStore.keys()]).toEqual(['users/u1']);
    expect(mockStore.get('users/u1')).toMatchObject({ primaryAccountId: 'DELETE', defaultAccountId: 'DELETE' });
  });
});
