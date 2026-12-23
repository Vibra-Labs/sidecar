import * as React from 'react';
import { View, Pressable } from 'react-native';

import { cn } from '../../lib/utils';
import { Text } from './Text';

interface SectionHeaderProps {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

/** Overline section title with an optional plain action link on the right. */
export function SectionHeader({ title, actionLabel, onAction, className }: SectionHeaderProps) {
  return (
    <View className={cn('flex-row items-center justify-between mb-2 px-1', className)}>
      <Text variant="overline" accessibilityRole="header">
        {title}
      </Text>
      {actionLabel && onAction && (
        <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button">
          <Text variant="labelSmall" className="text-primary">
            {actionLabel}
          </Text>
        </Pressable>
      )}
    </View>
  );
}
