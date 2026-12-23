import * as React from 'react';
import { TextStyle, StyleProp } from 'react-native';
import {
  useSharedValue,
  useAnimatedReaction,
  withTiming,
  runOnJS,
  Easing,
} from 'react-native-reanimated';

import { Text, TextVariant } from './Text';
import { useReduceMotion } from '../../hooks/useReduceMotion';

interface CountUpTextProps {
  value: number;
  /** Fraction digits to show. Defaults to 0. */
  decimals?: number;
  duration?: number;
  /** Custom formatter, e.g. compact "1.2K". Defaults to locale grouping. */
  format?: (value: number) => string;
  variant?: TextVariant;
  className?: string;
  style?: StyleProp<TextStyle>;
}

const defaultFormat = (decimals: number) => (n: number): string =>
  n.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

/** Number that counts up (from its previous value) when it changes. Static if Reduce Motion is on. */
export function CountUpText({
  value,
  decimals = 0,
  duration = 800,
  format,
  variant = 'metric',
  className,
  style,
}: CountUpTextProps) {
  const reduceMotion = useReduceMotion();
  const factor = Math.pow(10, decimals);
  const progress = useSharedValue(0);
  const [display, setDisplay] = React.useState<number>(reduceMotion ? value : 0);

  React.useEffect(() => {
    if (reduceMotion) {
      progress.value = value;
      setDisplay(value);
      return;
    }
    progress.value = withTiming(value, { duration, easing: Easing.out(Easing.cubic) });
  }, [value, duration, reduceMotion, progress]);

  // Only re-render when the visible number actually changes
  useAnimatedReaction(
    () => Math.round(progress.value * factor),
    (current, previous) => {
      if (current !== previous) runOnJS(setDisplay)(current / factor);
    },
    [factor]
  );

  const formatter = format ?? defaultFormat(decimals);

  return (
    <Text variant={variant} className={className} style={style}>
      {formatter(display)}
    </Text>
  );
}
