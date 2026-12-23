import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/**
 * Hook for haptic feedback
 */
export function useHaptics() {
  const isSupported = Platform.OS === 'ios' || Platform.OS === 'android';

  /**
   * Light impact feedback - for button taps, selections
   */
  const lightImpact = () => {
    if (isSupported) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  };

  /**
   * Medium impact feedback - for confirmations
   */
  const mediumImpact = () => {
    if (isSupported) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }
  };

  /**
   * Heavy impact feedback - for significant actions
   */
  const heavyImpact = () => {
    if (isSupported) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    }
  };

  /**
   * Selection feedback - for picker changes, toggles
   */
  const selection = () => {
    if (isSupported) {
      Haptics.selectionAsync();
    }
  };

  /**
   * Success notification feedback
   */
  const success = () => {
    if (isSupported) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
  };

  /**
   * Warning notification feedback
   */
  const warning = () => {
    if (isSupported) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    }
  };

  /**
   * Error notification feedback
   */
  const error = () => {
    if (isSupported) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
  };

  return {
    lightImpact,
    mediumImpact,
    heavyImpact,
    selection,
    success,
    warning,
    error,
    // Aliases for convenience
    notificationSuccess: success,
    notificationError: error,
    isSupported,
  };
}
