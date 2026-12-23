/**
 * Calendar Tab
 * Month grid with per-platform dots, collapsible to a week strip, and an agenda for the
 * selected day. Data is fetched once and filtered client-side as the month changes.
 */

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { addMonths, format, isBefore, startOfDay, subMonths } from 'date-fns';
import { router, useFocusEffect } from 'expo-router';

import { useAccount } from '../../contexts/AccountContext';
import { apiService, getErrorMessage } from '../../services/api';
import { logger } from '../../services/logger';
import { BestTimeSlot } from '../../types';
import { useHaptics } from '../../hooks';
import { useThemeColors } from '../../hooks/useThemeColors';
import { Text } from '../../components/ui/Text';
import { Button } from '../../components/ui/Button';
import { ErrorState } from '../../components/ui/ErrorState';
import { ShimmerSkeleton } from '../../components/ui/Skeleton';
import { EmptyState } from '../../components/EmptyState';
import { CalendarGrid } from '../../components/Calendar/CalendarGrid';
import { PostPreview } from '../../components/Calendar/PostPreview';
import {
  CalendarEntry,
  buildDayMap,
  dayKey,
  getBestSlotForWeekday,
  getSuggestedPostTime,
  toEntries,
} from '../../components/Calendar/calendarUtils';
import { openComposer, openPost } from '../../lib/navigation';

const STALE_AFTER_MS = 60_000;

