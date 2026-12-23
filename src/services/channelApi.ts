/**
 * Unified Channel API Service
 *
 * Provides a unified interface for working with multiple social media channels.
 * Currently supports: Threads, Bluesky, Facebook, Instagram, Mastodon, Telegram
 * Planned: Twitter, LinkedIn
 */

import threadsApiService from './threadsApi';
import blueskyApiService from './blueskyApi';
import facebookApiService from './facebookApi';
import instagramApiService from './instagramApi';
import mastodonApiService from './mastodonApi';
import telegramApiService from './telegramApi';
import { PagedPost, PageParams, PostsPage } from './postPagination';

// Channel type constants
export const CHANNEL_TYPES = {
  THREADS: 'threads',
  BLUESKY: 'bluesky',
  FACEBOOK: 'facebook',
  TWITTER: 'twitter',
  LINKEDIN: 'linkedin',
  INSTAGRAM: 'instagram',
  MASTODON: 'mastodon',
  TELEGRAM: 'telegram',
} as const;

export type ChannelType = typeof CHANNEL_TYPES[keyof typeof CHANNEL_TYPES];

export interface ChannelConfig {
  name: string;
  icon: string;
  color: string;
  maxLength: number;
  supportsMedia: boolean;
  authType: 'oauth' | 'app_password' | 'bot_token';
  comingSoon?: boolean;
  requiresMedia?: boolean;
  requiresInstance?: boolean;
  requiresBotSetup?: boolean;
}

// Channel display configuration
export const CHANNEL_CONFIG: Record<ChannelType, ChannelConfig> = {
  [CHANNEL_TYPES.THREADS]: {
    name: 'Threads',
    icon: 'IconBrandThreads',
    color: 'black',
    maxLength: 500,
    supportsMedia: true,
    authType: 'oauth',
  },
  [CHANNEL_TYPES.BLUESKY]: {
    name: 'Bluesky',
    icon: 'IconCloud',
    color: 'blue',
    maxLength: 300,
    supportsMedia: true,
    authType: 'app_password',
  },
  [CHANNEL_TYPES.FACEBOOK]: {
    name: 'Facebook',
    icon: 'IconBrandFacebook',
    color: 'indigo',
    maxLength: 63206,
    supportsMedia: true,
    authType: 'oauth',
  },
  [CHANNEL_TYPES.TWITTER]: {
    name: 'X (Twitter)',
    icon: 'IconBrandX',
    color: 'gray',
    maxLength: 280,
    supportsMedia: true,
    authType: 'oauth',
    comingSoon: true,
  },
  [CHANNEL_TYPES.LINKEDIN]: {
    name: 'LinkedIn',
    icon: 'IconBrandLinkedin',
    color: 'blue.7',
    maxLength: 3000,
    supportsMedia: true,
    authType: 'oauth',
    comingSoon: true,
  },
  [CHANNEL_TYPES.INSTAGRAM]: {
    name: 'Instagram',
    icon: 'IconBrandInstagram',
    color: 'pink',
    maxLength: 2200,
    supportsMedia: true,
    requiresMedia: true,
    authType: 'oauth',
  },
  [CHANNEL_TYPES.MASTODON]: {
    name: 'Mastodon',
    icon: 'IconBrandMastodon',
    color: 'violet',
    maxLength: 500,
    supportsMedia: true,
    authType: 'oauth',
    requiresInstance: true,  // Unique to Mastodon - federated
  },
  [CHANNEL_TYPES.TELEGRAM]: {
    name: 'Telegram',
    icon: 'IconBrandTelegram',
    color: 'cyan',
    maxLength: 4096,
    supportsMedia: true,
    authType: 'bot_token',
    requiresBotSetup: true,  // Unique to Telegram - needs @BotFather setup
  },
};

export interface AccountLimits {
  current: number;
  limit: number;
  canAddMore: boolean;
}

/** The account fields this module reads from each platform service. */
interface RawAccount {
  id?: string;
  accountId?: string;
  name?: string;
  username?: string;
  handle?: string;
  displayName?: string;
  avatarUrl?: string;
  pictureUrl?: string;
  profilePictureUrl?: string;
  instance?: string;
  botUsername?: string;
  channelTitle?: string;
  channelUsername?: string;
}

