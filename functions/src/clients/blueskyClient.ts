/**
 * Bluesky API Client
 *
 * Implements the AT Protocol for Bluesky social network.
 * Uses app passwords for authentication (simpler than OAuth).
 *
 * API Documentation: https://docs.bsky.app/
 * AT Protocol: https://atproto.com/
 */

import {
  IChannelClient,
  ChannelType,
  ChannelUser,
  ChannelPostWithMetrics,
  ChannelMetrics,
  ChannelCredentials,
  BlueskyCredentials,
  PublishResult,
  isBlueskyCredentials,
} from '../types/channel';
import logger from '../utils/logger';

// Bluesky-specific types
export interface BlueskySession {
  did: string;
  handle: string;
  email?: string;
  accessJwt: string;
  refreshJwt: string;
  active: boolean;
}

export interface BlueskyProfile {
  did: string;
  handle: string;
  displayName?: string;
  description?: string;
  avatar?: string;
  banner?: string;
  followersCount: number;
  followsCount: number;
  postsCount: number;
  indexedAt?: string;
}

export interface BlueskyPost {
  uri: string;
  cid: string;
  author: {
    did: string;
    handle: string;
    displayName?: string;
    avatar?: string;
  };
  record: {
    text: string;
    createdAt: string;
    reply?: {
      root: { uri: string; cid: string };
      parent: { uri: string; cid: string };
    };
    embed?: any;
  };
  replyCount: number;
  repostCount: number;
  likeCount: number;
  quoteCount?: number;
  indexedAt: string;
}

export class BlueskyClient implements IChannelClient {
  readonly channelType: ChannelType = 'bluesky';
  private readonly baseUrl = 'https://bsky.social/xrpc';

  // Session cache to avoid re-authenticating for each request
  private sessionCache: Map<string, { session: BlueskySession; expiresAt: Date }> = new Map();

  /**
   * Create a new session using app password
   */
  async createSession(identifier: string, appPassword: string): Promise<BlueskySession> {
    const cacheKey = `${identifier}`;
    const cached = this.sessionCache.get(cacheKey);

    // Return cached session if still valid (5 min buffer)
    if (cached && cached.expiresAt > new Date(Date.now() + 5 * 60 * 1000)) {
      return cached.session;
    }

    const response = await fetch(`${this.baseUrl}/com.atproto.server.createSession`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        identifier,
        password: appPassword,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error('Bluesky createSession failed:', response.status, errorText);

      if (response.status === 401) {
        throw new Error('BLUESKY_INVALID_CREDENTIALS');
      } else if (response.status === 400) {
        throw new Error('BLUESKY_BAD_REQUEST');
      }

      throw new Error(`BLUESKY_AUTH_FAILED: ${response.status}`);
    }

    const session = await response.json() as BlueskySession;

    // Cache session for 1 hour (AT Protocol tokens last 2 hours)
    this.sessionCache.set(cacheKey, {
      session,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });

    logger.info('Bluesky session created for:', session.handle);
    return session;
  }

