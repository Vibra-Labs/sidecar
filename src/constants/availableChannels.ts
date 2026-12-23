/**
 * Available Channels Configuration
 * Single source of truth for all social media channels supported by Sidecar
 * Used by both Settings and Sidebar to ensure consistency
 */

import type { ChannelConfig, ChannelType } from '../services/channelApi';

export interface AvailableChannel {
  id: ChannelType;
  name: string;
  description: string;
  color: string;
  gradient?: string;
  icon: string;
  authType: ChannelConfig['authType'];
  supportsMultiple: boolean;
  featured: boolean;
  badge?: string;
}

export type AvailableChannelKey = 'THREADS' | 'BLUESKY' | 'MASTODON' | 'INSTAGRAM' | 'FACEBOOK' | 'TELEGRAM';

export const AVAILABLE_CHANNELS: Record<AvailableChannelKey, AvailableChannel> = {
  THREADS: {
    id: 'threads',
    name: 'Threads',
    description: 'Profile',
    color: '#000',
    icon: 'IconBrandThreads',
    authType: 'oauth',
    supportsMultiple: true,
    featured: false,
  },
  BLUESKY: {
    id: 'bluesky',
    name: 'Bluesky',
    description: 'Profile',
    color: '#0085ff',
    icon: 'IconCloud',
    authType: 'app_password',
    supportsMultiple: true,
    featured: false,
  },
  MASTODON: {
    id: 'mastodon',
    name: 'Mastodon',
    description: 'Profile',
    color: '#6364FF',
    icon: 'IconBrandMastodon',
    authType: 'oauth',
    supportsMultiple: true,
    featured: true,
    badge: 'New',
  },
  INSTAGRAM: {
    id: 'instagram',
    name: 'Instagram',
    description: 'Business or Creator',
    color: '#E1306C',
    gradient: 'linear-gradient(45deg, #f09433 0%, #e6683c 25%, #dc2743 50%, #cc2366 75%, #bc1888 100%)',
    icon: 'IconBrandInstagram',
    authType: 'oauth',
    supportsMultiple: true,
    featured: true,
    badge: 'New',
  },
  FACEBOOK: {
    id: 'facebook',
    name: 'Facebook',
    description: 'Page or Group',
    color: '#1877F2',
    icon: 'IconBrandFacebook',
    authType: 'oauth',
    supportsMultiple: true,
    featured: true,
    badge: 'New',
  },
  TELEGRAM: {
    id: 'telegram',
    name: 'Telegram',
    description: 'Channel or Group',
    color: '#0088cc',
    icon: 'IconBrandTelegram',
    authType: 'bot_token',
    supportsMultiple: true,
    featured: true,
    badge: 'New',
  },
};

/**
 * Get list of channels in display order
 */
export function getChannelsList(): AvailableChannel[] {
  return [
    AVAILABLE_CHANNELS.THREADS,
    AVAILABLE_CHANNELS.BLUESKY,
    AVAILABLE_CHANNELS.MASTODON,
    AVAILABLE_CHANNELS.INSTAGRAM,
    AVAILABLE_CHANNELS.FACEBOOK,
    AVAILABLE_CHANNELS.TELEGRAM,
  ];
}
