/**
 * Post archive tests: syncing never deletes or clobbers older posts,
 * and post reads support `before` pagination.
 */
import { FirestoreDAO } from '../dao/firestore';
import { buildNextCursor, parseBeforeParam, parsePostsLimit } from '../utils/postPagination';

jest.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    serverTimestamp: jest.fn(() => 'SERVER_TIMESTAMP'),
    delete: jest.fn(() => 'FIELD_DELETE'),
  },
}));

type WhereCall = [string, string, unknown];

interface MockQuery {
  where: jest.Mock;
  orderBy: jest.Mock;
  limit: jest.Mock;
  get: jest.Mock;
  whereCalls: WhereCall[];
  limitCalls: number[];
}

const ts = (iso: string) => ({ toDate: () => new Date(iso) });

function createQuery(docs: Array<Record<string, unknown>>): MockQuery {
  const query: MockQuery = {
    whereCalls: [],
    limitCalls: [],
    where: jest.fn(),
    orderBy: jest.fn(),
    limit: jest.fn(),
    get: jest.fn(),
  };
  query.where.mockImplementation((field: string, op: string, value: unknown) => {
    query.whereCalls.push([field, op, value]);
    return query;
  });
  query.orderBy.mockImplementation(() => query);
  query.limit.mockImplementation((n: number) => {
    query.limitCalls.push(n);
    return query;
  });
  query.get.mockResolvedValue({
    empty: docs.length === 0,
    docs: docs.map((data) => ({ data: () => data, ref: { id: String(data.id) } })),
  });
  return query;
}

describe('Post archive - reads', () => {
  const docs = [
    { id: 'a', accountId: 'acc', publishedAt: ts('2024-06-03T00:00:00Z'), ingestedAt: ts('2024-06-03T00:00:00Z'), updatedAt: ts('2024-06-03T00:00:00Z') },
    { id: 'b', accountId: 'acc', publishedAt: ts('2024-06-02T00:00:00Z'), ingestedAt: ts('2024-06-02T00:00:00Z'), updatedAt: ts('2024-06-02T00:00:00Z') },
  ];

  const cases: Array<[string, string, (dao: FirestoreDAO, before?: Date) => Promise<any[]>]> = [
    ['threadsPosts', 'getThreadsPosts', (dao, before) => dao.getThreadsPosts('acc', 2, undefined, before)],
    ['blueskyPosts', 'getBlueskyPosts', (dao, before) => dao.getBlueskyPosts('acc', 2, before)],
    ['instagramPosts', 'getInstagramPosts', (dao, before) => dao.getInstagramPosts('acc', 2, before)],
    ['mastodonPosts', 'getMastodonPosts', (dao, before) => dao.getMastodonPosts('acc', 2, before)],
  ];

  test.each(cases)('%s: applies publishedAt < before filter when provided (%s)', async (collection, _name, call) => {
    const query = createQuery(docs);
    const db = { collectionGroup: jest.fn(() => query) } as any;
    const dao = new FirestoreDAO(db);
    const before = new Date('2024-06-05T00:00:00Z');

    const posts = await call(dao, before);

    expect(db.collectionGroup).toHaveBeenCalledWith(collection);
    expect(query.whereCalls).toContainEqual(['accountId', '==', 'acc']);
    expect(query.whereCalls).toContainEqual(['publishedAt', '<', before]);
    expect(query.limitCalls).toEqual([2]);
    expect(posts).toHaveLength(2);
    expect(posts[0].publishedAt).toBeInstanceOf(Date);
  });

  test.each(cases)('%s: no publishedAt filter without before (%s)', async (_collection, _name, call) => {
    const query = createQuery(docs);
    const dao = new FirestoreDAO({ collectionGroup: jest.fn(() => query) } as any);

    await call(dao);

    expect(query.whereCalls.filter(([field]) => field === 'publishedAt')).toHaveLength(0);
  });

  test('getThreadsPosts keeps existing after filter', async () => {
    const query = createQuery([]);
    const dao = new FirestoreDAO({ collectionGroup: jest.fn(() => query) } as any);

    await dao.getThreadsPosts('acc', 10, '2024-01-01T00:00:00Z');

    expect(query.whereCalls).toContainEqual(['publishedAt', '>', new Date('2024-01-01T00:00:00Z')]);
  });

  test('tolerates docs missing ingestedAt/updatedAt timestamps', async () => {
    const query = createQuery([{ id: 'x', accountId: 'acc', publishedAt: ts('2024-06-01T00:00:00Z') }]);
    const dao = new FirestoreDAO({ collectionGroup: jest.fn(() => query) } as any);

    const posts = await dao.getThreadsPosts('acc', 10);

    expect(posts).toHaveLength(1);
  });
});

