/**
 * Follower tracking: DAO snapshot storage + /analytics/followers/* routes
 * (ownership, input validation, growth calculation, never-synced state).
 */

import { Firestore } from 'firebase-admin/firestore';
import { Request, Response, Router } from 'express';
import { FirestoreDAO } from '../dao/firestore';
import { createAnalyticsRoutes } from '../routes/analytics';

jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { serverTimestamp: jest.fn(() => 'SERVER_TIMESTAMP') },
}));
jest.mock('../middleware/auth', () => ({ requireAuth: jest.fn() }));
jest.mock('../middleware/rateLimiter', () => ({ standardRateLimit: jest.fn() }));
jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

// ---------------------------------------------------------------------------
// Minimal path-recording Firestore fake
// ---------------------------------------------------------------------------

interface Write {
  path: string;
  data: Record<string, unknown>;
}

interface FakeDb {
  db: Firestore;
  writes: Write[];
  docs: Map<string, Record<string, unknown>>;
  queryGet: jest.Mock;
  queryCalls: Array<[string, ...unknown[]]>;
}

function createFakeDb(): FakeDb {
  const writes: Write[] = [];
  const docs = new Map<string, Record<string, unknown>>();
  const queryCalls: Array<[string, ...unknown[]]> = [];
  const queryGet = jest.fn().mockResolvedValue({ docs: [] });
  let autoId = 0;

  const docRef = (path: string): Record<string, unknown> => ({
    id: path.split('/').pop(),
    get: jest.fn(async () => ({ exists: docs.has(path), data: () => docs.get(path) })),
    set: jest.fn(async (data: Record<string, unknown>) => { writes.push({ path, data }); }),
    update: jest.fn(async (data: Record<string, unknown>) => { writes.push({ path, data }); }),
    collection: (name: string) => collectionRef(`${path}/${name}`),
  });
  const collectionRef = (path: string): Record<string, unknown> => ({
    doc: (id?: string) => docRef(`${path}/${id ?? `auto-${++autoId}`}`),
  });
  const query: Record<string, unknown> = {
    where: (...args: unknown[]) => { queryCalls.push(['where', ...args]); return query; },
    orderBy: (...args: unknown[]) => { queryCalls.push(['orderBy', ...args]); return query; },
    limit: (...args: unknown[]) => { queryCalls.push(['limit', ...args]); return query; },
    get: queryGet,
  };

  const db = {
    collection: (name: string) => collectionRef(name),
    collectionGroup: (name: string) => { queryCalls.push(['collectionGroup', name]); return query; },
  } as unknown as Firestore;

  return { db, writes, docs, queryGet, queryCalls };
}

const ts = (d: Date): { toDate: () => Date } => ({ toDate: () => d });
const ACCOUNT_ID = 'user123_threads456';
const ACCOUNT_PATH = `users/user123/threadsAccounts/${ACCOUNT_ID}`;

function storedAccount(): Record<string, unknown> {
  const now = new Date();
  return { userId: 'user123', tokenExpiresAt: ts(now), createdAt: ts(now), updatedAt: ts(now) };
}

describe('FirestoreDAO follower snapshots', () => {
  let fake: FakeDb;
  let dao: FirestoreDAO;

  beforeEach(() => {
    fake = createFakeDb();
    dao = new FirestoreDAO(fake.db);
  });

  it('saveFollowerSnapshot writes under the owning user\'s account with count and ISO date', async () => {
    fake.docs.set(ACCOUNT_PATH, storedAccount());

    const id = await dao.saveFollowerSnapshot(ACCOUNT_ID, 0);

    expect(fake.writes).toHaveLength(1);
    const [write] = fake.writes;
    expect(write.path).toBe(`${ACCOUNT_PATH}/followerSnapshots/${id}`);
    expect(write.data).toMatchObject({ accountId: ACCOUNT_ID, count: 0, createdAt: 'SERVER_TIMESTAMP' });
    expect(new Date(write.data.date as string).toISOString()).toBe(write.data.date);
  });

  it('saveFollowerSnapshot throws and writes nothing for an unknown account', async () => {
    await expect(dao.saveFollowerSnapshot(ACCOUNT_ID, 150)).rejects.toThrow(`Account ${ACCOUNT_ID} not found`);
    expect(fake.writes).toHaveLength(0);
  });

  it('getFollowerSnapshots filters by account and since-date and returns only date/count', async () => {
    fake.queryGet.mockResolvedValueOnce({
      docs: [
        { data: () => ({ date: '2024-01-15T00:00:00.000Z', count: 150, accountId: ACCOUNT_ID, createdAt: 'x' }) },
        { data: () => ({ date: '2024-01-14T00:00:00.000Z', count: 145, accountId: ACCOUNT_ID }) },
      ],
    });
    const since = new Date('2024-01-14T00:00:00.000Z');

    const result = await dao.getFollowerSnapshots(ACCOUNT_ID, since);

    expect(result).toEqual([
      { date: '2024-01-15T00:00:00.000Z', count: 150 },
      { date: '2024-01-14T00:00:00.000Z', count: 145 },
    ]);
    expect(fake.queryCalls).toEqual(expect.arrayContaining([
      ['collectionGroup', 'followerSnapshots'],
      ['where', 'accountId', '==', ACCOUNT_ID],
      ['where', 'date', '>=', since.toISOString()],
    ]));
  });

  it('getFollowerSnapshots returns [] instead of failing the dashboard on query errors', async () => {
    fake.queryGet.mockRejectedValueOnce(new Error('index missing'));
    await expect(dao.getFollowerSnapshots(ACCOUNT_ID)).resolves.toEqual([]);
  });

  it('updateAccountFollowerCount updates the owning user\'s account doc', async () => {
    fake.docs.set(ACCOUNT_PATH, storedAccount());

    await dao.updateAccountFollowerCount(ACCOUNT_ID, 200);

    expect(fake.writes).toEqual([{ path: ACCOUNT_PATH, data: { followersCount: 200, updatedAt: 'SERVER_TIMESTAMP' } }]);
  });
});

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

