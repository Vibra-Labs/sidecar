import * as React from 'react';
import { View } from 'react-native';

import { Card } from '../ui/Card';
import { Text } from '../ui/Text';
import { DeltaPill } from '../ui/DeltaPill';
import { Sparkline } from '../ui/MiniChart';
import { ErrorState } from '../ui/ErrorState';
import type { DashboardStats } from '../../types';

interface PerformanceRowProps {
  stats: DashboardStats;
  periodDays: number;
  onPressTile: () => void;
  onRetry: () => void;
}

function formatCompact(value: number): string {
  if (value >= 1_000_000) return `${Number((value / 1_000_000).toFixed(1))}M`;
  if (value >= 10_000) return `${Math.round(value / 1000)}K`;
  if (value >= 1_000) return `${Number((value / 1000).toFixed(1))}K`;
  return String(Math.round(value));
}

interface TileProps {
  label: string;
  value: string;
  caption: string;
  delta?: { value: number; suffix: string };
  spark?: number[];
  onPress: () => void;
}

function Tile({ label, value, caption, delta, spark, onPress }: TileProps) {
  return (
    <Card
      interactive
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value}, ${caption}. View posts`}
      className="flex-1 gap-1.5 p-3"
    >
      <Text variant="overline" numberOfLines={1}>
        {label}
      </Text>
      <Text variant="metricSm" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text variant="caption2" numberOfLines={1}>
        {caption}
      </Text>
      <View className="min-h-[22px]">
        {delta && <DeltaPill value={delta.value} suffix={delta.suffix} />}
      </View>
      <View className="h-6">
        {spark && spark.length >= 2 && <Sparkline data={spark} height={24} strokeWidth={1.5} style={{ flex: 1 }} />}
      </View>
    </Card>
  );
}

export function PerformanceRow({ stats, periodDays, onPressTile, onRetry }: PerformanceRowProps) {
  if (!stats.hasEngagementData) {
    return <ErrorState message="We couldn't load your performance stats." onRetry={onRetry} />;
  }

  const caption = `${periodDays} days`;
  const viewsSpark = stats.engagementTrend.map((p) => p.totalViews);
  const engagementSpark = stats.engagementTrend.map((p) => p.totalEngagement);

  return (
    <View className="flex-row gap-3">
      <Tile
        label="Views"
        value={formatCompact(stats.totalViews)}
        caption={caption}
        spark={viewsSpark}
        onPress={onPressTile}
      />
      <Tile
        label="Engagement"
        value={formatCompact(stats.totalEngagement)}
        caption={caption}
        spark={engagementSpark}
        onPress={onPressTile}
      />
      <Tile
        label="Eng. rate"
        value={`${stats.engagementRate.toFixed(1)}%`}
        caption={caption}
        delta={{ value: stats.erChange, suffix: ' pts' }}
        spark={stats.engagementSparkline}
        onPress={onPressTile}
      />
    </View>
  );
}
