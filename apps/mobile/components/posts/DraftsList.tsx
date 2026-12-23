import React, { useCallback, useMemo, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';

import { listDrafts, deleteDraft } from '../../services/drafts';
import { logger } from '../../services/logger';
import { Draft, Post } from '../../types';
import { useToast } from '../../hooks';
import { SwipeablePostCard } from '../SwipeablePostCard';
import { EmptyState } from '../EmptyState';
import { PostsFlashList } from './PostsFlashList';
import { ListRow } from './postUtils';

/** Drafts reuse PostCard by presenting them as posts with status 'draft'. */
function draftToPost(draft: Draft): Post {
  return {
    id: draft.id,
    text: draft.text || 'Empty draft',
    status: 'draft',
    platform: draft.platform ?? undefined,
    accountId: draft.accountId ?? undefined,
    mediaUrl: draft.mediaUris[0],
  };
}

export function DraftsList(): React.ReactElement {
  const toast = useToast();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      setDrafts(await listDrafts());
      setError(null);
    } catch (err) {
      logger.error('DraftsList', 'Failed to load drafts:', err);
      setError("Couldn't load your drafts.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Drafts are local and can change in the composer, so refresh whenever the tab regains focus.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const rows = useMemo<ListRow<Post>[]>(
    () => drafts.map((d) => ({ type: 'item', key: d.id, item: draftToPost(d) })),
    [drafts]
  );

  const openDraft = (id: string): void => {
    router.push({ pathname: '/post/create', params: { draftId: id } });
  };

  const handleDelete = async (post: { id: string }): Promise<void> => {
    try {
      await deleteDraft(post.id);
      setDrafts((prev) => prev.filter((d) => d.id !== post.id));
    } catch (err) {
      logger.error('DraftsList', 'Failed to delete draft:', err);
      toast.error('Could not delete draft', 'Please try again.');
    }
  };

  return (
    <PostsFlashList
      rows={rows}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        load();
      }}
      errorMessage={error}
      onRetry={load}
      renderItem={(post, index) => (
        <SwipeablePostCard
          post={post}
          index={index}
          onPress={() => openDraft(post.id)}
          onEdit={() => openDraft(post.id)}
          onDelete={handleDelete}
        />
      )}
      empty={
        <EmptyState
          icon="create-outline"
          title="No drafts"
          description="Ideas you save in the composer wait here until you're ready to post."
          actionLabel="Write a post"
          onAction={() => router.push('/post/create')}
        />
      }
    />
  );
}
