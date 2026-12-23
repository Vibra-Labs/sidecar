import * as React from 'react';
import { View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  withDelay,
  FadeIn,
  FadeOut,
} from 'react-native-reanimated';

import { Text } from './Text';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useReduceMotion } from '../../hooks/useReduceMotion';

interface SuccessBurstProps {
  visible: boolean;
  /** Called after the overlay auto-dismisses; set `visible` back to false here. */
  onDone?: () => void;
  message?: string;
  /** How long the overlay stays up, in ms. Defaults to 1400. */
  duration?: number;
}

/** Full-screen "published" moment: checkmark scales in with a success haptic, then auto-dismisses. */
export function SuccessBurst({ visible, onDone, message, duration = 1400 }: SuccessBurstProps) {
  const { success } = useThemeColors();
  const reduceMotion = useReduceMotion();
  const scale = useSharedValue(reduceMotion ? 1 : 0.3);
  const ring = useSharedValue(0);

  React.useEffect(() => {
    if (!visible) return;

    const playHaptic = async (): Promise<void> => {
      try {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch (error) {
        console.error('Success haptic failed:', error);
      }
    };
    playHaptic();

    if (!reduceMotion) {
      scale.value = 0.3;
      ring.value = 0;
      scale.value = withSpring(1, { damping: 10, stiffness: 180 });
      ring.value = withDelay(100, withTiming(1, { duration: 600 }));
    }

    const timer = setTimeout(() => onDone?.(), duration);
    return () => clearTimeout(timer);
  }, [visible, duration, onDone, reduceMotion, scale, ring]);

  const checkStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: 0.5 * (1 - ring.value),
    transform: [{ scale: 1 + ring.value * 0.9 }],
  }));

  if (!visible) return null;

  return (
    <Animated.View
      entering={FadeIn.duration(150)}
      exiting={FadeOut.duration(200)}
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={styles.overlay}
    >
      <View className="items-center gap-4 rounded-card bg-card/95 px-10 py-8">
        <View className="h-24 w-24 items-center justify-center">
          <Animated.View
            style={[styles.ring, { backgroundColor: success }, ringStyle]}
          />
          <Animated.View
            style={[styles.disc, { backgroundColor: success }, checkStyle]}
          >
            <Ionicons name="checkmark" size={44} color="#FFFFFF" />
          </Animated.View>
        </View>
        {message && <Text variant="headline">{message}</Text>}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.25)',
    zIndex: 200,
  },
  ring: {
    position: 'absolute',
    width: 80,
    height: 80,
    borderRadius: 40,
  },
  disc: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
