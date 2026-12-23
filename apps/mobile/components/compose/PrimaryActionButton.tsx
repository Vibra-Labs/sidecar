import * as React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';

import { ErrorBoundary } from '../ErrorBoundary';
import { Text } from '../ui/Text';
import { useThemeColors } from '../../hooks/useThemeColors';

interface PrimaryActionButtonProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
}

/** Brand-gradient primary action ("Post now" / "Schedule" / "Save changes"). */
export function PrimaryActionButton({ label, onPress, disabled = false, loading = false }: PrimaryActionButtonProps) {
  const { gradient, primary } = useThemeColors();
  const isDisabled: boolean = disabled || loading;

  const handlePress = (): void => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onPress();
  };

  return (
    <Pressable
      onPress={handlePress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [styles.button, { opacity: isDisabled ? 0.45 : pressed ? 0.85 : 1 }]}
    >
      <ErrorBoundary fallback={<View style={[StyleSheet.absoluteFill, { backgroundColor: primary }]} />}>
        <LinearGradient
          colors={[gradient[0], gradient[1]]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      </ErrorBoundary>
      {loading ? (
        <ActivityIndicator color="#FFFFFF" />
      ) : (
        <Text variant="labelLarge" style={styles.label}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 50,
    borderRadius: 14,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  label: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
