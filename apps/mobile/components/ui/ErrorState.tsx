import * as React from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { cn } from '../../lib/utils';
import { Card } from './Card';
import { Text } from './Text';
import { Button } from './Button';
import { useThemeColors } from '../../hooks/useThemeColors';

interface ErrorStateProps {
  message: string;
  onRetry?: () => void;
  className?: string;
}

/** Inline card for a section that failed to load, with an optional retry button. */
export function ErrorState({ message, onRetry, className }: ErrorStateProps) {
  const { destructive } = useThemeColors();

  return (
    <Card elevation="flat" className={cn('items-center gap-3', className)} accessibilityRole="alert">
      <View className="h-10 w-10 items-center justify-center rounded-full bg-destructive/15">
        <Ionicons name="alert-circle-outline" size={22} color={destructive} />
      </View>
      <Text variant="subheadline" className="text-center">
        {message}
      </Text>
      {onRetry && (
        <Button variant="tinted" size="sm" onPress={onRetry}>
          Try again
        </Button>
      )}
    </Card>
  );
}
