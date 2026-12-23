import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, ScrollView, RefreshControl } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { useAuth } from '../../contexts/AuthContext';
import { useAccount } from '../../contexts/AccountContext';
import { apiService } from '../../services/api';
import type { ThreadsAccount } from '../../types';
import { useHaptics } from '../../hooks';
import { useThemeColors } from '../../hooks/useThemeColors';
import { PostCard } from '../../components/PostCard';
import { AccountSwitcher } from '../../components/AccountSwitcher';
import { EmptyState } from '../../components/EmptyState';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { SectionHeader } from '../../components/ui/SectionHeader';
import { ShimmerSkeleton } from '../../components/ui/Skeleton';
import { HomeHeader } from '../../components/home/HomeHeader';
import { AttentionStrip, AttentionItem } from '../../components/home/AttentionStrip';
import { NextUpCard } from '../../components/home/NextUpCard';
import { GrowthCard, Period } from '../../components/home/GrowthCard';
import { PerformanceRow } from '../../components/home/PerformanceRow';
import { InsightCard } from '../../components/home/InsightCard';
import { SectionBody } from '../../components/home/SectionBody';
import { useSection } from '../../components/home/useSection';
import { computeAverageViews } from '../../components/posts/postUtils';
import { openComposer, openPost, openPosts, openWebSettings } from '../../lib/navigation';
import {
  Insight,
  countFailed,
  isQueueEmptyThisWeek,
  pickBestSlot,
  pickInsight,
  pickNextScheduled,
  pickTopPost,
} from '../../lib/insights';

const STAGGER_MS = 50;
const MAX_STAGGER_MS = 300;
const POSTS_FETCH_LIMIT = 20;
const RECENT_COUNT = 3;
const MIN_POSTS_FOR_TOP_POST = 3;

