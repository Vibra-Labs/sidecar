import { View, Text, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  useAnimatedStyle,
  withTiming,
  useSharedValue,
  withSequence,
} from 'react-native-reanimated';
import { useEffect } from 'react';

import { useNetwork } from '../contexts/NetworkContext';

interface OfflineBannerProps {
  showWhenOnline?: boolean; // Show brief "Back online" message
}

export function OfflineBanner({ showWhenOnline = true }: OfflineBannerProps) {
  const { isOffline } = useNetwork();
  const insets = useSafeAreaInsets();
  const translateY = useSharedValue(-160);
  const wasOffline = useSharedValue(false);

  useEffect(() => {
    if (isOffline) {
      // Slide in when offline
      translateY.value = withTiming(0, { duration: 300 });
      wasOffline.value = true;
    } else if (wasOffline.value && showWhenOnline) {
      // Show "back online" briefly, then slide out
      translateY.value = withSequence(
        withTiming(0, { duration: 300 }),
        withTiming(0, { duration: 2000 }), // Stay visible for 2s
        withTiming(-160, { duration: 300 })
      );
      // Reset after animation
      setTimeout(() => {
        wasOffline.value = false;
      }, 2600);
    } else {
      // Slide out immediately
      translateY.value = withTiming(-160, { duration: 300 });
    }
  }, [isOffline, showWhenOnline]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  // Saturated banner colors with white text read well in both light and dark mode
  const backgroundColor = isOffline ? '#B45309' : '#15803D';
  const message = isOffline ? "You're offline" : 'Back online';
  const icon = isOffline ? 'cloud-offline-outline' : 'cloud-done-outline';

  return (
    <Animated.View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[styles.container, { backgroundColor, paddingTop: insets.top + 4 }, animatedStyle]}>
      <View style={styles.content}>
        <Ionicons name={icon} size={18} color="#FFFFFF" />
        <Text style={styles.text}>{message}</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1000,
    paddingBottom: 8,
    paddingHorizontal: 16,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  text: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
});

export default OfflineBanner;