/** An account from any platform, normalised with its channelType. */
export interface ChannelAccount {
  channelType: ChannelType;
  accountId?: string;
  handle?: string;
  displayName?: string;
  avatarUrl?: string | null;
  [field: string]: unknown;
}

export interface AllAccountsResult {
  accounts: ChannelAccount[];
  byChannel: Record<string, ChannelAccount[]>;
  /** Each platform's limits object, as its service returns it. */
  limits: Record<string, unknown>;
}

interface AllPostsOptions {
  since?: string | Date | null;
  maxPosts?: number;
}

// Small local views of the platform services, covering only what this module calls
interface AccountsService {
  getAccounts(bustCache?: boolean): Promise<{ accounts?: RawAccount[]; limits?: unknown }>;
  disconnectAccount(accountId: string): Promise<unknown>;
  setPrimaryAccount(accountId: string): Promise<unknown>;
}

interface SyncService {
  syncPosts(accountId: string, sinceDays?: number): Promise<unknown>;
}

interface PostsService {
  getPostsPage(accountId: string, opts?: PageParams): Promise<PostsPage>;
  getAllPosts(accountId: string, opts?: AllPostsOptions): Promise<PagedPost[]>;
}

const threads: AccountsService & SyncService & PostsService = threadsApiService;
const bluesky: AccountsService & SyncService & PostsService = blueskyApiService;
const mastodon: AccountsService & SyncService & PostsService = mastodonApiService;
const telegram: AccountsService & PostsService = telegramApiService;
const facebook = facebookApiService;
const instagram = instagramApiService;

const EMPTY_LIMITS: AccountLimits = { current: 0, limit: 1, canAddMore: true };

/**
 * Resolve the per-platform service used for post archive reads.
 */
function getPostsService(channelType: string): PostsService {
  switch (channelType) {
    case CHANNEL_TYPES.BLUESKY:
      return bluesky;
    case CHANNEL_TYPES.FACEBOOK:
      return facebook;
    case CHANNEL_TYPES.INSTAGRAM:
      return instagram;
    case CHANNEL_TYPES.MASTODON:
      return mastodon;
    case CHANNEL_TYPES.TELEGRAM:
      return telegram;
    case CHANNEL_TYPES.THREADS:
      return threads;
    default:
      console.warn(`Unsupported channel type for posts: ${channelType}, defaulting to Threads`);
      return threads;
  }
}

/**
 * Facebook accounts use the userId_pageId format; its API expects the bare pageId.
 */
function toServiceAccountId(channelType: string, accountId: string): string {
  if (channelType === CHANNEL_TYPES.FACEBOOK && accountId.includes('_')) {
    return accountId.split('_')[1];
  }
  return accountId;
}