  /**
   * Refresh an existing session and update cache
   */
  async refreshSession(refreshJwt: string, identifier?: string): Promise<BlueskySession> {
    const response = await fetch(`${this.baseUrl}/com.atproto.server.refreshSession`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${refreshJwt}`,
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error('Bluesky refreshSession failed:', response.status, errorText);
      throw new Error('BLUESKY_SESSION_REFRESH_FAILED');
    }

    const session = await response.json() as BlueskySession;

    // Update cache with refreshed session
    if (identifier || session.handle) {
      const cacheKey = identifier || session.handle;
      this.sessionCache.set(cacheKey, {
        session,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1 hour
      });
      logger.info('Bluesky session refreshed and cached for:', session.handle);
    }

    return session;
  }

  /**
   * Get credentials with valid session, with auto-refresh support
   */
  private async getValidSession(credentials: ChannelCredentials): Promise<BlueskySession> {
    if (!isBlueskyCredentials(credentials)) {
      throw new Error('Invalid credentials type for Bluesky');
    }

    // Check cache first
    const cacheKey = credentials.identifier;
    const cached = this.sessionCache.get(cacheKey);
    if (cached && cached.expiresAt > new Date(Date.now() + 5 * 60 * 1000)) {
      return cached.session;
    }

    // If we have session tokens, try to refresh them first
    if (credentials.accessJwt && credentials.refreshJwt && credentials.did) {
      try {
        // Try to refresh the session
        const refreshedSession = await this.refreshSession(
          credentials.refreshJwt,
          credentials.identifier
        );
        await this.persistSession(credentials, refreshedSession);
        return refreshedSession;
      } catch (refreshError) {
        logger.warn('Session refresh failed, will try app password:', refreshError);
        // Fall through to app password authentication
      }
    }

    // If we have session tokens but no refresh token, return as-is (may fail)
    if (credentials.accessJwt && credentials.did && !credentials.appPassword) {
      return {
        did: credentials.did,
        handle: credentials.identifier,
        accessJwt: credentials.accessJwt,
        refreshJwt: credentials.refreshJwt || '',
        active: true,
      };
    }

    // Create a new session with app password
    if (!credentials.appPassword) {
      throw new Error('BLUESKY_MISSING_APP_PASSWORD');
    }

    const newSession = await this.createSession(credentials.identifier, credentials.appPassword);
    await this.persistSession(credentials, newSession);
    return newSession;
  }

  /**
   * Save rotated tokens via the caller's callback. A failed save is logged but
   * does not fail the current request.
   */
  private async persistSession(credentials: BlueskyCredentials, session: BlueskySession): Promise<void> {
    if (!credentials.onSessionUpdate) {
      return;
    }
    try {
      await credentials.onSessionUpdate({ accessJwt: session.accessJwt, refreshJwt: session.refreshJwt });
    } catch (error) {
      logger.error('Failed to save refreshed Bluesky session:', error);
    }
  }

  /**
   * Make an authenticated API request
   */
  private async makeAuthenticatedRequest(
    session: BlueskySession,
    endpoint: string,
    options: RequestInit = {}
  ): Promise<any> {
    const url = endpoint.startsWith('http') ? endpoint : `${this.baseUrl}/${endpoint}`;

    const response = await fetch(url, {
      ...options,
      headers: {
        'Authorization': `Bearer ${session.accessJwt}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error(`Bluesky API error [${endpoint}]:`, response.status, errorText);

      if (response.status === 401) {
        throw new Error('BLUESKY_TOKEN_EXPIRED');
      } else if (response.status === 429) {
        throw new Error('BLUESKY_RATE_LIMITED');
      }

      throw new Error(`BLUESKY_API_ERROR: ${response.status}`);
    }

    return await response.json();
  }

  /**
   * Get authenticated user profile
   */
  async getMe(credentials: ChannelCredentials): Promise<ChannelUser> {
    const session = await this.getValidSession(credentials);

    const profile = await this.makeAuthenticatedRequest(
      session,
      `com.atproto.repo.describeRepo?repo=${session.did}`
    );

    // Also get detailed profile
    const detailedProfile = await this.makeAuthenticatedRequest(
      session,
      `app.bsky.actor.getProfile?actor=${session.did}`
    ) as BlueskyProfile;

    return {
      channelType: 'bluesky',
      channelUserId: session.did,
      handle: detailedProfile.handle,
      displayName: detailedProfile.displayName || detailedProfile.handle,
      avatarUrl: detailedProfile.avatar,
    };
  }

