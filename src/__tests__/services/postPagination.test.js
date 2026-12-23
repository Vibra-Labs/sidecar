import { fetchPostsUpTo, fetchAllPosts, MAX_PAGE_SIZE } from '../../services/postPagination';
import threadsApiService from '../../services/threadsApi';
import blueskyApiService from '../../services/blueskyApi';
import mastodonApiService from '../../services/mastodonApi';
import instagramApiService from '../../services/instagramApi';
import telegramApiService from '../../services/telegramApi';
import facebookApiService from '../../services/facebookApi';
import channelApiService from '../../services/channelApi';
import { getAuth } from 'firebase/auth';

jest.mock('firebase/auth', () => ({
  getAuth: jest.fn(),
}));

global.fetch = jest.fn();

const HOUR = 3600000;
const START = Date.UTC(2024, 5, 30);

// Builds an in-memory archive of `total` posts and a fetchPage that honours limit/before.
function makeArchive(total) {
  const all = Array.from({ length: total }, (_, i) => ({
    id: `p${i}`,
    publishedAt: new Date(START - i * HOUR).toISOString(),
  }));
  const fetchPage = jest.fn(async (accountId, { limit, before }) => {
    const older = before ? all.filter(p => p.publishedAt < before) : all;
    const posts = older.slice(0, Math.min(limit, MAX_PAGE_SIZE));
    const nextCursor = posts.length === limit ? posts[posts.length - 1].publishedAt : null;
    return { posts, nextCursor };
  });
  return { all, fetchPage };
}

function mockJsonResponse(body) {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: jest.fn().mockResolvedValue(body),
  };
}