export const channelApiService = {
  /**
   * Get all accounts across all channels
   */
  async getAllAccounts(bustCache: boolean = false): Promise<AllAccountsResult> {
    try {
      console.log('📡 Fetching all channel accounts...');

      // Fetch from all available channels in parallel
      const [threadsResult, blueskyResult, facebookResult, instagramResult, mastodonResult, telegramResult] = await Promise.all([
        threads.getAccounts(bustCache).catch((err: unknown) => {
          console.warn('Failed to fetch Threads accounts:', err);
          return { accounts: [], limits: { ...EMPTY_LIMITS } };
        }),
        bluesky.getAccounts(bustCache).catch((err: unknown) => {
          console.warn('Failed to fetch Bluesky accounts:', err);
          return { accounts: [], limits: { ...EMPTY_LIMITS } };
        }),
        facebook.getPages(bustCache).catch((err: unknown) => {
          console.warn('Failed to fetch Facebook pages:', err);
          return { pages: [], limits: { ...EMPTY_LIMITS } };
        }),
        instagram.getAccounts(bustCache).catch((err: unknown) => {
          console.warn('Failed to fetch Instagram accounts:', err);
          return { accounts: [], limits: { ...EMPTY_LIMITS } };
        }),
        mastodon.getAccounts(bustCache).catch((err: unknown) => {
          console.warn('Failed to fetch Mastodon accounts:', err);
          return { accounts: [], limits: { ...EMPTY_LIMITS } };
        }),
        telegram.getAccounts(bustCache).catch((err: unknown) => {
          console.warn('Failed to fetch Telegram accounts:', err);
          return { accounts: [], limits: { ...EMPTY_LIMITS } };
        }),
      ]);

      // Normalize account format with channelType
      const threadsAccounts: ChannelAccount[] = (threadsResult.accounts || []).map((acc: RawAccount) => ({
        ...acc,
        channelType: CHANNEL_TYPES.THREADS,
        accountId: acc.accountId || acc.id,
      }));

      const blueskyAccounts: ChannelAccount[] = (blueskyResult.accounts || []).map((acc: RawAccount) => ({
        ...acc,
        channelType: CHANNEL_TYPES.BLUESKY,
        accountId: acc.id || acc.accountId,
      }));

      const facebookAccounts: ChannelAccount[] = (facebookResult.pages || []).map((page) => ({
        ...page,
        channelType: CHANNEL_TYPES.FACEBOOK,
        accountId: page.id,
        handle: page.name,
        displayName: page.name,
        avatarUrl: page.pictureUrl,
      }));

      const instagramAccounts: ChannelAccount[] = (instagramResult.accounts || []).map((acc: RawAccount) => ({
        ...acc,
        channelType: CHANNEL_TYPES.INSTAGRAM,
        accountId: acc.accountId || acc.id,
        handle: acc.username,
        displayName: acc.name || acc.username,
        avatarUrl: acc.profilePictureUrl,
      }));

      const mastodonAccounts: ChannelAccount[] = (mastodonResult.accounts || []).map((acc: RawAccount) => ({
        ...acc,
        channelType: CHANNEL_TYPES.MASTODON,
        accountId: acc.accountId || acc.id,
        handle: acc.handle || acc.username,
        displayName: acc.displayName || acc.handle,
        avatarUrl: acc.avatarUrl,
        instance: acc.instance, // Unique to Mastodon - federated instance URL
      }));

      // Same normalization as AccountContext
      const telegramAccounts: ChannelAccount[] = (telegramResult.accounts || []).map((acc: RawAccount) => ({
        ...acc,
        channelType: CHANNEL_TYPES.TELEGRAM,
        accountId: acc.id || acc.accountId,
        handle: acc.handle || acc.botUsername,
        displayName: acc.channelTitle || acc.channelUsername || acc.botUsername,
        avatarUrl: null, // Telegram Bot API doesn't provide avatar URLs
      }));

      const allAccounts = [...threadsAccounts, ...blueskyAccounts, ...facebookAccounts, ...instagramAccounts, ...mastodonAccounts, ...telegramAccounts];

      console.log('📡 All channel accounts:', {
        threads: threadsAccounts.length,
        bluesky: blueskyAccounts.length,
        facebook: facebookAccounts.length,
        instagram: instagramAccounts.length,
        mastodon: mastodonAccounts.length,
        telegram: telegramAccounts.length,
        total: allAccounts.length,
      });

      return {
        accounts: allAccounts,
        byChannel: {
          [CHANNEL_TYPES.THREADS]: threadsAccounts,
          [CHANNEL_TYPES.BLUESKY]: blueskyAccounts,
          [CHANNEL_TYPES.FACEBOOK]: facebookAccounts,
          [CHANNEL_TYPES.INSTAGRAM]: instagramAccounts,
          [CHANNEL_TYPES.MASTODON]: mastodonAccounts,
          [CHANNEL_TYPES.TELEGRAM]: telegramAccounts,
        },
        limits: {
          [CHANNEL_TYPES.THREADS]: threadsResult.limits,
          [CHANNEL_TYPES.BLUESKY]: blueskyResult.limits,
          [CHANNEL_TYPES.FACEBOOK]: facebookResult.limits,
          [CHANNEL_TYPES.INSTAGRAM]: instagramResult.limits,
          [CHANNEL_TYPES.MASTODON]: mastodonResult.limits,
          [CHANNEL_TYPES.TELEGRAM]: telegramResult.limits,
        },
      };
    } catch (error) {
      console.error('❌ Error fetching all accounts:', error);
      throw error;
    }
  },

  /**
   * Get accounts for a specific channel
   */
  async getAccountsByChannel(channelType: string, bustCache: boolean = false): Promise<unknown> {
    switch (channelType) {
      case CHANNEL_TYPES.THREADS:
        return threads.getAccounts(bustCache);
      case CHANNEL_TYPES.BLUESKY:
        return bluesky.getAccounts(bustCache);
      case CHANNEL_TYPES.FACEBOOK:
        return facebook.getPages(bustCache);
      case CHANNEL_TYPES.INSTAGRAM:
        return instagram.getAccounts(bustCache);
      case CHANNEL_TYPES.MASTODON:
        return mastodon.getAccounts(bustCache);
      default:
        throw new Error(`Unsupported channel type: ${channelType}`);
    }
  },

  /**
   * Disconnect an account
   */
  async disconnectAccount(channelType: string, accountId: string): Promise<unknown> {
    switch (channelType) {
      case CHANNEL_TYPES.THREADS:
        return threads.disconnectAccount(accountId);
      case CHANNEL_TYPES.BLUESKY:
        return bluesky.disconnectAccount(accountId);
      case CHANNEL_TYPES.FACEBOOK:
        return facebook.disconnectPage(accountId);
      case CHANNEL_TYPES.INSTAGRAM:
        return instagram.disconnectAccount(accountId);
      case CHANNEL_TYPES.MASTODON:
        return mastodon.disconnectAccount(accountId);
      default:
        throw new Error(`Unsupported channel type: ${channelType}`);
    }
  },

  /**
   * Set an account as primary for its channel
   */
  async setPrimaryAccount(channelType: string, accountId: string): Promise<unknown> {
    switch (channelType) {
      case CHANNEL_TYPES.THREADS:
        return threads.setPrimaryAccount(accountId);
      case CHANNEL_TYPES.BLUESKY:
        return bluesky.setPrimaryAccount(accountId);
      case CHANNEL_TYPES.FACEBOOK:
        return facebook.setPrimaryPage(accountId);
      case CHANNEL_TYPES.INSTAGRAM:
        return instagram.setPrimaryAccount(accountId);
      case CHANNEL_TYPES.MASTODON:
        return mastodon.setPrimaryAccount(accountId);
      default:
        throw new Error(`Unsupported channel type: ${channelType}`);
    }
  },

  /**
   * Get one page of a channel's post archive, newest first.
   * Pass the previous page's `nextCursor` as `before` to load older posts.
   */
  async getPostsPage(channelType: string, accountId: string, opts: PageParams = {}): Promise<PostsPage> {
    return getPostsService(channelType).getPostsPage(toServiceAccountId(channelType, accountId), opts);
  },

  /**
   * Get a channel's full post archive (newest first), optionally stopping at `since`.
   */
  async getAllPosts(channelType: string, accountId: string, opts: AllPostsOptions = {}): Promise<PagedPost[]> {
    return getPostsService(channelType).getAllPosts(toServiceAccountId(channelType, accountId), opts);
  },

  /**
   * Sync posts from a channel account
   */
  async syncPosts(channelType: string, accountId: string, sinceDays: number = 7): Promise<unknown> {
    switch (channelType) {
      case CHANNEL_TYPES.THREADS:
        return threads.syncPosts(accountId, sinceDays);
      case CHANNEL_TYPES.BLUESKY:
        return bluesky.syncPosts(accountId, sinceDays);
      case CHANNEL_TYPES.FACEBOOK:
        // Facebook doesn't have sync posts yet, return empty
        return { posts: [], synced: 0 };
      case CHANNEL_TYPES.INSTAGRAM:
        return instagram.syncPosts(accountId, sinceDays);
      case CHANNEL_TYPES.MASTODON:
        return mastodon.syncPosts(accountId, sinceDays);
      default:
        throw new Error(`Unsupported channel type: ${channelType}`);
    }
  },

  /**
   * Get the max post length for a channel
   */
  getMaxPostLength(channelType: string): number {
    return CHANNEL_CONFIG[channelType as ChannelType]?.maxLength || 500;
  },
};

export default channelApiService;