export default function CalendarScreen(): React.ReactElement {
  const haptics = useHaptics();
  const colors = useThemeColors();
  const tabBarHeight: number = useBottomTabBarHeight();
  const { selectedAccount, loading: accountLoading } = useAccount();
  const accountId = selectedAccount?.id;

  const [month, setMonth] = useState<Date>(new Date());
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [collapsed, setCollapsed] = useState<boolean>(false);
  const [entries, setEntries] = useState<CalendarEntry[]>([]);
  const [slots, setSlots] = useState<BestTimeSlot[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const lastFetch = useRef<{ accountId: string; at: number } | null>(null);

  const load = useCallback(
    async (force: boolean): Promise<void> => {
      if (!accountId) return;
      const last = lastFetch.current;
      if (!force && last && last.accountId === accountId && Date.now() - last.at < STALE_AFTER_MS) return;

      try {
        const [scheduled, published] = await Promise.all([
          apiService.getScheduledPosts(accountId),
          apiService.getPosts(accountId, 100),
        ]);
        setEntries(toEntries(scheduled, published));
        setError(null);
        lastFetch.current = { accountId, at: Date.now() };
      } catch (err) {
        logger.error('Calendar', 'Failed to load calendar posts:', err);
        setError(getErrorMessage(err, "Couldn't load your calendar."));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }

      // Best times are a nice-to-have hint; never block or error the calendar on them.
      try {
        const result = await apiService.getBestTimes(accountId, { topN: 14 });
        setSlots(result.slots);
      } catch (err) {
        logger.warn('Calendar', 'Best times unavailable:', err);
        setSlots([]);
      }
    },
    [accountId]
  );

  useFocusEffect(
    useCallback(() => {
      load(false);
    }, [load])
  );

  const dayMap = useMemo(() => buildDayMap(entries), [entries]);
  const dayEntries = dayMap[dayKey(selectedDate)]?.entries ?? [];
  const isPastDay = isBefore(startOfDay(selectedDate), startOfDay(new Date()));
  const bestSlot = useMemo(() => getBestSlotForWeekday(slots, selectedDate.getDay()), [slots, selectedDate]);

  const shiftMonth = (delta: 1 | -1): void => {
    haptics.lightImpact();
    const next = delta === 1 ? addMonths(month, 1) : subMonths(month, 1);
    setMonth(next);
    setSelectedDate(new Date(next.getFullYear(), next.getMonth(), 1));
  };

  const goToToday = (): void => {
    haptics.mediumImpact();
    const now = new Date();
    setMonth(now);
    setSelectedDate(now);
  };

  const handleSelect = (date: Date): void => {
    haptics.lightImpact();
    setSelectedDate(date);
    if (date.getMonth() !== month.getMonth()) setMonth(date);
  };

  const handleEntryPress = (entry: CalendarEntry): void => {
    openPost(entry.id, entry.kind);
  };

  const handleCompose = (): void => {
    haptics.mediumImpact();
    const when = getSuggestedPostTime(selectedDate, slots);
    openComposer(when.toISOString());
  };

  if (!accountLoading && !accountId) {
    return (
      <SafeAreaView className="flex-1 bg-background" edges={['top']}>
        <EmptyState
          icon="calendar-outline"
          title="No account connected"
          description="Connect a social account to plan your posts."
          actionLabel="Open settings"
          onAction={() => router.push('/(tabs)/settings')}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top']}>
      <View className="flex-row items-center justify-between px-4 py-2">
        <View className="flex-row items-center">
          <Button variant="plain" size="icon" onPress={() => shiftMonth(-1)} accessibilityLabel="Previous month">
            <Ionicons name="chevron-back" size={22} color={colors.primary} />
          </Button>
          <Pressable
            onPress={goToToday}
            accessibilityRole="button"
            accessibilityLabel={`${format(month, 'MMMM yyyy')}. Go to today`}
            className="min-h-[44px] justify-center px-1"
          >
            <Text variant="title3">{format(month, 'MMMM yyyy')}</Text>
          </Pressable>
          <Button variant="plain" size="icon" onPress={() => shiftMonth(1)} accessibilityLabel="Next month">
            <Ionicons name="chevron-forward" size={22} color={colors.primary} />
          </Button>
        </View>
        <Button
          variant="plain"
          size="icon"
          onPress={() => {
            haptics.lightImpact();
            setCollapsed((c) => !c);
          }}
          accessibilityLabel={collapsed ? 'Show full month' : 'Collapse to week'}
        >
          <Ionicons name={collapsed ? 'chevron-down' : 'chevron-up'} size={22} color={colors.primary} />
        </Button>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: tabBarHeight + 24 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load(true);
            }}
            tintColor={colors.primary}
          />
        }
      >
        {loading || accountLoading ? (
          <View className="gap-3 px-4 pt-2">
            <ShimmerSkeleton height={collapsed ? 70 : 300} borderRadius={20} />
            <ShimmerSkeleton height={72} borderRadius={20} />
          </View>
        ) : error && entries.length === 0 ? (
          <View className="px-4 pt-2">
            <ErrorState
              message={error}
              onRetry={() => {
                setLoading(true);
                load(true);
              }}
            />
          </View>
        ) : (
          <>
            <CalendarGrid
              month={month}
              selectedDate={selectedDate}
              dayMap={dayMap}
              collapsed={collapsed}
              onSelectDate={handleSelect}
            />

            {error && (
              <View className="px-4 pt-2">
                <ErrorState message={`${error} Showing the last loaded posts.`} onRetry={() => load(true)} />
              </View>
            )}

            <View className="gap-3 px-4 pt-4">
              <View className="flex-row items-center justify-between">
                <Text variant="headline" accessibilityRole="header">
                  {format(selectedDate, 'EEEE, MMM d')}
                </Text>
                {!isPastDay && dayEntries.length > 0 && (
                  <Button variant="tinted" size="sm" onPress={handleCompose} accessibilityLabel="Add a post on this day">
                    Add post
                  </Button>
                )}
              </View>

              {!isPastDay && bestSlot && (
                <View className="flex-row items-center gap-2" accessible accessibilityLabel={`Best time to post ${format(bestSlot.nextOccurrence, 'h a')}`}>
                  <Ionicons name="sparkles" size={14} color={colors.primary} />
                  <Text variant="footnote">{`Your audience is most active around ${format(new Date(bestSlot.nextOccurrence), 'h a')}`}</Text>
                </View>
              )}

              {dayEntries.length === 0 ? (
                <View className="items-center gap-3 rounded-card bg-card p-6">
                  <Text variant="callout">{isPastDay ? 'Nothing was posted' : 'Nothing planned'}</Text>
                  {!isPastDay && (
                    <Button onPress={handleCompose} accessibilityLabel="Write a post for this day">
                      Write a post
                    </Button>
                  )}
                </View>
              ) : (
                dayEntries.map((entry) => <PostPreview key={`${entry.kind}-${entry.id}`} entry={entry} onPress={handleEntryPress} />)
              )}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
