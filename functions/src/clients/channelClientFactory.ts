/**
 * Channel Client Factory
 *
 * Creates and manages channel client instances.
 * Provides a unified interface for working with different social media platforms.
 */

import { ChannelType, IChannelClient, ChannelCredentials, OAuthCredentials, BlueskyCredentials } from '../types/channel';
import { ThreadsAPIClient } from './threadsClient';
import { BlueskyClient } from './blueskyClient';
import { InstagramAPIClient } from './instagramClient';

// Wrapper to make ThreadsAPIClient conform to IChannelClient interface
class ThreadsClientAdapter implements IChannelClient {
  readonly channelType: ChannelType = 'threads';
  private client = new ThreadsAPIClient();

  async getMe(credentials: ChannelCredentials) {
    if (credentials.type !== 'oauth') {
      throw new Error('Threads requires OAuth credentials');
    }
    const user = await this.client.getMe(credentials.accessToken);
    return {
      channelType: 'threads' as ChannelType,
      channelUserId: user.threadsUserId,
      handle: user.handle,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
    };
  }

  async getRecentPosts(credentials: ChannelCredentials, since: Date, limit?: number) {
    if (credentials.type !== 'oauth') {
      throw new Error('Threads requires OAuth credentials');
    }
    const posts = await this.client.getRecentPosts(
      credentials.accessToken,
      since.toISOString(),
      limit || 25
    );
    return posts.map(post => ({
      id: post.id,
      text: post.text,
      permalink: post.permalink,
      timestamp: post.timestamp,
      mediaType: post.mediaType,
      mediaUrl: post.mediaUrl,
      thumbnailUrl: post.thumbnailUrl,
      isReply: post.isReply,
      replyToId: post.replyToId,
      metrics: post.metrics ? {
        views: post.metrics.views,
        likes: post.metrics.likes,
        replies: post.metrics.replies,
        reposts: post.metrics.reposts,
        quotes: post.metrics.quotes,
      } : undefined,
    }));
  }

  async publishText(credentials: ChannelCredentials, userId: string, text: string) {
    if (credentials.type !== 'oauth') {
      throw new Error('Threads requires OAuth credentials');
    }
    try {
      const result = await this.client.publishText(credentials.accessToken, userId, text);
      const permalink = await this.client.getPermalink(credentials.accessToken, result.postId);
      return {
        success: true,
        postId: result.postId,
        permalink: permalink || undefined,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'THREADS_PUBLISH_FAILED',
      };
    }
  }

  async getPermalink(credentials: ChannelCredentials, postId: string) {
    if (credentials.type !== 'oauth') {
      throw new Error('Threads requires OAuth credentials');
    }
    return this.client.getPermalink(credentials.accessToken, postId);
  }

  async getPostMetrics(credentials: ChannelCredentials, postId: string) {
    if (credentials.type !== 'oauth') {
      throw new Error('Threads requires OAuth credentials');
    }
    return this.client.getPostInsights(credentials.accessToken, postId);
  }

  async getFollowersCount(credentials: ChannelCredentials, userId: string) {
    if (credentials.type !== 'oauth') {
      throw new Error('Threads requires OAuth credentials');
    }
    return this.client.getFollowersCount(credentials.accessToken, userId);
  }

  async validateCredentials(credentials: ChannelCredentials) {
    if (credentials.type !== 'oauth') {
      return false;
    }
    try {
      await this.client.getMe(credentials.accessToken);
      return true;
    } catch {
      return false;
    }
  }
}

// Client instances (lazy-loaded singletons)
let threadsAdapter: ThreadsClientAdapter | null = null;
let blueskyClient: BlueskyClient | null = null;
let instagramClient: InstagramAPIClient | null = null;

/**
 * Get a channel client for the specified channel type
 */
export function getChannelClient(channelType: ChannelType): IChannelClient {
  switch (channelType) {
    case 'threads':
      if (!threadsAdapter) {
        threadsAdapter = new ThreadsClientAdapter();
      }
      return threadsAdapter;

    case 'bluesky':
      if (!blueskyClient) {
        blueskyClient = new BlueskyClient();
      }
      return blueskyClient;

    case 'twitter':
      throw new Error('Twitter client not implemented yet');

    case 'linkedin':
      throw new Error('LinkedIn client not implemented yet');

    case 'instagram':
      if (!instagramClient) {
        instagramClient = new InstagramAPIClient();
      }
      return instagramClient;

    default:
      throw new Error(`Unknown channel type: ${channelType}`);
  }
}

/**
 * Check if a channel type is supported
 */
export function isChannelSupported(channelType: string): channelType is ChannelType {
  return ['threads', 'bluesky', 'twitter', 'linkedin', 'instagram'].includes(channelType);
}

/**
 * Get list of supported channels
 */
export function getSupportedChannels(): ChannelType[] {
  return ['threads', 'bluesky', 'instagram'];
}

/**
 * Get list of all planned channels
 */
export function getAllChannels(): ChannelType[] {
  return ['threads', 'bluesky', 'twitter', 'linkedin', 'instagram'];
}

/**
 * Create OAuth credentials helper
 */
export function createOAuthCredentials(accessToken: string, refreshToken?: string): OAuthCredentials {
  return {
    type: 'oauth',
    accessToken,
    refreshToken,
  };
}

/**
 * Create Bluesky credentials helper
 */
export function createBlueskyCredentials(
  identifier: string,
  options: {
    appPassword?: string;
    did?: string;
    accessJwt?: string;
    refreshJwt?: string;
    onSessionUpdate?: BlueskyCredentials['onSessionUpdate'];
  } = {}
): BlueskyCredentials {
  return {
    type: 'bluesky',
    identifier,
    ...options,
  };
}
