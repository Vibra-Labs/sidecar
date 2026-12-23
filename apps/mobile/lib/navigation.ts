import { Linking } from 'react-native';
import { router, Href } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';

import { logger } from '../services/logger';
import { WEB_SETTINGS_URL } from './webUrls';

export type PostKind = 'published' | 'scheduled';
type PostsSegment = 'drafts' | 'scheduled' | 'published' | 'failed';

/** Typed-route cast: expo-router's generated route types lag until the dev server regenerates them. */
function postDetailHref(id: string, kind: PostKind): Href {
  return { pathname: '/post/[id]', params: { id, kind } } as unknown as Href;
}

export function openPost(id: string, kind: PostKind): void {
  router.push(postDetailHref(id, kind));
}

export function openPosts(segment: PostsSegment): void {
  router.push(`/(tabs)/posts?segment=${segment}`);
}

/** Opens the composer, optionally prefilled with a scheduled time (ISO string). */
export function openComposer(scheduledFor?: string): void {
  if (scheduledFor) {
    router.push({ pathname: '/post/create', params: { scheduledFor } });
  } else {
    router.push('/post/create');
  }
}

/** Opens a URL with the system handler; failures are logged, never thrown. */
export function openUrl(url: string): void {
  Linking.openURL(url).catch((err: unknown) => logger.error('Navigation', `Failed to open ${url}:`, err));
}

/** Opens web settings in an in-app browser, falling back to the system browser. */
export async function openWebSettings(): Promise<void> {
  try {
    await WebBrowser.openBrowserAsync(WEB_SETTINGS_URL);
  } catch (error) {
    logger.error('Navigation', 'Failed to open web settings in browser, falling back to Linking:', error);
    openUrl(WEB_SETTINGS_URL);
  }
}
