import { getThemeColors } from '../theme/colors';
import { useTheme, ColorScheme } from '../contexts/ThemeContext';

type ThemeColors = ReturnType<typeof getThemeColors>;
type PlatformKey = 'instagram' | 'threads' | 'bluesky' | 'facebook' | 'linkedin' | 'mastodon' | 'telegram';

export interface ThemeAwareColors {
  colorScheme: ColorScheme;
  themeColors: ThemeColors;
  bg: Record<'primary' | 'secondary' | 'tertiary' | 'card' | 'hover', string>;
  text: Record<'primary' | 'secondary' | 'tertiary' | 'muted', string>;
  border: Record<'primary' | 'secondary' | 'muted', string>;
  shadow: Record<'sm' | 'md' | 'lg', string>;
  platform: Record<PlatformKey, string>;
}

/**
 * Centralized theme hook that provides consistent access to theme colors
 * across all components. This hook ensures components properly adapt to
 * both light and dark modes.
 *
 * @returns Theme colors and utilities organized by semantic categories
 */
export const useThemeAwareColors = (): ThemeAwareColors => {
  const { colorScheme } = useTheme();
  const themeColors = getThemeColors(colorScheme);

  return {
    colorScheme,
    themeColors,

    // Semantic shortcuts for easy access to background colors
    bg: {
      primary: themeColors.background.primary,
      secondary: themeColors.background.secondary,
      tertiary: themeColors.background.tertiary,
      card: themeColors.background.card,
      hover: themeColors.background.hover,
    },

    // Semantic shortcuts for text colors with proper hierarchy
    text: {
      primary: themeColors.text.primary,     // Main text
      secondary: themeColors.text.secondary, // Supporting text
      tertiary: themeColors.text.tertiary,   // De-emphasized text
      muted: themeColors.text.muted,         // Disabled/placeholder text
    },

    // Border colors for different emphasis levels
    border: {
      primary: themeColors.border.primary,
      secondary: themeColors.border.secondary,
      muted: themeColors.border.muted,
    },

    // Shadow styles for depth and elevation
    shadow: {
      sm: themeColors.shadow.sm,
      md: themeColors.shadow.md,
      lg: themeColors.shadow.lg,
    },

    // Platform-specific icon colors with proper contrast for both themes
    // These ensure social media platform icons are visible and recognizable
    platform: {
      instagram: colorScheme === 'dark' ? '#E4405F' : '#E1306C',
      threads: colorScheme === 'dark' ? '#ffffff' : '#000000',
      bluesky: colorScheme === 'dark' ? '#00A6ED' : '#0085FF',
      facebook: colorScheme === 'dark' ? '#4B9FFF' : '#1877F2',
      linkedin: colorScheme === 'dark' ? '#0A7EB5' : '#0A66C2',
      mastodon: colorScheme === 'dark' ? '#6364FF' : '#563ACC',
      telegram: colorScheme === 'dark' ? '#35A5DF' : '#0088CC',
    },
  };
};
