import * as React from 'react';
import { View, ViewProps, ViewStyle, Pressable } from 'react-native';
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

export type CardElevation = 'flat' | 'raised' | 'hero';

interface CardProps extends ViewProps {
  children: React.ReactNode;
  /** flat: hairline border; raised: soft shadow (default); hero: stronger shadow + roomier padding. Dark mode swaps shadows for a 1px border. */
  elevation?: CardElevation;
  interactive?: boolean;
  onPress?: () => void;
  hapticFeedback?: boolean;
}

export function Card({
  className,
  children,
  elevation = 'raised',
  interactive = false,
  onPress,
  hapticFeedback = true,
  ...props
}: CardProps) {
  const scale = useSharedValue(1);
  const { isDark } = useThemeColors();
  const shadowStyle: ViewStyle | undefined = isDark ? undefined : shadows[elevation];
  const cardClassName = cn(
    'rounded-card bg-card border',
    elevation === 'hero' ? 'p-5' : 'p-4',
    // Light: flat gets a hairline, raised/hero get shadows. Dark: every level gets a hairline.
    elevation === 'flat' || isDark ? 'border-border' : 'border-transparent',
    className
  );

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn = React.useCallback(() => {
    if (interactive) {
      scale.value = withSpring(
        buttonPressAnimation.scale.pressed,
        springConfigs.buttonPress
      );
    }
  }, [interactive, scale]);

  const handlePressOut = React.useCallback(() => {
    if (interactive) {
      scale.value = withSpring(
        buttonPressAnimation.scale.released,
        springConfigs.buttonPress
      );
    }
  }, [interactive, scale]);

  const handlePress = React.useCallback(() => {
    if (hapticFeedback && interactive) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    onPress?.();
  }, [onPress, hapticFeedback, interactive]);

  if (interactive && onPress) {
    return (
      <AnimatedPressable
        className={cardClassName}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        onPress={handlePress}
        style={[animatedStyle, shadowStyle]}
        {...props}
      >
        {children}
      </AnimatedPressable>
    );
  }

  return (
    <View
      className={cardClassName}
      style={shadowStyle}
      {...props}
    >
      {children}
    </View>
  );
}

interface CardHeaderProps extends ViewProps {
  children: React.ReactNode;
}

export function CardHeader({ className, children, ...props }: CardHeaderProps) {
  return (
    <View className={cn('pb-3', className)} {...props}>
      {children}
    </View>
  );
}

interface CardTitleProps {
  children: React.ReactNode;
  className?: string;
}

export function CardTitle({ className, children }: CardTitleProps) {
  return (
    <Text variant="headline" className={cn('text-card-foreground', className)}>
      {children}
    </Text>
  );
}

interface CardDescriptionProps {
  children: React.ReactNode;
  className?: string;
}

export function CardDescription({ className, children }: CardDescriptionProps) {
  return (
    <Text variant="subheadline" className={cn('text-muted-foreground', className)}>
      {children}
    </Text>
  );
}

interface CardContentProps extends ViewProps {
  children: React.ReactNode;
}

export function CardContent({ className, children, ...props }: CardContentProps) {
  return (
    <View className={cn('', className)} {...props}>
      {children}
    </View>
  );
}

interface CardFooterProps extends ViewProps {
  children: React.ReactNode;
}

export function CardFooter({ className, children, ...props }: CardFooterProps) {
  return (
    <View className={cn('flex-row items-center pt-3', className)} {...props}>
      {children}
    </View>
  );
}

// Light-mode shadows (flat has none)
const shadows: Record<CardElevation, ViewStyle | undefined> = {
  flat: undefined,
  raised: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
  },
  hero: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 24,
    elevation: 6,
  },
};
