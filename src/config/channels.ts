/**
 * Shared Channel Configuration
 *
 * Centralized configuration for supported social media channels.
 * Used across brand set management and account switching components.
 */

import {
  IconBrandThreads,
  IconBrandInstagram,
  IconBrandFacebook,
  IconBrandMastodon,
  IconBrandTwitter,
  IconBrandLinkedin,
  IconBrandTelegram,
  IconCloud,
} from '@tabler/icons-react';
import type { Icon } from '@tabler/icons-react';

// Supported channel types - matches backend BRAND_SET_CHANNELS
export const BRAND_SET_CHANNELS = [
  'threads',
  'bluesky',
  'instagram',
  'facebook',
  'mastodon',
  'twitter',
  'linkedin',
] as const;

export type BrandSetChannel = typeof BRAND_SET_CHANNELS[number];

// Brand set channels plus channels that can't be part of a brand set
export type ConfiguredChannel = BrandSetChannel | 'telegram';

// Channel display labels
export const CHANNEL_LABELS: Record<ConfiguredChannel, string> = {
  threads: 'Threads',
  bluesky: 'Bluesky',
  instagram: 'Instagram',
  facebook: 'Facebook',
  mastodon: 'Mastodon',
  twitter: 'X / Twitter',
  linkedin: 'LinkedIn',
  telegram: 'Telegram',
};

// Channel icons (Tabler icons)
export const CHANNEL_ICONS: Record<ConfiguredChannel, Icon> = {
  threads: IconBrandThreads,
  bluesky: IconCloud, // Using IconCloud as Bluesky icon alternative
  instagram: IconBrandInstagram,
  facebook: IconBrandFacebook,
  mastodon: IconBrandMastodon,
  twitter: IconBrandTwitter,
  linkedin: IconBrandLinkedin,
  telegram: IconBrandTelegram,
};