function enter(index: number) {
  return FadeInDown.delay(Math.min(index * STAGGER_MS, MAX_STAGGER_MS))
    .duration(300)
    .springify()
    .damping(15);
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export default function HomeScreen() {
  const { selectedAccount, loading: accountLoading, error, refreshAccounts } = useAccount();

  if (!selectedAccount) {
    return (
      <SafeAreaView className="flex-1 bg-background" edges={['top']}>
        {accountLoading ? (
          <View className="gap-4 px-4 pt-6">
            <ShimmerSkeleton height={48} borderRadius={12} />
            <ShimmerSkeleton height={120} borderRadius={20} />
            <ShimmerSkeleton height={200} borderRadius={20} />
          </View>
        ) : error ? (
          <View className="px-4 pt-6">
            <ErrorState message="We couldn't load your accounts." onRetry={() => void refreshAccounts()} />
          </View>
        ) : (
          <EmptyState
            icon="person-add-outline"
            title="Connect an account"
            description="Connect a social account to track your growth and schedule posts."
            actionLabel="Connect account"
            onAction={() => router.push('/(tabs)/settings')}
          />
        )}
      </SafeAreaView>
    );
  }

  // Keyed by account so every section resets when the account changes
  return <HomeContent key={selectedAccount.id} account={selectedAccount} />;
}

function HomeContent({ account }: { account: ThreadsAccount }) {
  const haptics = useHaptics();
  const { user } = useAuth();
  const { accounts, selectAccount, refreshAccounts } = useAccount();
  const { primary } = useThemeColors();
  const tabBarHeight = useBottomTabBarHeight();

  const accountId = account.id;
  const [period, setPeriod] = useState<Period>(7);
  const [switcherVisible, setSwitcherVisible] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  const scheduled = useSection('scheduled posts', () => apiService.getScheduledPosts(accountId), accountId);
  const stats = useSection('dashboard stats', () => apiService.getDashboardStats(accountId, period), `${period}`);
  const posts = useSection('posts', () => apiService.getPosts(accountId, POSTS_FETCH_LIMIT), accountId);
  const predictions = useSection('predictions', () => apiService.getPredictionsSummary(accountId), accountId);
  const bestTimes = useSection('best times', () => apiService.getBestTimes(accountId, { topN: 3 }), accountId);

  // Refresh queue and posts when returning from the composer or post detail
  const hasFocusedOnce = useRef<boolean>(false);
  useFocusEffect(
    useCallback(() => {
      if (hasFocusedOnce.current) {
        void scheduled.reload();
        void posts.reload();
      }
      hasFocusedOnce.current = true;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
  );

  const handleRefresh = useCallback(async (): Promise<void> => {
    setRefreshing(true);
    haptics.lightImpact();
    try {
      await Promise.all([
        refreshAccounts(),
        scheduled.reload(),
        stats.reload(),
        posts.reload(),
        predictions.reload(),
        bestTimes.reload(),
      ]);
    } catch (err) {
      console.error('[Home] Refresh failed:', err);
    } finally {
      setRefreshing(false);
    }
  }, [haptics, refreshAccounts, scheduled, stats, posts, predictions, bestTimes]);

  const bestSlot = useMemo(
    () => pickBestSlot(bestTimes.data, predictions.data),
    [bestTimes.data, predictions.data]
  );
  const insight = useMemo(
    () => pickInsight({ stats: stats.data, predictions: predictions.data, bestTimes: bestTimes.data }),
    [stats.data, predictions.data, bestTimes.data]
  );

  const attentionItems = useMemo((): AttentionItem[] => {
    const items: AttentionItem[] = [];
    const failed = scheduled.data ? countFailed(scheduled.data) : 0;
    if (failed > 0) {
      items.push({
        id: 'failed',
        tone: 'destructive',
        icon: 'alert-circle',
        message: `${failed} ${failed === 1 ? 'post' : 'posts'} failed`,
        actionLabel: 'Review',
        onPress: () => openPosts('failed'),
      });
    }
    if (account.needsReauth) {
      items.push({
        id: 'reauth',
        tone: 'warning',
        icon: 'key-outline',
        message: `@${account.username} needs to be reconnected`,
        actionLabel: 'Reconnect on web',
        onPress: () => void openWebSettings(),
      });
    }
    if (scheduled.data && pickNextScheduled(scheduled.data) && isQueueEmptyThisWeek(scheduled.data)) {
      items.push({
        id: 'empty-week',
        tone: 'info',
        icon: 'calendar-outline',
        message: 'Nothing scheduled for the next 7 days',
        actionLabel: 'Schedule',
        onPress: () => openComposer(bestSlot ? new Date(bestSlot.nextOccurrence).toISOString() : undefined),
      });
    }
    return items;
  }, [scheduled.data, account.needsReauth, account.username, bestSlot]);

  const handleInsightAction = useCallback((item: Insight): void => {
    if (item.action.type === 'compose') {
      openComposer(item.action.scheduledFor);
    } else {
      openPosts(item.action.segment);
    }
  }, []);

  const handleSelectAccount = useCallback(
    (next: ThreadsAccount): void => {
      selectAccount(next);
    },
    [selectAccount]
  );

  const firstName = user?.displayName?.split(' ')[0] ?? '';
  const greeting = `${getGreeting()}${firstName ? `, ${firstName}` : ''}`;

  const allPosts = posts.data ?? [];
  const topPost = allPosts.length >= MIN_POSTS_FOR_TOP_POST ? pickTopPost(allPosts) : null;
  const recentPosts = allPosts.filter((p) => p.id !== topPost?.id).slice(0, RECENT_COUNT);
  const isNewUser = posts.data !== null && posts.data.length === 0;

  let order = 0;

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top']}>
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: tabBarHeight + 24 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={primary}
            colors={[primary]}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        <HomeHeader
          greeting={greeting}
          photoUrl={user?.photoURL}
          fallbackInitial={firstName.charAt(0).toUpperCase() || 'U'}
          account={account}
          canSwitch={accounts.length > 1}
          onPressAccount={() => {
            haptics.lightImpact();
            setSwitcherVisible(true);
          }}
          onPressAvatar={() => router.push('/(tabs)/settings')}
        />

        <View className="gap-6 px-4">
          {attentionItems.length > 0 && (
            <Animated.View entering={enter(order++)}>
              <AttentionStrip items={attentionItems} />
            </Animated.View>
          )}

          <Animated.View entering={enter(order++)}>
            <SectionBody
              state={scheduled}
              skeletonHeight={120}
              errorMessage="We couldn't load your schedule."
            >
              {(items) => (
                <NextUpCard
                  nextPost={pickNextScheduled(items)}
                  bestSlot={bestSlot}
                  onOpenPost={(p) => openPost(p.id, 'scheduled')}
                  onWrite={openComposer}
                />
              )}
            </SectionBody>
          </Animated.View>

          <Animated.View entering={enter(order++)}>
            <SectionBody
              state={stats}
              skeletonHeight={220}
              errorMessage="We couldn't load your growth stats."
            >
              {(data) => (
                <GrowthCard
                  stats={data}
                  period={period}
                  onChangePeriod={setPeriod}
                  onRetry={() => void stats.reload()}
                  refreshing={stats.refreshing && !refreshing}
                />
              )}
            </SectionBody>
          </Animated.View>

          <Animated.View entering={enter(order++)}>
            <SectionHeader title={`Performance · last ${period} days`} />
            <SectionBody
              state={stats}
              skeletonHeight={132}
              errorMessage="We couldn't load your performance stats."
            >
              {(data) => (
                <PerformanceRow
                  stats={data}
                  periodDays={data.periodDays || period}
                  onPressTile={() => openPosts('published')}
                  onRetry={() => void stats.reload()}
                />
              )}
            </SectionBody>
          </Animated.View>

          {insight && (
            <Animated.View entering={enter(order++)}>
              <InsightCard insight={insight} onAction={handleInsightAction} />
            </Animated.View>
          )}

          {topPost && (
            <Animated.View entering={enter(order++)}>
              <SectionHeader title={`Top of your last ${allPosts.length} posts`} />
              <PostCard
                post={topPost}
                showPerformance
                averageViews={computeAverageViews(allPosts)}
                onPress={() => openPost(topPost.id, 'published')}
              />
            </Animated.View>
          )}

          <Animated.View entering={enter(order++)}>
            <SectionHeader
              title="Recent posts"
              actionLabel={recentPosts.length > 0 ? 'See all' : undefined}
              onAction={() => router.push('/(tabs)/posts')}
            />
            <SectionBody
              state={posts}
              skeletonHeight={180}
              errorMessage="We couldn't load your posts."
            >
              {() =>
                isNewUser ? (
                  <Card className="items-center">
                    <EmptyState
                      icon="create-outline"
                      title="Write your first post"
                      description="Your growth and performance will show up here once you start posting."
                    />
                    <Button size="lg" onPress={() => openComposer()}>
                      Write a post
                    </Button>
                  </Card>
                ) : (
                  <View className="gap-3">
                    {recentPosts.map((post) => (
                      <PostCard
                        key={post.id}
                        post={post}
                        compact
                        onPress={() => openPost(post.id, 'published')}
                      />
                    ))}
                  </View>
                )
              }
            </SectionBody>
          </Animated.View>
        </View>
      </ScrollView>

      <AccountSwitcher
        visible={switcherVisible}
        onClose={() => setSwitcherVisible(false)}
        accounts={accounts}
        selectedAccountId={accountId}
        onSelectAccount={handleSelectAccount}
      />
    </SafeAreaView>
  );
}
