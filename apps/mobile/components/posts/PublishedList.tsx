import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { router } from 'expo-router';

import { apiService, getErrorMessage } from '../../services/api';
import { logger } from '../../services/logger';
import { Post } from '../../types';
import { PostCard } from '../PostCard';
import { EmptyState } from '../EmptyState';
import { PostsFlashList } from './PostsFlashList';
import { cachePosts } from './postCache';
import { openPost } from '../../lib/navigation';
import { computeAverageViews, groupPublishedByDay } from './postUtils';

const PAGE_SIZE = 20;

export function PublishedList({ accountId }: { accountId: string }): React.ReactElement {
  const [posts, setPosts] = useState<Post[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);
  const requestId = useRef<number>(0);

  const loadFirstPage = useCallback(
    async (mode: 'initial' | 'refresh'): Promise<void> => {
      const id = ++requestId.current;
      if (mode === 'initial') setLoading(true);
      try {
        const page = await apiService.getPostsPage(accountId, { limit: PAGE_SIZE });
        if (id !== requestId.current) return;
        cachePosts(page.posts);
        setPosts(page.posts);
        setCursor(page.nextCursor);
        setError(null);
        setMoreError(null);
      } catch (err) {
        logger.error('PublishedList', 'Failed to load posts:', err);
        if (id === requestId.current) setError(getErrorMessage(err, "Couldn't load your posts."));
      } finally {
        if (id === requestId.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [accountId]
  );

  useEffect(() => {
    setPosts([]);
    setCursor(null);
    loadFirstPage('initial');
  }, [loadFirstPage]);

  const loadMore = useCallback(async (): Promise<void> => {
    if (!cursor || loadingMore || loading || refreshing) return;
    // A first-page load (refresh or account switch) bumps requestId and makes this page stale
    const id = requestId.current;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await apiService.getPostsPage(accountId, { limit: PAGE_SIZE, cursor });
      if (id !== requestId.current) return;
      cachePosts(page.posts);
      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...page.posts.filter((p) => !seen.has(p.id))];
      });
      setCursor(page.nextCursor);
    } catch (err) {
      logger.error('PublishedList', 'Failed to load more posts:', err);
      if (id === requestId.current) setMoreError(getErrorMessage(err, "Couldn't load more posts."));
    } finally {
      setLoadingMore(false);
    }
  }, [accountId, cursor, loadingMore, loading, refreshing]);

  const rows = useMemo(() => groupPublishedByDay(posts), [posts]);
  const averageViews = useMemo(() => computeAverageViews(posts), [posts]);

  return (
    <PostsFlashList
      rows={rows}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        loadFirstPage('refresh');
      }}
      errorMessage={error}
      onRetry={() => loadFirstPage('initial')}
      onEndReached={loadMore}
      loadingMore={loadingMore}
      loadMoreError={moreError}
      onRetryMore={loadMore}
      renderItem={(post, index) => (
        <PostCard
          post={post}
          index={index}
          showPerformance
          averageViews={averageViews}
          onPress={() => openPost(post.id, 'published')}
        />
      )}
      empty={
        <EmptyState
          icon="paper-plane-outline"
          title="Nothing published yet"
          description="Once a post goes live you'll see how it performed here."
          actionLabel="Write a post"
          onAction={() => router.push('/post/create')}
        />
      }
    />
  );
}
