/**
 * Post sync upserts: large syncs must be split under Firestore's 500-write batch cap,
 * and re-syncs must never overwrite real metrics with fallback zeros.
 */
import { FirestoreDAO } from '../dao/firestore';
import { FakeFirestore } from './helpers/fakeFirestore';

jest.mock('firebase-admin/firestore', () => require('./helpers/fakeFirestore').firestoreModuleMock);

interface SyncPost {
  id: string;
  text: string;
  permalink: string;
  timestamp: string;
  metrics: Record<string, number>;
}

let db: FakeFirestore;
let dao: FirestoreDAO;

const makePosts = (count: number, metrics: Record<string, number> = { likes: 1 }): SyncPost[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `p${i}`,
    text: `post ${i}`,
    permalink: `https://example.com/p${i}`,
    timestamp: '2026-01-01T00:00:00Z',
    metrics,
  }));

beforeEach(() => {
  db = new FakeFirestore();
  dao = new FirestoreDAO(db.asFirestore());
});

describe('sync upserts with more than 500 posts', () => {
  test('upsertThreadsPosts saves all 1000 posts across several batches', async () => {
    await expect(dao.upsertThreadsPosts('u1', 'acc', makePosts(1000))).resolves.toBe(1000);
    expect(db.read('users/u1/threadsPosts/acc_p999')).toBeDefined();
    expect(db.commits).toBeGreaterThan(1);
  });

  test('upsertBlueskyPosts saves all 600 posts', async () => {
    await expect(dao.upsertBlueskyPosts('u1', 'acc', makePosts(600))).resolves.toBe(600);
    expect(db.read('users/u1/blueskyPosts/p599')).toBeDefined();
  });

  test('upsertInstagramPosts saves all 600 posts', async () => {
    await expect(dao.upsertInstagramPosts('u1', 'acc', makePosts(600))).resolves.toBe(600);
    expect(db.read('users/u1/instagramPosts/p599')).toBeDefined();
  });

  test('upsertMastodonPosts saves all 600 posts', async () => {
    await expect(dao.upsertMastodonPosts('u1', 'acc', makePosts(600))).resolves.toBe(600);
    expect(db.read('users/u1/mastodonPosts/p599')).toBeDefined();
  });
});

describe('sync upserts merge metrics per field', () => {
  test('a partial zero does not overwrite a real stored metric', async () => {
    await dao.upsertThreadsPosts('u1', 'acc', makePosts(1, { views: 500, likes: 20, replies: 3 }));

    // Insights call failed for views (fallback 0) but likes grew
    await dao.upsertThreadsPosts('u1', 'acc', makePosts(1, { views: 0, likes: 25, replies: 0 }));

    expect(db.read('users/u1/threadsPosts/acc_p0')?.metrics).toEqual({ views: 500, likes: 25, replies: 3 });
  });

  test('stored metrics missing from the incoming sync are kept', async () => {
    await dao.upsertMastodonPosts('u1', 'acc', makePosts(1, { favourites: 4, reblogs: 2 }));
    await dao.upsertMastodonPosts('u1', 'acc', makePosts(1, { favourites: 6 }));

    expect(db.read('users/u1/mastodonPosts/p0')?.metrics).toEqual({ favourites: 6, reblogs: 2 });
  });
});
