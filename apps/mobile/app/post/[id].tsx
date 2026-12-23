import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';

import { useAccount } from '../../contexts/AccountContext';
import { apiService, getErrorMessage } from '../../services/api';
import { saveDraft } from '../../services/drafts';
import { logger } from '../../services/logger';
import { Post, PostMetrics, ScheduledPost } from '../../types';
import { useToast } from '../../hooks';
import { useThemeColors } from '../../hooks/useThemeColors';
import { Text } from '../../components/ui/Text';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { DeltaPill } from '../../components/ui/DeltaPill';
import { ErrorState } from '../../components/ui/ErrorState';
import { ShimmerSkeleton } from '../../components/ui/Skeleton';
import { PlatformIcon, PLATFORM_LABELS, toPlatformKey } from '../../components/ui/PlatformIcon';
import { EmptyState } from '../../components/EmptyState';
import { getCachedPost } from '../../components/posts/postCache';
import {
  computeAverageMetric,
  computeEngagementRate,
  percentVsAverage,
} from '../../components/posts/postUtils';
import { openUrl, PostKind } from '../../lib/navigation';
import { formatCount } from '../../lib/utils';

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function PostDetailScreen(): React.ReactElement {
  const params = useLocalSearchParams<{ id?: string; kind?: string }>();
  const id = first(params.id);
  const kind: PostKind = first(params.kind) === 'scheduled' ? 'scheduled' : 'published';
  const colors = useThemeColors();

  const header = (
    <View className="flex-row items-center px-2 py-1">
      <Pressable
        onPress={() => router.back()}
        accessibilityRole="button"
        accessibilityLabel="Back"
        hitSlop={8}
        className="h-11 w-11 items-center justify-center"
      >
        <Ionicons name="chevron-back" size={26} color={colors.primary} />
      </Pressable>
      <Text variant="headline">{kind === 'scheduled' ? 'Scheduled post' : 'Post'}</Text>
    </View>
  );

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      {header}
      {id ? (
        kind === 'scheduled' ? <ScheduledDetail id={id} /> : <PublishedDetail id={id} />
      ) : (
        <NotFound />
      )}
    </SafeAreaView>
  );
}

function NotFound(): React.ReactElement {
  return (
    <EmptyState
      icon="document-outline"
      title="Post not found"
      description="It may have been deleted or moved."
      actionLabel="Go back"
      onAction={() => router.back()}
    />
  );
}

