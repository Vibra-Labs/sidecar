import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Text } from './ui/Text';
import { Button } from './ui/Button';
import { useThemeColors } from '../hooks/useThemeColors';

interface EmptyStateProps {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
}: EmptyStateProps) {
  const { primary } = useThemeColors();

  return (
    <View className="flex-1 justify-center items-center p-8">
      <Animated.View
        entering={FadeInDown.duration(300).springify().damping(15)}
        className="w-32 h-32 rounded-full bg-primary/5 items-center justify-center mb-6"
      >
        <View className="w-24 h-24 rounded-full bg-primary/10 items-center justify-center">
          <Ionicons name={icon} size={44} color={primary} />
        </View>
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(50).duration(300).springify().damping(15)}>
        <Text variant="title3" className="text-center mb-2">{title}</Text>
      </Animated.View>

      {description && (
        <Animated.View entering={FadeInDown.delay(100).duration(300).springify().damping(15)}>
          <Text variant="subheadline" className="text-center mb-6 max-w-[280px]">
            {description}
          </Text>
        </Animated.View>
      )}

      {actionLabel && onAction && (
        <Animated.View
          entering={FadeInDown.delay(150).duration(300).springify().damping(15)}
          className="mb-2"
        >
          <Button onPress={onAction}>{actionLabel}</Button>
        </Animated.View>
      )}

      {secondaryActionLabel && onSecondaryAction && (
        <Animated.View entering={FadeInDown.delay(200).duration(300).springify().damping(15)}>
          <Button variant="gray" size="sm" onPress={onSecondaryAction}>
            {secondaryActionLabel}
          </Button>
        </Animated.View>
      )}
    </View>
  );
}
