import * as React from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Card } from '../ui/Card';
import { Text } from '../ui/Text';
import { Button } from '../ui/Button';
import { useThemeColors } from '../../hooks/useThemeColors';
import type { Insight } from '../../lib/insights';

interface InsightCardProps {
  insight: Insight;
  onAction: (insight: Insight) => void;
}

export function InsightCard({ insight, onAction }: InsightCardProps) {
  const { primary } = useThemeColors();

  return (
    <Card elevation="flat" className="gap-3">
      <View className="flex-row items-start gap-3">
        <View className="h-9 w-9 items-center justify-center rounded-full bg-primary/10">
          <Ionicons name="sparkles" size={18} color={primary} />
        </View>
        <Text variant="callout" className="flex-1 text-foreground">
          {insight.text}
        </Text>
      </View>
      <Button variant="tinted" size="sm" onPress={() => onAction(insight)} className="self-start">
        {insight.ctaLabel}
      </Button>
    </Card>
  );
}