  /**
   * Get recent posts with metrics
   */
  async getRecentPosts(
    credentials: ChannelCredentials,
    since: Date,
    limit: number = 25
  ): Promise<ChannelPostWithMetrics[]> {
    const session = await this.getValidSession(credentials);

    const response = await this.makeAuthenticatedRequest(
      session,
      `app.bsky.feed.getAuthorFeed?actor=${session.did}&limit=${limit}`
    );

    const posts: ChannelPostWithMetrics[] = [];
    const sinceTime = since.getTime();

    for (const item of response.feed || []) {
      const post = item.post as BlueskyPost;
      const postDate = new Date(post.record.createdAt);

      // Skip posts older than since date
      if (postDate.getTime() < sinceTime) continue;

      // Skip reposts (we only want original posts)
      if (item.reason?.['$type'] === 'app.bsky.feed.defs#reasonRepost') continue;

      posts.push({
        id: post.uri,
        text: post.record.text,
        permalink: this.getPostUrl(post.author.handle, post.uri),
        timestamp: post.record.createdAt,
        isReply: !!post.record.reply,
        replyToId: post.record.reply?.parent?.uri,
        metrics: {
          likes: post.likeCount || 0,
          replies: post.replyCount || 0,
          reposts: post.repostCount || 0,
          quotes: post.quoteCount || 0,
        },
      });
    }

    return posts;
  }

  /**
   * Publish a text post
   */
  async publishText(
    credentials: ChannelCredentials,
    userId: string,
    text: string
  ): Promise<PublishResult> {
    const postText: string = (text || '').trim();
    if (!postText) {
      return { success: false, error: 'EMPTY_CONTENT' };
    }

    if (postText.length > 300) {
      return { success: false, error: 'POST_TOO_LONG' };
    }

    try {
      const session = await this.getValidSession(credentials);

      const record = {
        '$type': 'app.bsky.feed.post',
        text: postText,
        createdAt: new Date().toISOString(),
        // Facet byte offsets must be computed on the exact text that is posted
        facets: this.parseFacets(postText),
      };

      const response = await this.makeAuthenticatedRequest(
        session,
        'com.atproto.repo.createRecord',
        {
          method: 'POST',
          body: JSON.stringify({
            repo: session.did,
            collection: 'app.bsky.feed.post',
            record,
          }),
        }
      );

      const postUri = response.uri;
      const permalink = this.getPostUrl(session.handle, postUri);

      logger.info(`Published Bluesky post: ${postUri}`);

      return {
        success: true,
        postId: postUri,
        permalink,
      };
    } catch (error) {
      logger.error('Bluesky publish error:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'BLUESKY_PUBLISH_FAILED',
      };
    }
  }

  /**
   * Get post permalink
   */
  async getPermalink(
    credentials: ChannelCredentials,
    postId: string
  ): Promise<string | null> {
    try {
      const session = await this.getValidSession(credentials);
      return this.getPostUrl(session.handle, postId);
    } catch {
      return null;
    }
  }

  /**
   * Get metrics for a specific post
   */
  async getPostMetrics(
    credentials: ChannelCredentials,
    postId: string
  ): Promise<ChannelMetrics> {
    const session = await this.getValidSession(credentials);

    // Parse the AT URI to get the rkey
    const parts = postId.split('/');
    const rkey = parts[parts.length - 1];

    const response = await this.makeAuthenticatedRequest(
      session,
      `app.bsky.feed.getPostThread?uri=${encodeURIComponent(postId)}&depth=0`
    );

    const post = response.thread?.post as BlueskyPost;

    if (!post) {
      throw new Error('BLUESKY_POST_NOT_FOUND');
    }

    return {
      likes: post.likeCount || 0,
      replies: post.replyCount || 0,
      reposts: post.repostCount || 0,
      quotes: post.quoteCount || 0,
    };
  }

  /**
   * Get follower count
   */
  async getFollowersCount(
    credentials: ChannelCredentials,
    userId: string
  ): Promise<number> {
    const session = await this.getValidSession(credentials);

    const profile = await this.makeAuthenticatedRequest(
      session,
      `app.bsky.actor.getProfile?actor=${userId || session.did}`
    ) as BlueskyProfile;

    return profile.followersCount || 0;
  }

