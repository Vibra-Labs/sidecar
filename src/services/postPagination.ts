/**
 * Shared helpers for paging backwards through a channel's synced post archive.
 *
 * Backend contract (GET /posts, /bluesky/posts, /mastodon/posts):
 *   ?limit=<=500&before=<ISO>  →  { posts, nextCursor }
 *   nextCursor is the ISO publishedAt of the oldest returned post when more may exist, else null.
 *
 * A `fetchPage(accountId, { limit, before })` function must resolve to { posts, nextCursor }.
 */

export const MAX_PAGE_SIZE = 500;
export const DEFAULT_MAX_POSTS = 5000;

/** Any synced post; paging only relies on publishedAt. */
export interface PagedPost {
  publishedAt?: string | Date;
  [field: string]: unknown;
}

export interface PostsPage<T extends PagedPost = PagedPost> {
  posts: T[];
  nextCursor: string | null;
}

export interface PageParams {
  limit?: number;
  before?: string | Date | null;
}

export type FetchPage<T extends PagedPost = PagedPost> = (
  accountId: string,
  params: { limit: number; before: string | null }
) => Promise<PostsPage<T>>;

/**
 * Build the `{ posts, nextCursor }` page result from an API response.
 */
export function toPostsPage<T extends PagedPost = PagedPost>(
  result: { posts?: T[]; nextCursor?: string | null } | null | undefined
): PostsPage<T> {
  return {
    posts: result?.posts || [],
    nextCursor: result?.nextCursor || null,
  };
}

/**
 * Append limit/before to a URLSearchParams instance.
 */
export function appendPageParams(params: URLSearchParams, { limit = 50, before = null }: PageParams = {}): URLSearchParams {
  params.set('limit', String(Math.min(limit, MAX_PAGE_SIZE)));
  if (before) {
    params.set('before', before instanceof Date ? before.toISOString() : before);
  }
  return params;
}

/**
 * Fetch up to `limit` newest posts, paging internally when limit > MAX_PAGE_SIZE.
 */
export async function fetchPostsUpTo<T extends PagedPost>(fetchPage: FetchPage<T>, accountId: string, limit: number): Promise<T[]> {
  const posts: T[] = [];
  let before: string | null = null;

  while (posts.length < limit) {
    const pageSize = Math.min(limit - posts.length, MAX_PAGE_SIZE);
    const page: PostsPage<T> = await fetchPage(accountId, { limit: pageSize, before });
    posts.push(...page.posts);
    if (!page.nextCursor || page.posts.length === 0) break;
    before = page.nextCursor;
  }

  return posts;
}

/**
 * Fetch the whole archive (newest first), stopping when there are no more pages,
 * posts are older than `since`, or `maxPosts` is reached.
 */
export async function fetchAllPosts<T extends PagedPost>(
  fetchPage: FetchPage<T>,
  accountId: string,
  { since = null, maxPosts = DEFAULT_MAX_POSTS }: { since?: string | Date | null; maxPosts?: number } = {}
): Promise<T[]> {
  const sinceTime = since ? new Date(since).getTime() : null;
  const posts: T[] = [];
  let before: string | null = null;

  while (posts.length < maxPosts) {
    const pageSize = Math.min(maxPosts - posts.length, MAX_PAGE_SIZE);
    const page: PostsPage<T> = await fetchPage(accountId, { limit: pageSize, before });

    let reachedSince = false;
    for (const post of page.posts) {
      if (sinceTime !== null && new Date(post.publishedAt as string | Date).getTime() < sinceTime) {
        reachedSince = true;
        break;
      }
      posts.push(post);
    }

    if (reachedSince || !page.nextCursor || page.posts.length === 0) break;
    before = page.nextCursor;
  }

  return posts.slice(0, maxPosts);
}
