import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAccount } from '../../contexts/AccountContext';
import { apiService, getErrorMessage, ScheduledPost } from '../../services/api';
import { logger } from '../../services/logger';
import { EmptyState } from '../../components/EmptyState';
import { Tabs, TabsList, TabsTrigger } from '../../components/ui/Tabs';
import { PostCardSkeleton } from '../../components/ui/Skeleton';
import { PublishedList } from '../../components/posts/PublishedList';
import { ScheduledList } from '../../components/posts/ScheduledList';
import { DraftsList } from '../../components/posts/DraftsList';

type Segment = 'drafts' | 'scheduled' | 'published' | 'failed';

const SEGMENTS: Segment[] = ['drafts', 'scheduled', 'published', 'failed'];
const DEFAULT_SEGMENT: Segment = 'scheduled';

function parseSegment(value: string | string[] | undefined): Segment | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return SEGMENTS.includes(raw as Segment) ? (raw as Segment) : null;
}

export default function PostsScreen(): React.ReactElement {
  const { segment: segmentParam } = useLocalSearchParams<{ segment?: string }>();
  const { selectedAccount, loading: accountLoading } = useAccount();
  const accountId = selectedAccount?.id;

  const [segment, setSegment] = useState<Segment>(parseSegment(segmentParam) ?? DEFAULT_SEGMENT);
  const [scheduled, setScheduled] = useState<ScheduledPost[]>([]);
  const [scheduledLoading, setScheduledLoading] = useState<boolean>(true);
  const [scheduledRefreshing, setScheduledRefreshing] = useState<boolean>(false);
  const [scheduledError, setScheduledError] = useState<string | null>(null);
  const scheduledRequestId = useRef<number>(0);

  // Deep links like /(tabs)/posts?segment=failed should switch the segment.
  useEffect(() => {
    const requested = parseSegment(segmentParam);
    if (requested) setSegment(requested);
  }, [segmentParam]);

  const loadScheduled = useCallback(async (): Promise<void> => {
    if (!accountId) return;
    // Ignore responses that land after a newer request (e.g. the account was switched)
    const id = ++scheduledRequestId.current;
    try {
      const posts = await apiService.getScheduledPosts(accountId);
      if (id !== scheduledRequestId.current) return;
      setScheduled(posts);
      setScheduledError(null);
    } catch (err) {
      logger.error('Posts', 'Failed to load scheduled posts:', err);
      if (id === scheduledRequestId.current) {
        setScheduledError(getErrorMessage(err, "Couldn't load scheduled posts."));
      }
    } finally {
      if (id === scheduledRequestId.current) {
        setScheduledLoading(false);
        setScheduledRefreshing(false);
      }
    }
  }, [accountId]);

  // Refetch on focus so posts scheduled or edited in the composer show up immediately.
  useFocusEffect(
    useCallback(() => {
      loadScheduled();
    }, [loadScheduled])
  );

  useEffect(() => {
    setScheduled([]);
    setScheduledLoading(true);
  }, [accountId]);

  const failedCount = scheduled.filter((p) => p.status === 'failed').length;
  const pendingCount = scheduled.filter((p) => p.status === 'pending' || p.status === 'publishing').length;
  const activeSegment: Segment = segment === 'failed' && failedCount === 0 ? 'scheduled' : segment;

  if (accountLoading) {
    return (
      <SafeAreaView className="flex-1 bg-background px-4 pt-4" edges={['bottom']}>
        <PostCardSkeleton />
      </SafeAreaView>
    );
  }

  if (!accountId) {
    return (
      <SafeAreaView className="flex-1 bg-background" edges={['bottom']}>
        <EmptyState
          icon="person-add-outline"
          title="No account connected"
          description="Connect a social account to view and manage your posts."
          actionLabel="Open settings"
          onAction={() => router.push('/(tabs)/settings')}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['bottom']}>
      <View className="px-4 pt-2 pb-3">
        <Tabs value={activeSegment} onValueChange={(v) => setSegment(v as Segment)}>
          <TabsList>
            <TabsTrigger value="drafts">Drafts</TabsTrigger>
            <TabsTrigger value="scheduled">
              {pendingCount > 0 ? `Scheduled ${pendingCount}` : 'Scheduled'}
            </TabsTrigger>
            <TabsTrigger value="published">Published</TabsTrigger>
            {failedCount > 0 && <TabsTrigger value="failed">{`Failed ${failedCount}`}</TabsTrigger>}
          </TabsList>
        </Tabs>
      </View>

      <View className="flex-1">
        {activeSegment === 'drafts' && <DraftsList />}
        {activeSegment === 'published' && <PublishedList accountId={accountId} />}
        {(activeSegment === 'scheduled' || activeSegment === 'failed') && (
          <ScheduledList
            mode={activeSegment === 'failed' ? 'failed' : 'pending'}
            posts={scheduled}
            loading={scheduledLoading}
            refreshing={scheduledRefreshing}
            error={scheduledError}
            onRefresh={() => {
              setScheduledRefreshing(true);
              loadScheduled();
            }}
            onRetryLoad={() => {
              setScheduledLoading(true);
              loadScheduled();
            }}
            onDeleted={(id) => setScheduled((prev) => prev.filter((p) => p.id !== id))}
          />
        )}
      </View>

    </SafeAreaView>
  );
}