  /**
   * Validate credentials
   */
  async validateCredentials(credentials: ChannelCredentials): Promise<boolean> {
    try {
      await this.getMe(credentials);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Convert AT URI to web URL
   */
  private getPostUrl(handle: string, uri: string): string {
    // AT URI format: at://did:plc:xxx/app.bsky.feed.post/rkey
    const parts = uri.split('/');
    const rkey = parts[parts.length - 1];
    return `https://bsky.app/profile/${handle}/post/${rkey}`;
  }

  /**
   * Parse facets (links, mentions, hashtags) from text
   * This is required for rich text in Bluesky
   * Note: Mentions require async DID resolution, so we do it separately
   */
  private parseFacets(text: string): any[] | undefined {
    const facets: any[] = [];
    const encoder = new TextEncoder();

    // Parse URLs
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    let match;
    while ((match = urlRegex.exec(text)) !== null) {
      const url = match[1];
      const byteStart = encoder.encode(text.substring(0, match.index)).length;
      const byteEnd = byteStart + encoder.encode(url).length;

      facets.push({
        index: { byteStart, byteEnd },
        features: [{
          '$type': 'app.bsky.richtext.facet#link',
          uri: url,
        }],
      });
    }

    // Parse hashtags (#tag) - these don't need DID resolution
    const hashtagRegex = /#([a-zA-Z0-9_]+)/g;
    while ((match = hashtagRegex.exec(text)) !== null) {
      const tag = match[1];
      const byteStart = encoder.encode(text.substring(0, match.index)).length;
      const byteEnd = byteStart + encoder.encode(match[0]).length;

      facets.push({
        index: { byteStart, byteEnd },
        features: [{
          '$type': 'app.bsky.richtext.facet#tag',
          tag,
        }],
      });
    }

    // Note: Mentions (@handle) are NOT included here because they require
    // async DID resolution. Use parseFacetsWithMentions() for full support.

    return facets.length > 0 ? facets : undefined;
  }

  /**
   * Parse facets including mentions (async - resolves DIDs)
   */
  async parseFacetsWithMentions(text: string): Promise<any[] | undefined> {
    const facets = this.parseFacets(text) || [];
    const encoder = new TextEncoder();

    // Parse mentions (@handle) and resolve DIDs
    const mentionRegex = /@([a-zA-Z0-9._-]+)/g;
    let match;
    const mentionPromises: Promise<void>[] = [];

    while ((match = mentionRegex.exec(text)) !== null) {
      const handle = match[1];
      const byteStart = encoder.encode(text.substring(0, match.index)).length;
      const byteEnd = byteStart + encoder.encode(match[0]).length;

      // Resolve handle to DID asynchronously
      const mentionIndex = facets.length;
      facets.push({
        index: { byteStart, byteEnd },
        features: [{
          '$type': 'app.bsky.richtext.facet#mention',
          did: '', // Placeholder
        }],
      });

      mentionPromises.push(
        this.resolveHandle(handle)
          .then(did => {
            facets[mentionIndex].features[0].did = did;
          })
          .catch(err => {
            logger.warn(`Could not resolve handle @${handle}:`, err);
            // Remove invalid mention facet
            facets[mentionIndex] = null;
          })
      );
    }

    // Wait for all DID resolutions
    await Promise.all(mentionPromises);

    // Filter out null entries (failed resolutions)
    const validFacets = facets.filter(f => f !== null);
    return validFacets.length > 0 ? validFacets : undefined;
  }

  /**
   * Resolve a handle to a DID
   */
  async resolveHandle(handle: string): Promise<string> {
    const response = await fetch(
      `${this.baseUrl}/com.atproto.identity.resolveHandle?handle=${handle}`
    );

    if (!response.ok) {
      throw new Error('BLUESKY_HANDLE_NOT_FOUND');
    }

    const data = await response.json();
    return data.did;
  }

  /**
   * Delete a session (logout)
   */
  async deleteSession(refreshJwt: string): Promise<void> {
    await fetch(`${this.baseUrl}/com.atproto.server.deleteSession`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${refreshJwt}`,
      },
    });
  }

  /**
   * Upload a blob (image) to Bluesky
   * @param session - Active session with accessJwt
   * @param imageUrl - URL of the image to upload
   * @returns Blob reference for embedding in posts
   */
  private async uploadBlob(
    session: BlueskySession,
    imageUrl: string
  ): Promise<{ blob: any; aspectRatio?: { width: number; height: number } }> {
    // Download the image first
    const imageResponse = await fetch(imageUrl);
    if (!imageResponse.ok) {
      throw new Error(`BLUESKY_IMAGE_DOWNLOAD_FAILED: ${imageResponse.status}`);
    }

    const contentType = imageResponse.headers.get('content-type') || 'image/jpeg';
    const arrayBuffer = await imageResponse.arrayBuffer();
    const imageBuffer = Buffer.from(arrayBuffer);

    // Bluesky has a 1MB limit for images
    if (imageBuffer.length > 1000000) {
      throw new Error('BLUESKY_IMAGE_TOO_LARGE');
    }

    // Upload to Bluesky
    const uploadResponse = await fetch(`${this.baseUrl}/com.atproto.repo.uploadBlob`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${session.accessJwt}`,
        'Content-Type': contentType,
      },
      body: imageBuffer,
    });

    if (!uploadResponse.ok) {
      const errorText = await uploadResponse.text();
      logger.error('Bluesky uploadBlob failed:', uploadResponse.status, errorText);
      throw new Error(`BLUESKY_BLOB_UPLOAD_FAILED: ${uploadResponse.status}`);
    }

    const result = await uploadResponse.json();
    logger.info('Bluesky blob uploaded:', result.blob?.ref);

    return { blob: result.blob };
  }

