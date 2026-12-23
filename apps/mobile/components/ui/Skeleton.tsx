import * as React from 'react';
import { View, StyleSheet, Dimensions } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  interpolate,
  Easing,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';

import { cn } from '../../lib/utils';
import { useThemeColors } from '../../hooks/useThemeColors';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

interface SkeletonProps {
  className?: string;
}

/**
 * Basic skeleton with fade pulse animation (legacy)
 */
export function Skeleton({ className }: SkeletonProps) {
  const opacity = useSharedValue(0.5);

  React.useEffect(() => {
    opacity.value = withRepeat(
      withTiming(1, { duration: 800, easing: Easing.inOut(Easing.ease) }),
      -1,
      true
    );
  }, []);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return (
    <Animated.View
      style={animatedStyle}
      className={cn('bg-muted rounded-control', className)}
    />
  );
}

interface ShimmerSkeletonProps {
  className?: string;
  width?: number | `${number}%`;
  height?: number;
  borderRadius?: number;
}

/**
 * Enhanced skeleton with shimmer animation effect
 */
export function ShimmerSkeleton({
  className,
  width = '100%',
  height = 20,
  borderRadius = 6,
}: ShimmerSkeletonProps) {
  const translateX = useSharedValue(-SCREEN_WIDTH);
  const { isDark } = useThemeColors();

  React.useEffect(() => {
    translateX.value = withRepeat(
      withTiming(SCREEN_WIDTH, {
        duration: 1500,
        easing: Easing.inOut(Easing.ease),
      }),
      -1,
      false
    );
  }, []);

  const animatedGradientStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  return (
    <View
      style={{ width, height, borderRadius }}
      className={cn('bg-muted overflow-hidden', className)}
    >
      <Animated.View style={[styles.shimmerGradient, animatedGradientStyle]}>
        <LinearGradient
          colors={['transparent', isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.4)', 'transparent']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </View>
  );
}

/**
 * Post card skeleton with shimmer effect
 */
export function PostCardSkeleton() {
  return (
    <View className="rounded-card bg-card border border-border p-4 gap-3">
      {/* Header */}
      <View className="flex-row items-center justify-between">
        <ShimmerSkeleton width={80} height={24} borderRadius={12} />
        <ShimmerSkeleton width={80} height={24} borderRadius={12} />
      </View>

      {/* Content lines */}
      <View className="gap-2">
        <ShimmerSkeleton height={16} borderRadius={4} />
        <ShimmerSkeleton height={16} borderRadius={4} width="85%" />
        <ShimmerSkeleton height={16} borderRadius={4} width="60%" />
      </View>

      {/* Metrics */}
      <View className="flex-row gap-4 pt-3 border-t border-border">
        <ShimmerSkeleton width={50} height={14} borderRadius={4} />
        <ShimmerSkeleton width={50} height={14} borderRadius={4} />
        <ShimmerSkeleton width={50} height={14} borderRadius={4} />
        <ShimmerSkeleton width={50} height={14} borderRadius={4} />
      </View>

      {/* Date */}
      <ShimmerSkeleton width={100} height={12} borderRadius={4} />
    </View>
  );
}

/**
 * Stat card skeleton with shimmer effect
 */
export function StatCardSkeleton() {
  return (
    <View className="flex-1 rounded-card bg-muted p-4 gap-2">
      <View className="flex-row items-center justify-between">
        <ShimmerSkeleton width={60} height={12} borderRadius={4} />
        <ShimmerSkeleton width={16} height={16} borderRadius={4} />
      </View>
      <ShimmerSkeleton width={80} height={24} borderRadius={6} />
    </View>
  );
}

const styles = StyleSheet.create({
  shimmerGradient: {
    ...StyleSheet.absoluteFillObject,
    width: SCREEN_WIDTH,
  },
});
