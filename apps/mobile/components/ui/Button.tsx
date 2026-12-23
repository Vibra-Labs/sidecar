import * as React from 'react';
import {
  Pressable,
  PressableProps,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { cn } from '../../lib/utils';
import { Text } from './Text';
import { springConfigs, buttonPressAnimation } from '../../theme/animations';
import { useThemeColors } from '../../hooks/useThemeColors';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface ButtonProps extends Omit<PressableProps, 'children'> {
  variant?: 'filled' | 'tinted' | 'gray' | 'plain' | 'destructive';
  size?: 'default' | 'sm' | 'lg' | 'icon';
  loading?: boolean;
  hapticFeedback?: boolean;
  children: React.ReactNode;
}

export function Button({
  className,
  variant = 'filled',
  size = 'default',
  loading = false,
  disabled,
  hapticFeedback = true,
  children,
  onPressIn,
  onPressOut,
  onPress,
  ...props
}: ButtonProps) {
  const scale = useSharedValue(1);
  const { isDark, primary } = useThemeColors();
  const isDisabled = disabled || loading;

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn = React.useCallback(
    (event: any) => {
      scale.value = withSpring(
        buttonPressAnimation.scale.pressed,
        springConfigs.buttonPress
      );
      onPressIn?.(event);
    },
    [onPressIn, scale]
  );

  const handlePressOut = React.useCallback(
    (event: any) => {
      scale.value = withSpring(
        buttonPressAnimation.scale.released,
        springConfigs.buttonPress
      );
      onPressOut?.(event);
    },
    [onPressOut, scale]
  );

  const handlePress = React.useCallback(
    (event: any) => {
      if (hapticFeedback && !isDisabled) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
      onPress?.(event);
    },
    [onPress, hapticFeedback, isDisabled]
  );

  return (
    <AnimatedPressable
      accessible={true}
      accessibilityRole="button"
      accessibilityLabel={typeof children === 'string' ? children : undefined}
      accessibilityState={{ disabled: isDisabled }}
      className={cn(
        'flex-row items-center justify-center rounded-control overflow-hidden',
        // Variants - iOS-native styles
        variant === 'filled' && 'bg-primary',
        variant === 'tinted' && 'bg-primary/10',
        variant === 'gray' && 'bg-muted',
        variant === 'plain' && 'bg-transparent',
        variant === 'destructive' && 'bg-destructive',
        // Sizes
        size === 'default' && 'h-12 px-6',
        size === 'sm' && 'h-9 px-4',
        size === 'lg' && 'h-14 px-8',
        size === 'icon' && 'h-10 w-10',
        // States
        isDisabled && 'opacity-40',
        className
      )}
      disabled={isDisabled}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onPress={handlePress}
      style={[animatedStyle, variant === 'filled' && !isDark && styles.shadow]}
      {...props}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={
            variant === 'filled' || variant === 'destructive'
              ? '#FFFFFF'
              : primary
          }
        />
      ) : typeof children === 'string' ? (
        <Text
          variant="labelLarge"
          className={cn(
            'font-semibold',
            variant === 'filled' && 'text-white',
            variant === 'tinted' && 'text-primary',
            variant === 'gray' && 'text-foreground',
            variant === 'plain' && 'text-primary',
            variant === 'destructive' && 'text-white'
          )}
        >
          {children}
        </Text>
      ) : (
        children
      )}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  shadow: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
});