  /**
   * Publish a post with images
   * @param credentials - Bluesky credentials
   * @param userId - User DID
   * @param text - Post text (can be empty for image-only posts)
   * @param imageUrls - Array of image URLs to attach
   * @returns PublishResult
   */
  async publishWithImages(
    credentials: ChannelCredentials,
    userId: string,
    text: string,
    imageUrls: string[]
  ): Promise<PublishResult> {
    // Bluesky allows up to 4 images per post
    if (imageUrls.length > 4) {
      return { success: false, error: 'BLUESKY_MAX_4_IMAGES' };
    }

    if (text && text.length > 300) {
      return { success: false, error: 'POST_TOO_LONG' };
    }

    const postText: string = (text || '').trim();

    try {
      const session = await this.getValidSession(credentials);

      // Upload all images
      const uploadedImages: Array<{ alt: string; image: any; aspectRatio?: { width: number; height: number } }> = [];
      for (const imageUrl of imageUrls) {
        const { blob, aspectRatio } = await this.uploadBlob(session, imageUrl);
        uploadedImages.push({
          alt: '', // Alt text (can be enhanced later)
          image: blob,
          aspectRatio,
        });
      }

      // Create the post record with images embed
      const record: any = {
        '$type': 'app.bsky.feed.post',
        text: postText,
        createdAt: new Date().toISOString(),
      };

      // Add facets if there's text (offsets computed on the posted, trimmed text)
      if (postText) {
        const facets = this.parseFacets(postText);
        if (facets) {
          record.facets = facets;
        }
      }

      // Add images embed
      record.embed = {
        '$type': 'app.bsky.embed.images',
        images: uploadedImages,
      };

      const response = await this.makeAuthenticatedRequest(
        session,
        'com.atproto.repo.createRecord',
        {
          method: 'POST',
          body: JSON.stringify({
            repo: session.did,
            collection: 'app.bsky.feed.post',
            record,
          }),
        }
      );

      const postUri = response.uri;
      const permalink = this.getPostUrl(session.handle, postUri);

      logger.info(`Published Bluesky post with ${imageUrls.length} images: ${postUri}`);

      return {
        success: true,
        postId: postUri,
        permalink,
      };
    } catch (error) {
      logger.error('Bluesky publish with images error:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'BLUESKY_PUBLISH_FAILED',
      };
    }
  }
}

// Export singleton instance
export const blueskyClient = new BlueskyClient();
