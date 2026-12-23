/**
 * Animation Presets for React Native Reanimated
 * Modern, smooth animations inspired by Linear/Arc
 */

import {
  withSpring,
  withTiming,
  Easing,
  WithSpringConfig,
  WithTimingConfig,
  FadeIn,
  FadeInDown,
  FadeInUp,
  FadeInRight,
  FadeOut,
  FadeOutDown,
  SlideInRight,
  SlideOutRight,
  Layout,
} from 'react-native-reanimated';

// Spring configurations - iOS-native physics
export const springConfigs = {
  // Default spring for most interactions (iOS-like)
  default: {
    damping: 20,
    stiffness: 200,
    mass: 1,
    overshootClamping: false,
  } as WithSpringConfig,

  // Gentle spring for subtle movements
  gentle: {
    damping: 25,
    stiffness: 120,
    mass: 1,
    overshootClamping: false,
  } as WithSpringConfig,

  // Button press spring (quick, tight)
  buttonPress: {
    damping: 15,
    stiffness: 300,
    mass: 0.5,
    overshootClamping: false,
  } as WithSpringConfig,

  // Drag gesture spring (responsive)
  drag: {
    damping: 18,
    stiffness: 180,
    mass: 0.8,
    overshootClamping: false,
  } as WithSpringConfig,

  // Modal/sheet spring (smooth entrance)
  modal: {
    damping: 22,
    stiffness: 160,
    mass: 1.2,
    overshootClamping: false,
  } as WithSpringConfig,

  // Stiff spring for quick responses
  stiff: {
    damping: 20,
    stiffness: 400,
    mass: 0.8,
    overshootClamping: false,
  } as WithSpringConfig,
} as const;

// Timing configurations
export const timingConfigs = {
  // Fast timing for micro-interactions
  fast: {
    duration: 150,
    easing: Easing.bezier(0.25, 0.1, 0.25, 1),
  } as WithTimingConfig,

  // Normal timing for standard animations
  normal: {
    duration: 250,
    easing: Easing.bezier(0.25, 0.1, 0.25, 1),
  } as WithTimingConfig,

  // Slow timing for dramatic transitions
  slow: {
    duration: 400,
    easing: Easing.bezier(0.25, 0.1, 0.25, 1),
  } as WithTimingConfig,

  // Ease out for entrance animations
  easeOut: {
    duration: 300,
    easing: Easing.out(Easing.cubic),
  } as WithTimingConfig,

  // Ease in for exit animations
  easeIn: {
    duration: 200,
    easing: Easing.in(Easing.cubic),
  } as WithTimingConfig,
} as const;

// Preset animations for entering layouts (subtle, refined)
export const enteringAnimations = {
  // Fade in from below (for lists, cards) - subtle
  fadeInDown: FadeInDown.duration(200),

  // Fade in from above
  fadeInUp: FadeInUp.duration(200),

  // Fade in from right (for slide-in effects)
  fadeInRight: FadeInRight.duration(200),

  // Simple fade in
  fadeIn: FadeIn.duration(150),

  // Slide in from right (for navigation)
  slideInRight: SlideInRight.duration(200),

  // Staggered list item (use with delay)
  staggeredItem: (index: number) =>
    FadeInDown.delay(Math.min(index * 50, 300)).duration(200),
} as const;

// Preset animations for exiting layouts
export const exitingAnimations = {
  fadeOut: FadeOut.duration(200),
  fadeOutDown: FadeOutDown.duration(200),
  slideOutRight: SlideOutRight.duration(200),
} as const;

// Layout animation for reordering/resizing
export const layoutAnimation = Layout.springify().damping(15);

// Button press animation helpers - iOS-native feel
export const buttonPressAnimation = {
  scale: {
    pressed: 0.96, // Tighter scale for iOS feel
    released: 1,
  },
  opacity: {
    pressed: 0.85, // Subtle opacity change
    released: 1,
  },
};

// Helper functions
export const animateWithSpring = (
  value: number,
  config: WithSpringConfig = springConfigs.default
) => {
  'worklet';
  return withSpring(value, config);
};

export const animateWithTiming = (
  value: number,
  config: WithTimingConfig = timingConfigs.normal
) => {
  'worklet';
  return withTiming(value, config);
};

// Interpolation helpers for common patterns
export const interpolations = {
  // For scroll-based opacity
  scrollOpacity: {
    inputRange: [0, 50],
    outputRange: [1, 0],
  },

  // For progress indicators
  progress: {
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  },

  // For color transitions (character count)
  characterCount: {
    inputRange: [0, 0.8, 0.95, 1],
    colorRange: ['#6b7280', '#f59e0b', '#ef4444', '#dc2626'],
  },
} as const;

// Shimmer animation for loading states
export const shimmerAnimation = {
  duration: 1500,
  loop: true,
  inputRange: [0, 0.5, 1],
  outputRange: [-1, 0, 1],
} as const;
