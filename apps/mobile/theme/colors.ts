import { light, dark, brand as brandPalette, platforms } from './palette';

/** Resolved hex values for the two color schemes. Same keys as the CSS variables in tailwind.config.js. */
export type ThemeColors = typeof light;
export type ColorSchemeName = 'light' | 'dark';

export const lightColors: ThemeColors = light;
export const darkColors: ThemeColors = dark;

export const brand: {
  primary: string;
  violet: string;
  pink: string;
  gradient: readonly [string, string];
} = {
  primary: brandPalette.primary,
  violet: brandPalette.violet,
  pink: brandPalette.pink,
  gradient: [brandPalette.gradient[0], brandPalette.gradient[1]],
};

export type PlatformKey = 'threads' | 'instagram' | 'facebook' | 'bluesky' | 'mastodon';

export const PLATFORM_COLORS: Record<PlatformKey, { light: string; dark: string }> = platforms;

export function getPlatformColor(platform: string | undefined, scheme: ColorSchemeName): string {
  const key = (platform ?? '').toLowerCase() as PlatformKey;
  const entry = PLATFORM_COLORS[key] ?? PLATFORM_COLORS.threads;
  return entry[scheme];
}
