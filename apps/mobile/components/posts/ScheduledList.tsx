import React, { useMemo } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { apiService } from '../../services/api';
import { logger } from '../../services/logger';
import { ScheduledPost } from '../../types';
import { useToast } from '../../hooks';
import { useThemeColors } from '../../hooks/useThemeColors';
import { SwipeablePostCard } from '../SwipeablePostCard';
import { EmptyState } from '../EmptyState';
import { Text } from '../ui/Text';
import { Button } from '../ui/Button';
import { PostsFlashList } from './PostsFlashList';
import { openPost } from '../../lib/navigation';
import { groupScheduled, sortScheduled } from './postUtils';

interface ScheduledListProps {
  /** 'failed' shows only failed posts; 'pending' shows everything still in the queue. */
  mode: 'pending' | 'failed';
  posts: ScheduledPost[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  onRefresh: () => void;
  onRetryLoad: () => void;
  onDeleted: (id: string) => void;
}

const openEditor = (id: string): void => {
  router.push({ pathname: '/post/create', params: { editId: id } });
};

export function ScheduledList({
  mode,
  posts,
  loading,
  refreshing,
  error,
  onRefresh,
  onRetryLoad,
  onDeleted,
}: ScheduledListProps): React.ReactElement {
  const toast = useToast();
  const colors = useThemeColors();

  const rows = useMemo(() => {
    if (mode === 'failed') {
      return sortScheduled(posts.filter((p) => p.status === 'failed')).map((item) => ({
        type: 'item' as const,
        key: item.id,
        item,
      }));
    }
    return groupScheduled(posts.filter((p) => p.status !== 'failed' && p.status !== 'published'));
  }, [posts, mode]);

  const handleDelete = async (post: { id: string }): Promise<void> => {
    try {
      await apiService.deleteScheduledPost(post.id);
      onDeleted(post.id);
      toast.success('Scheduled post deleted');
    } catch (err) {
      logger.error('ScheduledList', 'Failed to delete scheduled post:', err);
      toast.error('Could not delete post', 'It is still scheduled. Please try again.');
    }
  };

  return (
    <PostsFlashList
      rows={rows}
      loading={loading}
      refreshing={refreshing}
      onRefresh={onRefresh}
      errorMessage={error}
      onRetry={onRetryLoad}
      renderItem={(post, index) => (
        <View>
          <SwipeablePostCard
            post={post}
            index={index}
            onPress={() => openPost(post.id, 'scheduled')}
            onEdit={() => openEditor(post.id)}
            onDelete={handleDelete}
          />
          {post.status === 'failed' && (
            <View className="-mt-1 mb-3 flex-row items-center gap-3 rounded-control bg-destructive/15 p-3">
              <Ionicons name="alert-circle" size={20} color={colors.destructive} />
              <Text variant="footnote" className="flex-1" numberOfLines={3}>
                {post.failureReason || 'This post could not be published.'}
              </Text>
              <Button
                size="sm"
                variant="tinted"
                onPress={() => openEditor(post.id)}
                accessibilityLabel="Edit and retry failed post"
              >
                Edit & retry
              </Button>
            </View>
          )}
        </View>
      )}
      empty={
        <EmptyState
          icon="calendar-outline"
          title={mode === 'failed' ? 'No failed posts' : 'Nothing scheduled'}
          description="Schedule a post and Sidecar publishes it for you at the right time."
          actionLabel="Schedule a post"
          onAction={() => router.push('/post/create')}
        />
      }
    />
  );
}
