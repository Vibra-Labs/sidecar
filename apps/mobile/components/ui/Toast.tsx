import * as React from 'react';
import { View, Pressable, StyleSheet, Dimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  runOnJS,
  FadeIn,
  FadeOut,
  SlideInUp,
  SlideOutUp,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

import { Text } from './Text';
import { useThemeColors } from '../../hooks/useThemeColors';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastAction {
  label: string;
  onPress: () => void;
}

export interface ToastConfig {
  id: string;
  title: string;
  description?: string;
  variant?: ToastVariant;
  duration?: number;
  action?: ToastAction;
  dismissible?: boolean;
}

interface ToastProps extends ToastConfig {
  onDismiss: (id: string) => void;
  index: number;
}

const variantIcons: Record<ToastVariant, keyof typeof Ionicons.glyphMap> = {
  success: 'checkmark-circle',
  error: 'alert-circle',
  warning: 'warning',
  info: 'information-circle',
};

export function Toast({
  id,
  title,
  description,
  variant = 'info',
  duration = 4000,
  action,
  dismissible = true,
  onDismiss,
  index,
}: ToastProps) {
  const insets = useSafeAreaInsets();
  const translateX = useSharedValue(0);
  const colors = useThemeColors();
  const accentColor: string = {
    success: colors.success,
    error: colors.destructive,
    warning: colors.warning,
    info: colors.info,
  }[variant];
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    // Haptic feedback on mount
    if (variant === 'success') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else if (variant === 'error') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } else if (variant === 'warning') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }

    // Auto-dismiss timer
    if (duration > 0) {
      timerRef.current = setTimeout(() => {
        onDismiss(id);
      }, duration);
    }

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, [id, duration, variant, onDismiss]);

  const handleDismiss = React.useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onDismiss(id);
  }, [id, onDismiss]);

  const handleAction = React.useCallback(() => {
    if (action) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      action.onPress();
      onDismiss(id);
    }
  }, [action, id, onDismiss]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  return (
    <Animated.View
      entering={SlideInUp.springify().damping(15).delay(index * 50)}
      exiting={SlideOutUp.duration(200)}
      style={[
        styles.container,
        {
          top: insets.top + 8 + index * 76,
          backgroundColor: colors.elevated,
          borderColor: `${accentColor}66`,
        },
        animatedStyle,
      ]}
    >
      <View style={styles.content}>
        <Ionicons name={variantIcons[variant]} size={22} color={accentColor} />
        <View style={styles.textContainer}>
          <Text className="font-semibold text-foreground text-sm">{title}</Text>
          {description && (
            <Text className="text-muted-foreground text-xs mt-0.5">{description}</Text>
          )}
        </View>
        {action && (
          <Pressable
            onPress={handleAction}
            style={styles.actionButton}
            hitSlop={8}
          >
            <Text className="text-primary font-semibold text-sm">{action.label}</Text>
          </Pressable>
        )}
        {dismissible && (
          <Pressable onPress={handleDismiss} hitSlop={8}>
            <Ionicons name="close" size={18} color={colors.mutedForeground} />
          </Pressable>
        )}
      </View>
    </Animated.View>
  );
}

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 16,
    right: 16,
    maxWidth: SCREEN_WIDTH - 32,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 5,
    zIndex: 9999,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  textContainer: {
    flex: 1,
  },
  actionButton: {
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
});

export default Toast;
