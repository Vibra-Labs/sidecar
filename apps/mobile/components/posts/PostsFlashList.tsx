import React from 'react';
import { RefreshControl, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';

import { Text } from '../ui/Text';
import { ErrorState } from '../ui/ErrorState';
import { PostCardSkeleton } from '../ui/Skeleton';
import { useThemeColors } from '../../hooks/useThemeColors';
import { ListRow } from './postUtils';

interface PostsFlashListProps<T> {
  rows: ListRow<T>[];
  renderItem: (item: T, index: number) => React.ReactElement;
  loading: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  /** Shown instead of the list when the first load failed (never an empty state). */
  errorMessage?: string | null;
  onRetry: () => void;
  empty: React.ReactElement;
  onEndReached?: () => void;
  loadingMore?: boolean;
  /** Error from loading a further page; the loaded rows stay visible. */
  loadMoreError?: string | null;
  onRetryMore?: () => void;
}

export function PostsFlashList<T>({
  rows,
  renderItem,
  loading,
  refreshing,
  onRefresh,
  errorMessage,
  onRetry,
  empty,
  onEndReached,
  loadingMore,
  loadMoreError,
  onRetryMore,
}: PostsFlashListProps<T>): React.ReactElement {
  const { primary } = useThemeColors();

  if (loading) {
    return (
      <View className="px-4 pt-2" style={{ gap: 12 }}>
        <PostCardSkeleton />
        <PostCardSkeleton />
        <PostCardSkeleton />
      </View>
    );
  }

  if (errorMessage && rows.length === 0) {
    return (
      <View className="px-4 pt-4">
        <ErrorState message={errorMessage} onRetry={onRetry} />
      </View>
    );
  }

  if (rows.length === 0) {
    return empty;
  }

  const footer = loadMoreError ? (
    <View className="px-4 pb-4">
      <ErrorState message={loadMoreError} onRetry={onRetryMore} />
    </View>
  ) : loadingMore ? (
    <View className="px-4 pb-4">
      <PostCardSkeleton />
    </View>
  ) : null;

  return (
    <FlashList
      data={rows}
      keyExtractor={(row) => row.key}
      getItemType={(row) => row.type}
      renderItem={({ item: row, index }) =>
        row.type === 'header' ? (
          <View className="px-5 pt-3 pb-2">
            <Text variant="overline" accessibilityRole="header">
              {row.title}
            </Text>
          </View>
        ) : (
          <View className="px-4">{renderItem(row.item, index)}</View>
        )
      }
      onEndReached={onEndReached}
      onEndReachedThreshold={0.5}
      ListFooterComponent={footer}
      contentContainerStyle={{ paddingBottom: 112 }}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={primary} colors={[primary]} />
      }
      showsVerticalScrollIndicator={false}
    />
  );
}
