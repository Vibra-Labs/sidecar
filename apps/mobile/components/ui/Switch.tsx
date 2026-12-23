import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  interpolateColor,
  interpolate,
} from 'react-native-reanimated';

import { useThemeColors } from '../../hooks/useThemeColors';

interface SwitchProps {
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  activeColor?: string;
  inactiveColor?: string;
}

const SWITCH_WIDTH = 52;
const SWITCH_HEIGHT = 32;
const THUMB_SIZE = 28;
const THUMB_MARGIN = 2;
const THUMB_TRAVEL = SWITCH_WIDTH - THUMB_SIZE - THUMB_MARGIN * 2;

export function Switch({
  value,
  onValueChange,
  disabled = false,
  activeColor,
  inactiveColor,
}: SwitchProps) {
  const themeColors = useThemeColors();
  const activeTrack = activeColor ?? themeColors.primary;
  const inactiveTrack = inactiveColor ?? (themeColors.isDark ? '#39393D' : '#E4E4E7');
  const progress = useSharedValue(value ? 1 : 0);
  const scale = useSharedValue(1);

  useEffect(() => {
    progress.value = withSpring(value ? 1 : 0, {
      damping: 15,
      stiffness: 300,
    });
  }, [value]);

  const handlePress = () => {
    if (disabled) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onValueChange(!value);
  };

  const handlePressIn = () => {
    if (!disabled) {
      scale.value = withSpring(0.95, { damping: 15 });
    }
  };

  const handlePressOut = () => {
    scale.value = withSpring(1, { damping: 15 });
  };

  const trackStyle = useAnimatedStyle(() => {
    const backgroundColor = interpolateColor(
      progress.value,
      [0, 1],
      [inactiveTrack, activeTrack]
    );
    return {
      backgroundColor,
      transform: [{ scale: scale.value }],
    };
  });

  const thumbStyle = useAnimatedStyle(() => {
    const translateX = interpolate(
      progress.value,
      [0, 1],
      [THUMB_MARGIN, THUMB_MARGIN + THUMB_TRAVEL]
    );

    // Slight squish effect when transitioning
    const scaleX = interpolate(
      progress.value,
      [0, 0.5, 1],
      [1, 1.1, 1]
    );

    return {
      transform: [
        { translateX },
        { scaleX },
      ],
    };
  });

  const thumbShadowStyle = useAnimatedStyle(() => {
    const shadowOpacity = interpolate(
      progress.value,
      [0, 1],
      [0.1, 0.2]
    );
    return {
      shadowOpacity,
    };
  });

  return (
    <Pressable
      onPress={handlePress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={value ? 'On' : 'Off'}
    >
      <Animated.View
        style={[
          styles.track,
          trackStyle,
          disabled && styles.trackDisabled,
        ]}
      >
        <Animated.View
          style={[
            styles.thumb,
            thumbStyle,
            thumbShadowStyle,
            disabled && styles.thumbDisabled,
          ]}
        />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: {
    width: SWITCH_WIDTH,
    height: SWITCH_HEIGHT,
    borderRadius: SWITCH_HEIGHT / 2,
    justifyContent: 'center',
  },
  trackDisabled: {
    opacity: 0.5,
  },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 3,
  },
  thumbDisabled: {
    shadowOpacity: 0,
    elevation: 0,
  },
});

export default Switch;
