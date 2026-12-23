import * as React from 'react';
import { View } from 'react-native';

import { Text } from '../ui/Text';
import { useThemeColors } from '../../hooks/useThemeColors';
import { describeCharInfo, getCharInfo } from './composeLogic';

interface CharCounterProps {
  length: number;
  limit: number;
}

/** "128 / 300" with a thin progress bar; warning near the limit, destructive over it. */
export function CharCounter({ length, limit }: CharCounterProps) {
  const colors = useThemeColors();
  const { status, ratio } = getCharInfo(length, limit);
  const barColor: string =
    status === 'over' ? colors.destructive : status === 'warning' ? colors.warning : colors.primary;
  const textClass: string =
    status === 'over' ? 'text-destructive-text' : status === 'warning' ? 'text-warning-text' : 'text-muted-foreground';

  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={describeCharInfo(length, limit)}
      accessibilityLiveRegion={status === 'ok' ? 'none' : 'polite'}
      className="items-end justify-center gap-1"
    >
      <Text variant="caption1" className={`font-medium ${textClass}`} style={{ fontVariant: ['tabular-nums'] }}>
        {length.toLocaleString()} / {limit.toLocaleString()}
      </Text>
      <View className="h-1 w-16 overflow-hidden rounded-full bg-muted">
        <View style={{ width: `${ratio * 100}%`, height: '100%', backgroundColor: barColor }} />
      </View>
    </View>
  );
}
