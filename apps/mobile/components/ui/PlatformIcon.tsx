import * as React from 'react';
import { View } from 'react-native';
import { FontAwesome6 } from '@expo/vector-icons';

import { PLATFORM_COLORS, PlatformKey } from '../../theme/colors';
import { useThemeColors } from '../../hooks/useThemeColors';

export { PLATFORM_COLORS };
export type { PlatformKey };

export const PLATFORM_LABELS: Record<PlatformKey, string> = {
  threads: 'Threads',
  instagram: 'Instagram',
  facebook: 'Facebook',
  bluesky: 'Bluesky',
  mastodon: 'Mastodon',
};

const PLATFORM_GLYPHS: Record<PlatformKey, string> = {
  threads: 'threads',
  instagram: 'instagram',
  facebook: 'facebook-f',
  bluesky: 'bluesky',
  mastodon: 'mastodon',
};

/** Normalizes any string to a known platform (unknown values fall back to threads). */
export function toPlatformKey(platform: string | undefined): PlatformKey {
  const key = (platform ?? '').toLowerCase();
  return key in PLATFORM_COLORS ? (key as PlatformKey) : 'threads';
}

interface PlatformIconProps {
  platform: string | undefined;
  /** Disc diameter in px */
  size?: number;
  /** 'ring' draws a colored outline around the disc (for avatars / selection) */
  ring?: boolean;
}

/** Small filled disc in the platform's brand color with its glyph. */
export function PlatformIcon({ platform, size = 24, ring = false }: PlatformIconProps) {
  const { scheme, background } = useThemeColors();
  const key = toPlatformKey(platform);
  const color = PLATFORM_COLORS[key][scheme];
  // Threads flips to a white disc in dark mode, so its glyph must flip to black
  const glyphColor = key === 'threads' && scheme === 'dark' ? '#000000' : '#FFFFFF';

  return (
    <View
      accessibilityLabel={PLATFORM_LABELS[key]}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color,
        alignItems: 'center',
        justifyContent: 'center',
        ...(ring ? { borderWidth: 2, borderColor: background } : null),
      }}
    >
      <FontAwesome6
        name={PLATFORM_GLYPHS[key] as React.ComponentProps<typeof FontAwesome6>['name']}
        brand
        size={Math.round(size * 0.5)}
        color={glyphColor}
      />
    </View>
  );
}