function DetailSkeleton(): React.ReactElement {
  return (
    <View className="gap-4 px-4 pt-4">
      <ShimmerSkeleton height={28} width={180} borderRadius={8} />
      <ShimmerSkeleton height={120} borderRadius={20} />
      <ShimmerSkeleton height={160} borderRadius={20} />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Published
// ---------------------------------------------------------------------------

function PublishedDetail({ id }: { id: string }): React.ReactElement {
  const { selectedAccount } = useAccount();
  const toast = useToast();
  const colors = useThemeColors();
  const accountId = selectedAccount?.id;

  const [post, setPost] = useState<Post | null>(getCachedPost(id) ?? null);
  const [recent, setRecent] = useState<Post[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const load = useCallback(async (): Promise<void> => {
    if (!accountId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const posts = await apiService.getPosts(accountId, 50);
      setRecent(posts);
      const found = posts.find((p) => p.id === id);
      if (found) setPost(found);
      setError(null);
    } catch (err) {
      logger.error('PostDetail', 'Failed to load post:', err);
      // A cached post is still worth showing; only error out if we have nothing.
      setError(getErrorMessage(err, "Couldn't load this post."));
    } finally {
      setLoading(false);
    }
  }, [accountId, id]);

  useEffect(() => {
    load();
  }, [load]);

  if (!post) {
    if (loading) return <DetailSkeleton />;
    if (error) {
      return (
        <View className="px-4 pt-4">
          <ErrorState message={error} onRetry={load} />
        </View>
      );
    }
    return <NotFound />;
  }

  const others = recent.filter((p) => p.id !== post.id);
  const metrics = post.metrics;
  const platformKey = toPlatformKey(post.platform);
  const media = post.media?.length ? post.media : post.mediaUrl ? [{ url: post.mediaUrl }] : [];

  /** Percent difference vs this account's other recent posts; null when there is no baseline. */
  const vsAverage = (value: number, pick: (m: PostMetrics) => number): number | null =>
    percentVsAverage(value, computeAverageMetric(others, pick));

  const handlePostAgain = async (): Promise<void> => {
    setIsSaving(true);
    try {
      const draft = await saveDraft({
        text: post.text,
        mediaUris: media.map((m) => m.url),
        accountId: post.accountId ?? accountId ?? null,
        platform: platformKey,
      });
      router.push({ pathname: '/post/create', params: { draftId: draft.id } });
    } catch (err) {
      logger.error('PostDetail', 'Failed to create draft from post:', err);
      toast.error('Could not copy post', 'Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const engagementRate = metrics ? computeEngagementRate(metrics) : 0;
  const viewsDelta = metrics ? vsAverage(metrics.views, (m) => m.views) : null;
  const engagementDelta = vsAverage(engagementRate, computeEngagementRate);

  return (
    <ScrollView contentContainerClassName="gap-4 px-4 pb-10 pt-2" showsVerticalScrollIndicator={false}>
      <View className="flex-row items-center gap-3">
        <PlatformIcon platform={post.platform} size={36} />
        <View className="flex-1">
          <Text variant="labelMedium">{PLATFORM_LABELS[platformKey]}</Text>
          {post.publishedAt && (
            <Text variant="footnote">{format(new Date(post.publishedAt), "MMM d, yyyy 'at' h:mm a")}</Text>
          )}
        </View>
        <Badge variant="success">Published</Badge>
      </View>

      {metrics ? (
        <Card elevation="hero" className="gap-4">
          <View className="flex-row items-end justify-between">
            <View>
              <Text variant="overline">Views</Text>
              <Text variant="metric">{formatCount(metrics.views)}</Text>
            </View>
            {viewsDelta !== null && (
              <View className="items-end gap-1">
                <DeltaPill value={viewsDelta} />
                <Text variant="caption2">vs your average</Text>
              </View>
            )}
          </View>
          <View className="flex-row border-t border-border pt-3">
            <Metric label="Likes" value={metrics.likes} delta={vsAverage(metrics.likes, (m) => m.likes)} />
            <Metric label="Replies" value={metrics.replies} delta={vsAverage(metrics.replies, (m) => m.replies)} />
            <Metric label="Reposts" value={metrics.reposts} delta={vsAverage(metrics.reposts, (m) => m.reposts)} />
          </View>
          <View className="flex-row items-center justify-between border-t border-border pt-3">
            <View>
              <Text variant="overline">Engagement rate</Text>
              <Text variant="metricSm">{engagementRate.toFixed(1)}%</Text>
            </View>
            {engagementDelta !== null && <DeltaPill value={engagementDelta} />}
          </View>
        </Card>
      ) : (
        <Card elevation="flat">
          <Text variant="subheadline">
            Metrics for this post aren't available yet. They usually appear within a few hours of publishing.
          </Text>
        </Card>
      )}

      {error && <ErrorState message={error} onRetry={load} />}

      <Card elevation="raised" className="gap-3">
        <Text selectable>{post.text}</Text>
        {media.map((m) => (
          <Image
            key={m.url}
            source={{ uri: m.url }}
            style={{ width: '100%', aspectRatio: 1.5, borderRadius: 12, backgroundColor: colors.muted }}
            resizeMode="cover"
            accessibilityLabel="Post media"
          />
        ))}
      </Card>

      <View className="gap-2">
        <Button onPress={handlePostAgain} loading={isSaving} accessibilityLabel="Post again">
          Post again
        </Button>
        {post.url && (
          <Button
            variant="gray"
            onPress={() => openUrl(post.url as string)}
            accessibilityLabel={`Open on ${PLATFORM_LABELS[platformKey]}`}
          >
            {`Open on ${PLATFORM_LABELS[platformKey]}`}
          </Button>
        )}
      </View>
    </ScrollView>
  );
}

function Metric({ label, value, delta }: { label: string; value: number; delta: number | null }): React.ReactElement {
  return (
    <View className="flex-1 gap-1" accessible accessibilityLabel={`${label}: ${value}`}>
      <Text variant="overline">{label}</Text>
      <Text variant="metricSm">{formatCount(value)}</Text>
      {delta !== null && <DeltaPill value={delta} className="self-start" />}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Scheduled
// ---------------------------------------------------------------------------

function ScheduledDetail({ id }: { id: string }): React.ReactElement {
  const { selectedAccount } = useAccount();
  const toast = useToast();
  const accountId = selectedAccount?.id;

  const [post, setPost] = useState<ScheduledPost | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      setPost(await apiService.getScheduledPost(id, accountId));
      setError(null);
    } catch (err) {
      logger.error('PostDetail', 'Failed to load scheduled post:', err);
      setError(getErrorMessage(err, "Couldn't load this post."));
    } finally {
      setLoading(false);
    }
  }, [id, accountId]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !post) return <DetailSkeleton />;
  if (error) {
    return (
      <View className="px-4 pt-4">
        <ErrorState message={error} onRetry={load} />
      </View>
    );
  }
  if (!post) return <NotFound />;

  const platformKey = toPlatformKey(post.platform);
  const isFailed = post.status === 'failed';

  const openEditor = (): void => {
    router.push({ pathname: '/post/create', params: { editId: post.id } });
  };

  const confirmDelete = (): void => {
    Alert.alert('Delete scheduled post?', 'It will not be published. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await apiService.deleteScheduledPost(post.id);
            toast.success('Scheduled post deleted');
            router.back();
          } catch (err) {
            logger.error('PostDetail', 'Failed to delete scheduled post:', err);
            toast.error('Could not delete post', 'It is still scheduled. Please try again.');
          }
        },
      },
    ]);
  };

  return (
    <ScrollView contentContainerClassName="gap-4 px-4 pb-10 pt-2" showsVerticalScrollIndicator={false}>
      <View className="flex-row items-center gap-3">
        <PlatformIcon platform={post.platform} size={36} />
        <View className="flex-1">
          <Text variant="labelMedium">{PLATFORM_LABELS[platformKey]}</Text>
          <Text variant="footnote">{format(new Date(post.scheduledFor), "EEEE, MMM d 'at' h:mm a")}</Text>
        </View>
        <Badge variant={isFailed ? 'destructive' : post.status === 'publishing' ? 'info' : 'warning'}>
          {isFailed ? 'Failed' : post.status === 'publishing' ? 'Publishing' : 'Scheduled'}
        </Badge>
      </View>

      {isFailed && (
        <Card elevation="flat" className="gap-1">
          <Text variant="labelMedium">Couldn't publish</Text>
          <Text variant="subheadline">{post.failureReason || 'Something went wrong. Edit the post to try again.'}</Text>
        </Card>
      )}

      <Card elevation="raised" className="gap-3">
        <Text selectable>{post.content}</Text>
        {(post.media ?? []).map((m) => (
          <Image
            key={m.url}
            source={{ uri: m.url }}
            style={{ width: '100%', aspectRatio: 1.5, borderRadius: 12 }}
            resizeMode="cover"
            accessibilityLabel="Post media"
          />
        ))}
      </Card>

      <View className="gap-2">
        <Button onPress={openEditor} accessibilityLabel="Edit or reschedule post">
          {isFailed ? 'Edit & retry' : 'Edit or reschedule'}
        </Button>
        <Button variant="destructive" onPress={confirmDelete} accessibilityLabel="Delete scheduled post">
          Delete
        </Button>
      </View>
    </ScrollView>
  );
}