describe('Post archive - sync never deletes or clobbers history', () => {
  function createDb(existing: Record<string, unknown> | null) {
    const batch = { set: jest.fn(), update: jest.fn(), delete: jest.fn(), commit: jest.fn() };
    const docRef: any = {
      get: jest.fn().mockResolvedValue({ exists: !!existing, data: () => existing }),
      delete: jest.fn(),
    };
    const collection: any = {
      doc: jest.fn(() => docRef),
      where: jest.fn(),
      get: jest.fn(),
    };
    docRef.collection = jest.fn(() => collection);
    const db = { collection: jest.fn(() => collection), batch: jest.fn(() => batch) } as any;
    return { db, batch, docRef };
  }

  const upserts: Array<[string, (dao: FirestoreDAO, metrics: Record<string, number>, text: string) => Promise<number>]> = [
    ['threads', (dao, metrics, text) => dao.upsertThreadsPosts('u', 'acc', [{ id: 'p1', text, permalink: 'x', timestamp: '2024-06-01T00:00:00Z', metrics } as any])],
    ['bluesky', (dao, metrics, text) => dao.upsertBlueskyPosts('u', 'acc', [{ id: 'p1', text, permalink: 'x', timestamp: '2024-06-01T00:00:00Z', metrics }])],
    ['instagram', (dao, metrics, text) => dao.upsertInstagramPosts('u', 'acc', [{ id: 'p1', text, permalink: 'x', timestamp: '2024-06-01T00:00:00Z', metrics }])],
    ['mastodon', (dao, metrics, text) => dao.upsertMastodonPosts('u', 'acc', [{ id: 'p1', text, permalink: 'x', timestamp: '2024-06-01T00:00:00Z', metrics }])],
  ];

  test.each(upserts)('%s: upsert never deletes documents', async (_name, upsert) => {
    const { db, batch, docRef } = createDb(null);
    const dao = new FirestoreDAO(db);

    await upsert(dao, { likes: 1 }, 'hello');

    expect(batch.delete).not.toHaveBeenCalled();
    expect(docRef.delete).not.toHaveBeenCalled();
    expect(batch.set).toHaveBeenCalledTimes(1);
  });

  test.each(upserts)('%s: existing post keeps metrics/text/ingestedAt when sync returns empty data', async (_name, upsert) => {
    const existing = {
      text: 'original text',
      content: 'original text',
      metrics: { likes: 42, replies: 3 },
      ingestedAt: ts('2024-01-01T00:00:00Z'),
      postType: 'scheduled_post',
    };
    const { db, batch } = createDb(existing);
    const dao = new FirestoreDAO(db);

    await upsert(dao, { likes: 0, replies: 0 }, '');

    expect(batch.delete).not.toHaveBeenCalled();
    expect(batch.update).toHaveBeenCalledTimes(1);
    const update = batch.update.mock.calls[0][1];
    // Fallback zeros never overwrite stored metrics (merged per field)
    expect(update.metrics).toEqual({ likes: 42, replies: 3 });
    expect(update.text).toBeUndefined();
    expect(update.content).toBeUndefined();
    expect(update.ingestedAt).toBeUndefined();
    expect(update.postType).toBeUndefined();
  });

  test.each(upserts)('%s: existing post gets fresh non-empty metrics', async (_name, upsert) => {
    const { db, batch } = createDb({ text: 'old', metrics: { likes: 1 } });
    const dao = new FirestoreDAO(db);

    await upsert(dao, { likes: 7 }, 'edited');

    const update = batch.update.mock.calls[0][1];
    expect(update.metrics).toEqual({ likes: 7 });
  });

  test('cleanupDuplicateMastodonPosts only removes docs sharing a real status id', async () => {
    const batch = { delete: jest.fn(), commit: jest.fn() };
    const mkDoc = (id: string, mastodonPostId?: string) => ({ ref: { id }, data: () => ({ mastodonPostId }) });
    const snapshot = {
      docs: [mkDoc('1', 's1'), mkDoc('2', 's1'), mkDoc('3', 's2'), mkDoc('4'), mkDoc('5')],
    };
    const query: any = { where: jest.fn(() => query), orderBy: jest.fn(() => query), get: jest.fn().mockResolvedValue(snapshot) };
    const userDoc: any = { collection: jest.fn(() => query) };
    const db = { collection: jest.fn(() => ({ doc: jest.fn(() => userDoc) })), batch: jest.fn(() => batch) } as any;
    const dao = new FirestoreDAO(db);

    const result = await dao.cleanupDuplicateMastodonPosts('u', 'acc');

    expect(result.duplicatesRemoved).toBe(1);
    expect(batch.delete).toHaveBeenCalledTimes(1);
    expect(batch.delete).toHaveBeenCalledWith({ id: '2' });
  });
});

describe('postPagination helpers', () => {
  test('parsePostsLimit caps at 500 and defaults', () => {
    expect(parsePostsLimit('2000')).toBe(500);
    expect(parsePostsLimit('500')).toBe(500);
    expect(parsePostsLimit('120')).toBe(120);
    expect(parsePostsLimit(undefined)).toBe(50);
    expect(parsePostsLimit('abc', 100)).toBe(100);
    expect(parsePostsLimit('-5')).toBe(50);
  });

  test('parseBeforeParam', () => {
    expect(parseBeforeParam(undefined)).toBeUndefined();
    expect(parseBeforeParam('')).toBeUndefined();
    expect(parseBeforeParam('garbage')).toBeNull();
    expect(parseBeforeParam(['a', 'b'])).toBeNull();
    expect(parseBeforeParam('2024-06-01T00:00:00.000Z')).toEqual(new Date('2024-06-01T00:00:00.000Z'));
  });

  test('buildNextCursor', () => {
    const posts = [{ publishedAt: new Date('2024-06-02T00:00:00Z') }, { publishedAt: new Date('2024-06-01T00:00:00Z') }];
    expect(buildNextCursor(posts, 2)).toBe('2024-06-01T00:00:00.000Z');
    expect(buildNextCursor(posts, 3)).toBeNull();
    expect(buildNextCursor([], 50)).toBeNull();
    expect(buildNextCursor([{ publishedAt: '2024-06-01T00:00:00Z' }], 1)).toBe('2024-06-01T00:00:00.000Z');
  });
});
