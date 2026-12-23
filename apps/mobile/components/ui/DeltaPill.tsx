import * as React from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { cn } from '../../lib/utils';
import { Text } from './Text';
import { useThemeColors } from '../../hooks/useThemeColors';

interface DeltaPillProps {
  /** Change amount: a percent (default suffix) or an absolute number. */
  value: number;
  /** Appended to the number. Defaults to '%'. */
  suffix?: string;
  /** Flip good/bad colors (e.g. a drop in error rate is good). */
  invert?: boolean;
  className?: string;
}

/** Formats |value| with at most one decimal and no trailing zero. */
export function formatDelta(value: number): string {
  return String(Number(Math.abs(value).toFixed(1)));
}

/** Tinted pill showing an up/down change. Green when good, red when bad, gray when unchanged. */
export function DeltaPill({ value, suffix = '%', invert = false, className }: DeltaPillProps) {
  const colors = useThemeColors();
  const rounded = Number(value.toFixed(1));
  const isNeutral = rounded === 0;
  const isGood = invert ? rounded < 0 : rounded > 0;

  const tone = isNeutral ? 'neutral' : isGood ? 'good' : 'bad';
  const iconColor = {
    neutral: colors.mutedForeground,
    good: colors.successText,
    bad: colors.destructiveText,
  }[tone];
  const icon: keyof typeof Ionicons.glyphMap = isNeutral
    ? 'remove'
    : rounded > 0
    ? 'arrow-up'
    : 'arrow-down';
  const direction = isNeutral ? 'unchanged' : rounded > 0 ? 'up' : 'down';

  return (
    <View
      accessibilityLabel={`${direction} ${formatDelta(rounded)}${suffix}`}
      className={cn(
        'flex-row items-center self-start gap-0.5 rounded-full px-2 py-0.5',
        tone === 'neutral' && 'bg-muted',
        tone === 'good' && 'bg-success/15',
        tone === 'bad' && 'bg-destructive/15',
        className
      )}
    >
      <Ionicons name={icon} size={12} color={iconColor} />
      <Text
        className={cn(
          'text-xs font-semibold',
          tone === 'neutral' && 'text-muted-foreground',
          tone === 'good' && 'text-success-text',
          tone === 'bad' && 'text-destructive-text'
        )}
        style={{ fontVariant: ['tabular-nums'] }}
      >
        {formatDelta(rounded)}
        {suffix}
      </Text>
    </View>
  );
}
