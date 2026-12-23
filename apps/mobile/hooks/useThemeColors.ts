import { useMemo } from 'react';
import { useColorScheme } from 'react-native';

import {
  brand,
  darkColors,
  getPlatformColor,
  lightColors,
  ThemeColors,
  ColorSchemeName,
} from '../theme/colors';

export interface UseThemeColors extends ThemeColors {
  scheme: ColorSchemeName;
  isDark: boolean;
  /** violet -> pink brand gradient, ready for LinearGradient `colors` */
  gradient: readonly [string, string];
  /** brand color for a platform, resolved for the current scheme */
  platformColor: (platform: string | undefined) => string;
}

/**
 * Resolved hex values for the current color scheme. Use for places that cannot take
 * a className: icon colors, LinearGradient, SVG charts, StatusBar, tab bar, shadows.
 * For everything else use semantic classes (bg-background, text-foreground, ...).
 */
export function useThemeColors(): UseThemeColors {
  const scheme: ColorSchemeName = useColorScheme() === 'dark' ? 'dark' : 'light';

  return useMemo(
    () => ({
      ...(scheme === 'dark' ? darkColors : lightColors),
      scheme,
      isDark: scheme === 'dark',
      gradient: brand.gradient,
      platformColor: (platform: string | undefined) => getPlatformColor(platform, scheme),
    }),
    [scheme]
  );
}
