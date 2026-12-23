import React, { useCallback, useEffect, forwardRef, useImperativeHandle } from 'react';
import { View, Pressable, StyleSheet, Dimensions, Keyboard } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  runOnJS,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { useThemeColors } from '../../hooks/useThemeColors';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

// Snap point percentages
type SnapPoint = 0.25 | 0.5 | 0.9;
const DEFAULT_SNAP_POINTS: SnapPoint[] = [0.25, 0.5, 0.9];

export interface BottomSheetRef {
  open: (snapPoint?: SnapPoint) => void;
  close: () => void;
  snapTo: (point: SnapPoint) => void;
}

interface BottomSheetProps {
  children: React.ReactNode;
  snapPoints?: SnapPoint[];
  defaultSnapPoint?: SnapPoint;
  onClose?: () => void;
  backdropDismiss?: boolean;
  showHandle?: boolean;
  keyboardAware?: boolean;
}

export const BottomSheet = forwardRef<BottomSheetRef, BottomSheetProps>(
  (
    {
      children,
      snapPoints = DEFAULT_SNAP_POINTS,
      defaultSnapPoint = 0.5,
      onClose,
      backdropDismiss = true,
      showHandle = true,
      keyboardAware = true,
    },
    ref
  ) => {
    const insets = useSafeAreaInsets();
    const colors = useThemeColors();
    const translateY = useSharedValue(SCREEN_HEIGHT);
    const isOpen = useSharedValue(false);
    const currentSnapPoint = useSharedValue(defaultSnapPoint);
    const backdropOpacity = useSharedValue(0);

    const getSnapPointY = (point: SnapPoint): number => {
      return SCREEN_HEIGHT * (1 - point);
    };

    const snapTo = useCallback((point: SnapPoint) => {
      'worklet';
      currentSnapPoint.value = point;
      translateY.value = withSpring(getSnapPointY(point), {
        damping: 20,
        stiffness: 300,
      });
    }, []);

    const open = useCallback((snapPoint: SnapPoint = defaultSnapPoint) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      isOpen.value = true;
      backdropOpacity.value = withTiming(1, { duration: 200 });
      translateY.value = withSpring(getSnapPointY(snapPoint), {
        damping: 20,
        stiffness: 300,
      });
      currentSnapPoint.value = snapPoint;
    }, [defaultSnapPoint]);

    const close = useCallback(() => {
      if (keyboardAware) {
        Keyboard.dismiss();
      }
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      isOpen.value = false;
      backdropOpacity.value = withTiming(0, { duration: 200 });
      translateY.value = withSpring(SCREEN_HEIGHT, {
        damping: 20,
        stiffness: 300,
      });
      onClose?.();
    }, [onClose, keyboardAware]);

    useImperativeHandle(ref, () => ({
      open,
      close,
      snapTo: (point: SnapPoint) => {
        snapTo(point);
      },
    }), [open, close, snapTo]);

    // Keyboard handling
    useEffect(() => {
      if (!keyboardAware) return;

      const keyboardWillShow = Keyboard.addListener('keyboardWillShow', (e) => {
        if (isOpen.value) {
          // Snap to highest point when keyboard shows
          snapTo(0.9);
        }
      });

      const keyboardWillHide = Keyboard.addListener('keyboardWillHide', () => {
        if (isOpen.value && currentSnapPoint.value === 0.9) {
          snapTo(0.5);
        }
      });

      return () => {
        keyboardWillShow.remove();
        keyboardWillHide.remove();
      };
    }, [keyboardAware, snapTo]);

    const findClosestSnapPoint = (y: number): SnapPoint => {
      const sortedPoints = [...snapPoints].sort((a, b) => b - a);
      let closest = sortedPoints[0];
      let minDistance = Math.abs(y - getSnapPointY(closest));

      for (const point of sortedPoints) {
        const distance = Math.abs(y - getSnapPointY(point));
        if (distance < minDistance) {
          minDistance = distance;
          closest = point;
        }
      }

      return closest;
    };

    const panGesture = Gesture.Pan()
      .onUpdate((event) => {
        const newY = getSnapPointY(currentSnapPoint.value) + event.translationY;
        const clampedY = Math.max(
          getSnapPointY(0.9),
          Math.min(SCREEN_HEIGHT, newY)
        );
        translateY.value = clampedY;

        // Update backdrop based on position
        const progress = interpolate(
          clampedY,
          [getSnapPointY(0.9), SCREEN_HEIGHT],
          [1, 0],
          Extrapolation.CLAMP
        );
        backdropOpacity.value = progress;
      })
      .onEnd((event) => {
        const velocityThreshold = 500;

        // Check if user is flicking down quickly
        if (event.velocityY > velocityThreshold) {
          runOnJS(close)();
          return;
        }

        // Check if user is flicking up quickly
        if (event.velocityY < -velocityThreshold) {
          const higherPoints = snapPoints.filter(p => p > currentSnapPoint.value);
          if (higherPoints.length > 0) {
            const highest = Math.max(...higherPoints) as SnapPoint;
            snapTo(highest);
            runOnJS(Haptics.impactAsync)(Haptics.ImpactFeedbackStyle.Light);
            return;
          }
        }

        // Otherwise, snap to closest point
        const targetY = translateY.value;
        const closest = findClosestSnapPoint(targetY);

        if (closest === snapPoints[0] && targetY > getSnapPointY(closest) + 50) {
          runOnJS(close)();
        } else {
          snapTo(closest);
          runOnJS(Haptics.impactAsync)(Haptics.ImpactFeedbackStyle.Light);
        }
      });

    const sheetStyle = useAnimatedStyle(() => ({
      transform: [{ translateY: translateY.value }],
    }));

    const backdropStyle = useAnimatedStyle(() => ({
      opacity: backdropOpacity.value,
      pointerEvents: isOpen.value ? 'auto' : 'none',
    }));

    const handleBackdropPress = () => {
      if (backdropDismiss) {
        close();
      }
    };

    return (
      <>
        {/* Backdrop */}
        <Animated.View style={[styles.backdrop, backdropStyle]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={handleBackdropPress} />
        </Animated.View>

        {/* Sheet */}
        <GestureDetector gesture={panGesture}>
          <Animated.View
            style={[
              styles.sheet,
              sheetStyle,
              {
                paddingBottom: insets.bottom,
                backgroundColor: colors.card,
                borderTopWidth: colors.isDark ? 1 : 0,
                borderTopColor: colors.border,
              },
            ]}
          >
            {showHandle && (
              <View style={styles.handleContainer}>
                <View style={[styles.handle, { backgroundColor: colors.grabber }]} />
              </View>
            )}
            {children}
          </Animated.View>
        </GestureDetector>
      </>
    );
  }
);

BottomSheet.displayName = 'BottomSheet';

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    zIndex: 100,
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: SCREEN_HEIGHT,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    zIndex: 101,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 20,
  },
  handleContainer: {
    alignItems: 'center',
    paddingTop: 12,
    paddingBottom: 8,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
});

export default BottomSheet;