describe('postPagination helpers', () => {
  test('fetchPostsUpTo returns a single page when limit <= 500', async () => {
    const { fetchPage } = makeArchive(1000);
    const posts = await fetchPostsUpTo(fetchPage, 'acc', 200);
    expect(posts).toHaveLength(200);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenCalledWith('acc', { limit: 200, before: null });
  });

  test('fetchPostsUpTo pages internally for limits > 500', async () => {
    const { all, fetchPage } = makeArchive(1200);
    const posts = await fetchPostsUpTo(fetchPage, 'acc', 1000);
    expect(posts).toHaveLength(1000);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(fetchPage.mock.calls[1][1]).toEqual({ limit: 500, before: all[499].publishedAt });
    expect(posts.map(p => p.id)).toEqual(all.slice(0, 1000).map(p => p.id));
  });

  test('fetchPostsUpTo stops when archive runs out', async () => {
    const { fetchPage } = makeArchive(600);
    const posts = await fetchPostsUpTo(fetchPage, 'acc', 1000);
    expect(posts).toHaveLength(600);
  });

  test('fetchAllPosts pages until nextCursor is null', async () => {
    const { fetchPage } = makeArchive(1234);
    const posts = await fetchAllPosts(fetchPage, 'acc');
    expect(posts).toHaveLength(1234);
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });

  test('fetchAllPosts stops at maxPosts', async () => {
    const { fetchPage } = makeArchive(5000);
    const posts = await fetchAllPosts(fetchPage, 'acc', { maxPosts: 700 });
    expect(posts).toHaveLength(700);
    expect(fetchPage.mock.calls[1][1].limit).toBe(200);
  });

  test('fetchAllPosts stops once posts are older than since', async () => {
    const { fetchPage } = makeArchive(5000);
    const since = new Date(START - 799.5 * HOUR); // posts 0..799 are newer
    const posts = await fetchAllPosts(fetchPage, 'acc', { since });
    expect(posts).toHaveLength(800);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  test.each([
    ['fetchAllPosts', (fetchPage) => fetchAllPosts(fetchPage, 'acc')],
    ['fetchPostsUpTo', (fetchPage) => fetchPostsUpTo(fetchPage, 'acc', 1000)],
  ])('%s stops on an empty page even if the server still returns a cursor', async (_name, run) => {
    let calls = 0;
    const fetchPage = jest.fn(async () => {
      if (++calls > 3) throw new Error('kept paging past an empty page');
      return { posts: [], nextCursor: '2024-01-01T00:00:00.000Z' };
    });
    await expect(run(fetchPage)).resolves.toEqual([]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  test('fetchAllPosts accepts since as ISO string', async () => {
    const { fetchPage } = makeArchive(100);
    const posts = await fetchAllPosts(fetchPage, 'acc', { since: new Date(START - 9.5 * HOUR).toISOString() });
    expect(posts).toHaveLength(10);
  });
});

describe('platform services getPostsPage / getAllPosts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getAuth.mockReturnValue({ currentUser: { getIdToken: jest.fn().mockResolvedValue('token') } });
  });

  const services = [
    ['threads', threadsApiService, '/posts'],
    ['bluesky', blueskyApiService, '/bluesky/posts'],
    ['mastodon', mastodonApiService, '/mastodon/posts'],
    ['instagram', instagramApiService, '/posts'],
    ['telegram', telegramApiService, '/posts'],
  ];

  test.each(services)('%s getPostsPage sends limit/before and returns { posts, nextCursor }', async (_name, service, path) => {
    global.fetch.mockResolvedValue(mockJsonResponse({ posts: [{ id: '1' }], nextCursor: '2024-01-01T00:00:00.000Z' }));

    const page = await service.getPostsPage('acc', { limit: 25, before: '2024-02-01T00:00:00.000Z' });

    expect(page).toEqual({ posts: [{ id: '1' }], nextCursor: '2024-01-01T00:00:00.000Z' });
    const url = new URL(global.fetch.mock.calls[0][0], 'http://localhost');
    expect(url.pathname.endsWith(path)).toBe(true);
    expect(url.searchParams.get('accountId')).toBe('acc');
    expect(url.searchParams.get('limit')).toBe('25');
    expect(url.searchParams.get('before')).toBe('2024-02-01T00:00:00.000Z');
  });

  test.each(services)('%s getPostsPage treats a missing nextCursor as null', async (_name, service) => {
    global.fetch.mockResolvedValue(mockJsonResponse({ posts: [] }));
    const page = await service.getPostsPage('acc');
    expect(page).toEqual({ posts: [], nextCursor: null });
  });

  test.each(services)('%s getAllPosts follows nextCursor', async (_name, service) => {
    global.fetch
      .mockResolvedValueOnce(mockJsonResponse({ posts: [{ id: 'a', publishedAt: '2024-03-02T00:00:00.000Z' }], nextCursor: '2024-03-02T00:00:00.000Z' }))
      .mockResolvedValueOnce(mockJsonResponse({ posts: [{ id: 'b', publishedAt: '2024-03-01T00:00:00.000Z' }], nextCursor: null }));

    const posts = await service.getAllPosts('acc');

    expect(posts.map(p => p.id)).toEqual(['a', 'b']);
    const secondUrl = new URL(global.fetch.mock.calls[1][0], 'http://localhost');
    expect(secondUrl.searchParams.get('before')).toBe('2024-03-02T00:00:00.000Z');
  });

  test('threads getPosts(1000) pages internally and returns an array', async () => {
    const firstPage = Array.from({ length: 500 }, (_, i) => ({ id: `a${i}` }));
    global.fetch
      .mockResolvedValueOnce(mockJsonResponse({ posts: firstPage, nextCursor: '2024-01-01T00:00:00.000Z' }))
      .mockResolvedValueOnce(mockJsonResponse({ posts: [{ id: 'last' }], nextCursor: null }));

    const posts = await threadsApiService.getPosts('acc', 1000);

    expect(posts).toHaveLength(501);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  test('instagram getPosts keeps returning a { posts } object', async () => {
    global.fetch.mockResolvedValue(mockJsonResponse({ posts: [{ id: '1' }], nextCursor: null }));
    const result = await instagramApiService.getPosts('acc', 10);
    expect(result.posts).toEqual([{ id: '1' }]);
  });

  test('facebook getPostsPage is a single live page with null cursor', async () => {
    const spy = jest.spyOn(facebookApiService, 'getPagePosts').mockResolvedValue([{ id: 'fb1' }]);

    expect(await facebookApiService.getPostsPage('page1', { limit: 20 })).toEqual({ posts: [{ id: 'fb1' }], nextCursor: null });
    expect(await facebookApiService.getPostsPage('page1', { before: '2024-01-01T00:00:00.000Z' })).toEqual({ posts: [], nextCursor: null });
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

describe('channelApiService.getPostsPage / getAllPosts', () => {
  afterEach(() => jest.restoreAllMocks());

  test('routes to the platform service', async () => {
    const pageSpy = jest.spyOn(blueskyApiService, 'getPostsPage').mockResolvedValue({ posts: [], nextCursor: null });
    const allSpy = jest.spyOn(mastodonApiService, 'getAllPosts').mockResolvedValue([]);

    await channelApiService.getPostsPage('bluesky', 'acc', { limit: 10 });
    await channelApiService.getAllPosts('mastodon', 'acc', { maxPosts: 50 });

    expect(pageSpy).toHaveBeenCalledWith('acc', { limit: 10 });
    expect(allSpy).toHaveBeenCalledWith('acc', { maxPosts: 50 });
  });

  test('extracts the Facebook pageId', async () => {
    const spy = jest.spyOn(facebookApiService, 'getPostsPage').mockResolvedValue({ posts: [], nextCursor: null });
    await channelApiService.getPostsPage('facebook', 'user1_page9', {});
    expect(spy).toHaveBeenCalledWith('page9', {});
  });
});
