import { Post } from '../../types';

/** In-memory handoff so the detail screen can render a tapped post instantly. */
const publishedPosts = new Map<string, Post>();

export function cachePosts(posts: Post[]): void {
  posts.forEach((post) => publishedPosts.set(post.id, post));
}

export function getCachedPost(id: string): Post | undefined {
  return publishedPosts.get(id);
}