type Handler = (req: Request, res: Response) => Promise<void>;
interface RouteLayer {
  route?: { path: string; stack: Array<{ handle: Handler }> };
}
interface MockResponse {
  status: jest.Mock;
  json: jest.Mock;
}

const USER_ID = 'user123';
const mockDAO = {
  getThreadsAccount: jest.fn(),
  getFollowerSnapshots: jest.fn(),
  saveFollowerSnapshot: jest.fn(),
};
let router: Router;

async function call(
  path: string,
  input: { query?: Record<string, string>; body?: Record<string, unknown> },
): Promise<MockResponse> {
  const layer = (router.stack as unknown as RouteLayer[]).find((l: RouteLayer) => l.route?.path === path);
  if (!layer?.route) throw new Error(`route ${path} not found`);
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;
  const res: MockResponse = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  const req = { query: input.query ?? {}, body: input.body ?? {}, user: { uid: 'admin' }, effectiveUserId: USER_ID };
  await handler(req as unknown as Request, res as unknown as Response);
  return res;
}

describe('follower analytics routes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    router = createAnalyticsRoutes(mockDAO as unknown as FirestoreDAO);
    mockDAO.getThreadsAccount.mockResolvedValue({ userId: USER_ID, followersCount: 120 });
    mockDAO.getFollowerSnapshots.mockResolvedValue([]);
  });

  describe('GET /followers/history', () => {
    const query = { accountId: ACCOUNT_ID, channelType: 'threads' };

    it('computes change and percent change from the snapshot baseline', async () => {
      mockDAO.getFollowerSnapshots.mockResolvedValue([{ date: '2024-01-01T00:00:00.000Z', count: 100 }]);

      const res = await call('/followers/history', { query: { ...query, days: '7' } });

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        success: true, current: 120, change: 20, percentChange: 20, hasData: true,
      }));
      // Window honours `days`
      const since = mockDAO.getFollowerSnapshots.mock.calls[0][1] as Date;
      const daysAgo = (Date.now() - since.getTime()) / 86_400_000;
      expect(Math.round(daysAgo)).toBe(7);
    });

    it('measures growth from the oldest snapshot in the window, not the newest', async () => {
      // DAO returns snapshots newest first
      mockDAO.getFollowerSnapshots.mockResolvedValue([
        { date: '2024-01-07T00:00:00.000Z', count: 118 },
        { date: '2024-01-04T00:00:00.000Z', count: 110 },
        { date: '2024-01-01T00:00:00.000Z', count: 100 },
      ]);

      const res = await call('/followers/history', { query: { ...query, days: '7' } });

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ current: 120, change: 20, percentChange: 20 }));
    });

    it('reports 0% (not Infinity/NaN) when the baseline is zero', async () => {
      mockDAO.getFollowerSnapshots.mockResolvedValue([{ date: '2024-01-01T00:00:00.000Z', count: 0 }]);

      const res = await call('/followers/history', { query });

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ change: 120, percentChange: 0 }));
    });

    it('tells the client to sync when follower count was never fetched', async () => {
      mockDAO.getThreadsAccount.mockResolvedValue({ userId: USER_ID });

      const res = await call('/followers/history', { query });

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false, needsSync: true }));
    });

    it('rejects accounts the (effective) user does not own', async () => {
      mockDAO.getThreadsAccount.mockResolvedValue({ userId: 'someone-else', followersCount: 999 });

      const res = await call('/followers/history', { query });

      expect(res.status).toHaveBeenCalledWith(403);
      expect(mockDAO.getFollowerSnapshots).not.toHaveBeenCalled();
    });

    it.each([
      [{ channelType: 'threads' }, 'MISSING_ACCOUNT_ID'],
      [{ ...query, channelType: 'myspace' }, 'INVALID_CHANNEL_TYPE'],
      [{ ...query, days: '0' }, 'INVALID_DAYS_PARAMETER'],
      [{ ...query, days: '366' }, 'INVALID_DAYS_PARAMETER'],
      [{ ...query, days: 'abc' }, 'INVALID_DAYS_PARAMETER'],
    ])('returns 400 for %p (%s)', async (q: Record<string, string>, code: string) => {
      const res = await call('/followers/history', { query: q });

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code }));
    });
  });

  describe('POST /followers/snapshot', () => {
    it('saves a snapshot of the owned account\'s current count', async () => {
      const res = await call('/followers/snapshot', { body: { accountId: ACCOUNT_ID, channelType: 'threads' } });

      expect(mockDAO.saveFollowerSnapshot).toHaveBeenCalledWith(ACCOUNT_ID, 120);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, count: 120 }));
    });

    it('does not save a snapshot for an account the user does not own', async () => {
      mockDAO.getThreadsAccount.mockResolvedValue({ userId: 'someone-else', followersCount: 5 });

      const res = await call('/followers/snapshot', { body: { accountId: ACCOUNT_ID, channelType: 'threads' } });

      expect(res.status).toHaveBeenCalledWith(403);
      expect(mockDAO.saveFollowerSnapshot).not.toHaveBeenCalled();
    });
  });
});
