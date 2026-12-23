/**
 * Mastodon Types
 *
 * Type definitions for Mastodon API integration.
 * Mastodon is a federated social network, so each account
 * is tied to a specific instance (server).
 */

// Mastodon user profile from API
export interface MastodonUser {
  id: string;
  username: string;
  acct: string;  // username@instance for remote users, just username for local
  display_name: string;
  avatar: string;
  avatar_static: string;
  header: string;
  followers_count: number;
  following_count: number;
  statuses_count: number;
  note: string;
  url: string;
  created_at: string;
}

// Mastodon status (post) from API
export interface MastodonStatus {
  id: string;
  created_at: string;
  in_reply_to_id: string | null;
  in_reply_to_account_id: string | null;
  sensitive: boolean;
  spoiler_text: string;
  visibility: 'public' | 'unlisted' | 'private' | 'direct';
  language: string | null;
  uri: string;
  url: string;
  replies_count: number;
  reblogs_count: number;
  favourites_count: number;
  content: string;
  reblog: MastodonStatus | null;
  application: {
    name: string;
    website: string | null;
  } | null;
  account: MastodonUser;
  media_attachments: MastodonMediaAttachment[];
  mentions: MastodonMention[];
  tags: MastodonTag[];
  emojis: MastodonEmoji[];
  card: MastodonCard | null;
  poll: MastodonPoll | null;
}

export interface MastodonMediaAttachment {
  id: string;
  type: 'image' | 'video' | 'gifv' | 'audio' | 'unknown';
  url: string;
  preview_url: string;
  remote_url: string | null;
  text_url: string | null;
  meta: any;
  description: string | null;
  blurhash: string | null;
}

export interface MastodonMention {
  id: string;
  username: string;
  acct: string;
  url: string;
}

export interface MastodonTag {
  name: string;
  url: string;
}

export interface MastodonEmoji {
  shortcode: string;
  url: string;
  static_url: string;
  visible_in_picker: boolean;
}

export interface MastodonCard {
  url: string;
  title: string;
  description: string;
  type: 'link' | 'photo' | 'video' | 'rich';
  image: string | null;
}

export interface MastodonPoll {
  id: string;
  expires_at: string | null;
  expired: boolean;
  multiple: boolean;
  votes_count: number;
  voters_count: number | null;
  options: Array<{
    title: string;
    votes_count: number | null;
  }>;
  voted: boolean;
  own_votes: number[];
}

// OAuth application registration response
export interface MastodonApp {
  id: string;
  name: string;
  website: string | null;
  redirect_uri: string;
  client_id: string;
  client_secret: string;
  vapid_key?: string;
}

// OAuth token response
export interface MastodonToken {
  access_token: string;
  token_type: string;
  scope: string;
  created_at: number;
}

// Internal Mastodon account stored in Firestore
export interface MastodonAccount {
  userId: string;
  mastodonUserId: string;
  handle: string;  // username@instance
  displayName: string;
  avatarUrl?: string;
  instance: string;  // The Mastodon instance URL (e.g., mastodon.social)
  status: 'active' | 'invalid' | 'disconnected';
  isPrimary: boolean;
  connectedAt: Date;
  lastSyncedAt?: Date;
  followersCount?: number;
  createdAt: Date;
  updatedAt: Date;
}

// Internal token storage in Firestore
export interface MastodonTokenDoc {
  userId: string;
  accountId: string;
  accessToken: string;  // Encrypted at rest
  permissions: string[];
  instance: string;
  createdAt: Date;
  updatedAt: Date;
}

// Mastodon post stored in Firestore
export interface MastodonPostDoc {
  userId: string;
  accountId: string;
  mastodonPostId: string;
  url: string;
  publishedAt: Date;
  content?: string;
  media: {
    type?: string;
    url?: string;
    previewUrl?: string;
  }[];
  metrics: {
    favourites?: number;
    reblogs?: number;
    replies?: number;
  };
  visibility: string;
  postType: 'user_post' | 'scheduled_post' | 'generated_post';
  creationMethod: 'mastodon_sync' | 'manual_entry' | 'ai_generated' | 'scheduled';
  ingestedAt: Date;
  updatedAt: Date;
}

// OAuth state for Mastodon (includes instance)
export interface MastodonOAuthState {
  state: string;
  uid: string;
  redirectUri: string;
  isPrimary?: boolean;
  instance: string;
  clientId: string;
  clientSecret: string;
  createdAt: Date;
}

// Normalized post format for internal use
export interface MastodonPostWithMetrics {
  id: string;
  text: string;
  permalink: string;
  timestamp: string;
  visibility: string;
  isReply: boolean;
  replyToId?: string;
  mediaUrls?: string[];
  metrics: {
    favourites: number;
    reblogs: number;
    replies: number;
  };
}
