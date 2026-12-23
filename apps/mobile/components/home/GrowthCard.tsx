import * as React from 'react';
import { View } from 'react-native';

import { Card } from '../ui/Card';
import { Text } from '../ui/Text';
import { Button } from '../ui/Button';
import { DeltaPill } from '../ui/DeltaPill';
import { CountUpText } from '../ui/CountUpText';
import { Sparkline } from '../ui/MiniChart';
import { Tabs, TabsList, TabsTrigger } from '../ui/Tabs';
import type { DashboardStats } from '../../types';

export type Period = 7 | 30;

function periodLabel(days: number): string {
  return days === 7 ? 'this week' : `in the last ${days} days`;
}

interface GrowthCardProps {
  stats: DashboardStats;
  period: Period;
  onChangePeriod: (period: Period) => void;
  onRetry: () => void;
  /** Dim content while a new period loads. */
  refreshing?: boolean;
}

function signed(value: number): string {
  const rounded = Math.round(value);
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded).toLocaleString()}`;
}

export function GrowthCard({ stats, period, onChangePeriod, onRetry, refreshing = false }: GrowthCardProps) {
  const points = stats.followerHistory.map((p) => p.count);

  return (
    <Card elevation="hero" className="gap-4">
      <View className="flex-row items-center justify-between">
        <Text variant="overline">Followers</Text>
        <Tabs
          value={String(period)}
          onValueChange={(v) => onChangePeriod(v === '7' ? 7 : 30)}
          className="w-[116px]"
        >
          <TabsList>
            <TabsTrigger value="7" className="px-2 py-1">
              7d
            </TabsTrigger>
            <TabsTrigger value="30" className="px-2 py-1">
              30d
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </View>

      <View style={{ opacity: refreshing ? 0.5 : 1 }} className="gap-3">
        {!stats.hasFollowerData ? (
          <View className="items-start gap-3">
            <Text variant="subheadline">We couldn't load your follower data right now.</Text>
            <Button variant="tinted" size="sm" onPress={onRetry}>
              Try again
            </Button>
          </View>
        ) : stats.followerNeedsSync ? (
          <View className="gap-1">
            <Text variant="headline">Syncing your followers</Text>
            <Text variant="subheadline">
              We're collecting your first follower count. Growth trends will show up here within a day.
            </Text>
          </View>
        ) : (
          <>
            <CountUpText value={stats.totalFollowers} variant="metric" />
            <View className="flex-row flex-wrap items-center gap-2">
              <DeltaPill value={stats.followerPercentChange} />
              <Text variant="subheadline">
                {signed(stats.followerChange)} {periodLabel(period)}
              </Text>
            </View>
            {points.length >= 2 && (
              <Sparkline data={points} height={56} filled showEndDot style={{ flex: 1 }} />
            )}
          </>
        )}
      </View>
    </Card>
  );
}
