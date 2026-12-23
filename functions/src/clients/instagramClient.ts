/**
 * Instagram API Client
 *
 * Implements the Instagram Graph API and Instagram Platform API for publishing.
 * Supports Business and Creator accounts only (personal accounts deprecated Dec 2024).
 *
 * API Documentation:
 * - Instagram Platform API: https://developers.facebook.com/docs/instagram-platform
 * - Content Publishing: https://developers.facebook.com/docs/instagram-platform/content-publishing
 * - Graph API: https://developers.facebook.com/docs/instagram-api
 */

import {
  InstagramUser,
  InstagramPost,
  InstagramPostWithMetrics,
  InstagramPostMetrics,
  MediaContainer,
  MediaContainerStatus,
  InstagramLongLivedToken,
  INSTAGRAM_MEDIA_REQUIREMENTS,
} from '../types/instagram';

import {
  IChannelClient,
  ChannelType,
  ChannelUser,
  ChannelPostWithMetrics,
  ChannelMetrics,
  ChannelCredentials,
  PublishResult,
  isOAuthCredentials,
} from '../types/channel';
import logger from '../utils/logger';
import { isPrivateIpAddress } from '../utils/privateAddress';

export { isPrivateIpAddress };


export class InstagramAPIClient implements IChannelClient {
  readonly channelType: ChannelType = 'instagram';
  private readonly baseUrl = 'https://graph.instagram.com';
  // For Instagram Direct Login, use graph.instagram.com (not graph.facebook.com)
  private readonly graphBaseUrl = 'https://graph.instagram.com';

  // Track active polling operations for cleanup
  private activePollers: Map<string, AbortController> = new Map();

  /**
   * Validate caption against Instagram requirements
   */
  validateCaption(caption: string): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (caption.length > INSTAGRAM_MEDIA_REQUIREMENTS.caption.maxLength) {
      errors.push(`Caption exceeds ${INSTAGRAM_MEDIA_REQUIREMENTS.caption.maxLength} characters (${caption.length})`);
    }

    // Count hashtags
    const hashtagCount = (caption.match(/#\w+/g) || []).length;
    if (hashtagCount > INSTAGRAM_MEDIA_REQUIREMENTS.caption.maxHashtags) {
      errors.push(`Too many hashtags: ${hashtagCount} (max ${INSTAGRAM_MEDIA_REQUIREMENTS.caption.maxHashtags})`);
    }

    // Count mentions
    const mentionCount = (caption.match(/@\w+/g) || []).length;
    if (mentionCount > INSTAGRAM_MEDIA_REQUIREMENTS.caption.maxMentions) {
      errors.push(`Too many mentions: ${mentionCount} (max ${INSTAGRAM_MEDIA_REQUIREMENTS.caption.maxMentions})`);
    }

    return { valid: errors.length === 0, errors };
  }

  /**
   * Validate media URL format
   */
  validateMediaUrl(url: string): { valid: boolean; error?: string } {
    if (!url || typeof url !== 'string') {
      return { valid: false, error: 'Media URL is required' };
    }

    // Check for valid URL format
    try {
      const parsed = new URL(url);
      // Only allow https for security
      if (parsed.protocol !== 'https:') {
        return { valid: false, error: 'Media URL must use HTTPS' };
      }
      // Block private/internal IPs (SSRF protection)
      const hostname = parsed.hostname.toLowerCase();
      if (hostname === 'localhost' ||
          isPrivateIpAddress(hostname) ||
          hostname.includes('internal') ||
          hostname.includes('local')) {
        return { valid: false, error: 'Invalid media URL: private addresses not allowed' };
      }
    } catch {
      return { valid: false, error: 'Invalid media URL format' };
    }

    return { valid: true };
  }

  /**
   * Validate carousel items
   */
  validateCarouselItems(items: Array<{ url: string; type: 'IMAGE' | 'VIDEO' }>): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!Array.isArray(items)) {
      return { valid: false, errors: ['Media items must be an array'] };
    }

    if (items.length < INSTAGRAM_MEDIA_REQUIREMENTS.carousel.minItems) {
      errors.push(`Carousel requires at least ${INSTAGRAM_MEDIA_REQUIREMENTS.carousel.minItems} items`);
    }

    if (items.length > INSTAGRAM_MEDIA_REQUIREMENTS.carousel.maxItems) {
      errors.push(`Carousel allows maximum ${INSTAGRAM_MEDIA_REQUIREMENTS.carousel.maxItems} items`);
    }

    // Validate each item
    items.forEach((item, index) => {
      if (!item.url) {
        errors.push(`Item ${index + 1}: URL is required`);
      } else {
        const urlValidation = this.validateMediaUrl(item.url);
        if (!urlValidation.valid) {
          errors.push(`Item ${index + 1}: ${urlValidation.error}`);
        }
      }

      if (!item.type || !['IMAGE', 'VIDEO'].includes(item.type)) {
        errors.push(`Item ${index + 1}: type must be 'IMAGE' or 'VIDEO'`);
      }
    });

    return { valid: errors.length === 0, errors };
  }

  /**
   * Cleanup resources when polling is cancelled or times out
   */
  cancelPolling(containerId: string): void {
    const controller = this.activePollers.get(containerId);
    if (controller) {
      controller.abort();
      this.activePollers.delete(containerId);
    }
  }

  /**
   * Cleanup all active pollers
   */
  cleanup(): void {
    for (const [containerId, controller] of this.activePollers) {
      controller.abort();
    }
    this.activePollers.clear();
  }

  /**
   * Get authenticated user profile
   */
  async getMe(credentials: ChannelCredentials): Promise<ChannelUser> {
    if (!isOAuthCredentials(credentials)) {
      throw new Error('Instagram requires OAuth credentials');
    }

    const user = await this.getUserProfile(credentials.accessToken);

    return {
      channelType: 'instagram',
      channelUserId: user.instagramUserId,
      handle: user.username,
      displayName: user.name || user.username,
      avatarUrl: user.profilePictureUrl,
    };
  }

  /**
   * Exchange Instagram authorization code for access token
   * Uses Instagram Direct Login (Platform API) - no Facebook Page required
   * Launched July 2024 for Business and Creator accounts
   */
  async exchangeCodeForToken(
    code: string,
    redirectUri: string,
    clientId: string,
    clientSecret: string
  ): Promise<{ accessToken: string; userId: string; expiresIn: number }> {
    logger.info('InstagramClient.exchangeCodeForToken: Exchanging Instagram code for token (Direct Login)');

    // Step 1: Exchange code for short-lived access token via Instagram API
    const tokenUrl = 'https://api.instagram.com/oauth/access_token';

    const formData = new URLSearchParams();
    formData.append('client_id', clientId);
    formData.append('client_secret', clientSecret);
    formData.append('grant_type', 'authorization_code');
    formData.append('redirect_uri', redirectUri);
    formData.append('code', code);

    const response = await fetch(tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formData,
    });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error('Instagram token exchange failed:', response.status, errorText);
      throw new Error(`INSTAGRAM_TOKEN_EXCHANGE_FAILED: ${errorText}`);
    }

    const data = await response.json();

    if (!data.access_token || !data.user_id) {
      logger.error('Instagram token response missing fields:', data);
      throw new Error('INSTAGRAM_INVALID_TOKEN_RESPONSE');
    }

    logger.info('InstagramClient.exchangeCodeForToken: Got short-lived Instagram token, user_id:', data.user_id);

    // Step 2: Exchange short-lived token for long-lived token (~60 days)
    const longLivedToken = await this.getLongLivedToken(data.access_token, clientId, clientSecret);

    return {
      accessToken: longLivedToken.accessToken,
      userId: data.user_id.toString(),
      expiresIn: longLivedToken.expiresIn,
    };
  }

  /**
   * Exchange short-lived Instagram token for long-lived token (~60 days)
   * Uses Instagram Graph API endpoint for token exchange
   */
  async getLongLivedToken(
    shortLivedToken: string,
    clientId: string,
    clientSecret: string
  ): Promise<{ accessToken: string; expiresIn: number }> {
    logger.info('InstagramClient.getLongLivedToken: Exchanging for long-lived Instagram token');

    const url = new URL('https://graph.instagram.com/access_token');
    url.searchParams.set('grant_type', 'ig_exchange_token');
    url.searchParams.set('client_secret', clientSecret);
    url.searchParams.set('access_token', shortLivedToken);

    const response = await fetch(url.toString(), { method: 'GET' });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error('Instagram long-lived token exchange failed:', response.status, errorText);
      throw new Error(`INSTAGRAM_LONG_LIVED_TOKEN_FAILED: ${errorText}`);
    }

    const data = await response.json();

    if (!data.access_token) {
      throw new Error('INSTAGRAM_INVALID_LONG_LIVED_TOKEN_RESPONSE');
    }

    logger.info('InstagramClient.getLongLivedToken: Got long-lived token, expires in:', data.expires_in);

    return {
      accessToken: data.access_token,
      expiresIn: data.expires_in || 60 * 24 * 60 * 60, // Default 60 days
    };
  }

  /**
   * Get Facebook Pages the user manages (needed to find linked Instagram accounts)
   */
  async getFacebookPages(userAccessToken: string): Promise<Array<{
    id: string;
    name: string;
    accessToken: string;
    category: string;
  }>> {
    logger.info('InstagramClient.getFacebookPages: Fetching user pages');

    const url = `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token,category&access_token=${userAccessToken}`;
    const response = await fetch(url);

    if (!response.ok) {
      const errorText = await response.text();
      logger.error('Failed to get Facebook pages:', response.status, errorText);
      throw new Error(`FACEBOOK_GET_PAGES_FAILED: ${errorText}`);
    }

    const data = await response.json();
    const pages = data.data || [];

    logger.info(`InstagramClient.getFacebookPages: Found ${pages.length} pages`);

    return pages.map((page: any) => ({
      id: page.id,
      name: page.name,
      accessToken: page.access_token,
      category: page.category || 'Unknown',
    }));
  }

  /**
   * Get Instagram Business Account linked to a Facebook Page
   */
  async getInstagramAccountForPage(pageId: string, pageAccessToken: string): Promise<{
    instagramUserId: string;
    username: string;
    name: string | null;
    profilePictureUrl: string | null;
    followersCount: number;
    accountType: string;
  } | null> {
    logger.info(`InstagramClient.getInstagramAccountForPage: Getting Instagram account for page ${pageId}`);

    // Get the Instagram Business Account ID linked to this page
    const url = `https://graph.facebook.com/v21.0/${pageId}?fields=instagram_business_account{id,username,name,profile_picture_url,followers_count}&access_token=${pageAccessToken}`;
    const response = await fetch(url);

    if (!response.ok) {
      const errorText = await response.text();
      logger.error('Failed to get Instagram account for page:', response.status, errorText);
      // Not all pages have Instagram accounts - return null instead of throwing
      return null;
    }

    const data = await response.json();

    if (!data.instagram_business_account) {
      logger.info(`Page ${pageId} has no linked Instagram account`);
      return null;
    }

    const igAccount = data.instagram_business_account;
    logger.info(`InstagramClient.getInstagramAccountForPage: Found Instagram account @${igAccount.username}`);

    return {
      instagramUserId: igAccount.id,
      username: igAccount.username,
      name: igAccount.name || null,
      profilePictureUrl: igAccount.profile_picture_url || null,
      followersCount: igAccount.followers_count || 0,
      accountType: 'BUSINESS', // If linked to a Page, it's always a Business account
    };
  }

  /**
   * Get all Instagram Business Accounts accessible by the user
   * Returns Instagram accounts with their associated Page Access Tokens
   */
  async getAccessibleInstagramAccounts(userAccessToken: string): Promise<Array<{
    instagramUserId: string;
    username: string;
    name: string | null;
    profilePictureUrl: string | null;
    followersCount: number;
    accountType: string;
    pageId: string;
    pageName: string;
    pageAccessToken: string;
  }>> {
    logger.info('InstagramClient.getAccessibleInstagramAccounts: Getting all accessible Instagram accounts');

    const pages = await this.getFacebookPages(userAccessToken);
    const instagramAccounts: Array<{
      instagramUserId: string;
      username: string;
      name: string | null;
      profilePictureUrl: string | null;
      followersCount: number;
      accountType: string;
      pageId: string;
      pageName: string;
      pageAccessToken: string;
    }> = [];

    for (const page of pages) {
      const igAccount = await this.getInstagramAccountForPage(page.id, page.accessToken);
      if (igAccount) {
        instagramAccounts.push({
          ...igAccount,
          pageId: page.id,
          pageName: page.name,
          pageAccessToken: page.accessToken, // This is the token we need for publishing!
        });
      }
    }

    logger.info(`InstagramClient.getAccessibleInstagramAccounts: Found ${instagramAccounts.length} Instagram accounts`);
    return instagramAccounts;
  }

  /**
   * Get user profile from Instagram API
   */
  async getUserProfile(accessToken: string): Promise<InstagramUser> {
    logger.info('InstagramClient.getUserProfile: Fetching profile');

    if (!accessToken) {
      throw new Error('INSTAGRAM_MISSING_TOKEN');
    }

    const response = await this.makeRequest(
      `/me?fields=id,username,name,profile_picture_url,account_type,followers_count,follows_count,media_count,biography,website`,
      accessToken
    );

    if (!response.id || !response.username) {
      throw new Error('INSTAGRAM_INVALID_USER_RESPONSE');
    }

    return {
      instagramUserId: response.id,
      username: response.username,
      name: response.name,
      profilePictureUrl: response.profile_picture_url,
      accountType: response.account_type || 'BUSINESS',
      followersCount: response.followers_count,
      followsCount: response.follows_count,
      mediaCount: response.media_count,
      biography: response.biography,
      website: response.website,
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
    if (!isOAuthCredentials(credentials)) {
      throw new Error('Instagram requires OAuth credentials');
    }

    const response = await this.makeRequest(
      `/me/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,username,children{id,media_type,media_url}&limit=${limit}`,
      credentials.accessToken
    );

    const posts: ChannelPostWithMetrics[] = [];
    const sinceTime = since.getTime();

    for (const item of response.data || []) {
      const postDate = new Date(item.timestamp);

      // Filter by date
      if (postDate.getTime() < sinceTime) continue;

      const post: ChannelPostWithMetrics = {
        id: item.id,
        text: item.caption,
        permalink: item.permalink,
        timestamp: item.timestamp,
        mediaType: item.media_type,
        mediaUrl: item.media_url,
        thumbnailUrl: item.thumbnail_url,
      };

      // Get insights for this post if available
      try {
        const insights = await this.getPostInsights(credentials.accessToken, item.id, item.media_type);
        post.metrics = insights;
      } catch (error) {
        logger.warn(`Insights not available for Instagram post ${item.id}:`, error);
        post.metrics = {
          likes: 0,
          replies: 0,
          impressions: 0,
        };
      }

      posts.push(post);
    }

    return posts;
  }

  /**
   * Get insights/metrics for a specific post
   * Valid metrics: impressions, shares, comments, plays, likes, saved, replies,
   *                total_interactions, navigation, follows, profile_visits, profile_activity, reach
   */
  async getPostInsights(
    accessToken: string,
    postId: string,
    mediaType?: string
  ): Promise<ChannelMetrics> {
    // Different metrics available based on media type
    // For images/carousels: likes, comments, shares, saved, impressions, reach
    // For videos/reels: plays, likes, comments, shares, saved, impressions, reach
    let metrics = 'impressions,reach,likes,comments,shares,saved';
    if (mediaType === 'VIDEO' || mediaType === 'REELS') {
      metrics = 'impressions,reach,plays,likes,comments,shares,saved';
    }

    try {
      const response = await this.makeRequest(
        `/${postId}/insights?metric=${metrics}`,
        accessToken
      );

      const result: ChannelMetrics = {
        likes: 0,
        replies: 0,
        impressions: 0,
        views: 0,
      };

      for (const insight of response.data || []) {
        switch (insight.name) {
          case 'impressions':
            result.impressions = insight.values?.[0]?.value || 0;
            break;
          case 'reach':
            result.views = insight.values?.[0]?.value || 0;
            break;
          case 'likes':
            result.likes = insight.values?.[0]?.value || 0;
            break;
          case 'comments':
            result.replies = insight.values?.[0]?.value || 0;
            break;
          case 'shares':
            result.reposts = insight.values?.[0]?.value || 0;
            break;
          case 'plays':
            // For videos, plays can be used as views if reach is not available
            if (!result.views) {
              result.views = insight.values?.[0]?.value || 0;
            }
            break;
          case 'saved':
            // Track saves as a separate metric (stored in views if videos)
            break;
        }
      }

      return result;
    } catch (error) {
      const errorStr = String(error);
      if (errorStr.includes('does not have permission') || errorStr.includes('OAuthException')) {
        logger.warn(`Insights permission denied for post ${postId}`);
        throw new Error('INSTAGRAM_INSIGHTS_PERMISSION_DENIED');
      }
      throw error;
    }
  }

  /**
   * Publish a text post (Instagram requires media, so this will fail)
   */
  async publishText(
    credentials: ChannelCredentials,
    userId: string,
    text: string
  ): Promise<PublishResult> {
    // Instagram requires media for all posts
    return {
      success: false,
      error: 'Instagram requires media (image or video) for all posts',
    };
  }

  /**
   * Create a media container for a single image
   */
  async createImageContainer(
    accessToken: string,
    instagramUserId: string,
    imageUrl: string,
    caption: string = '',
    isCarouselItem: boolean = false
  ): Promise<string> {
    // Validate image URL
    const urlValidation = this.validateMediaUrl(imageUrl);
    if (!urlValidation.valid) {
      throw new Error(`INSTAGRAM_INVALID_IMAGE_URL: ${urlValidation.error}`);
    }

    // Validate caption if provided
    if (caption && !isCarouselItem) {
      const captionValidation = this.validateCaption(caption);
      if (!captionValidation.valid) {
        throw new Error(`INSTAGRAM_INVALID_CAPTION: ${captionValidation.errors.join(', ')}`);
      }
    }

    const url = `${this.graphBaseUrl}/${instagramUserId}/media`;
    const body = new URLSearchParams({
      image_url: imageUrl,
    });

    if (caption && !isCarouselItem) {
      body.append('caption', caption);
    }

    if (isCarouselItem) {
      body.append('is_carousel_item', 'true');
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Bearer ${accessToken}`,
      },
      body,
    });

    if (!res.ok) {
      const err = await res.text();
      logger.error('Instagram create image container error:', res.status, res.statusText, err);
      throw new Error(`INSTAGRAM_CREATE_IMAGE_FAILED:${res.status}`);
    }

    const data = await res.json();
    if (!data?.id) {
      throw new Error('INSTAGRAM_CREATE_IMAGE_NO_ID');
    }

    logger.info('Instagram image container created:', data.id);
    return data.id as string;
  }

  /**
   * Create a media container for a video
   */
  async createVideoContainer(
    accessToken: string,
    instagramUserId: string,
    videoUrl: string,
    caption: string = '',
    isCarouselItem: boolean = false,
    isReels: boolean = false,
    coverUrl?: string
  ): Promise<string> {
    // Validate video URL
    const urlValidation = this.validateMediaUrl(videoUrl);
    if (!urlValidation.valid) {
      throw new Error(`INSTAGRAM_INVALID_VIDEO_URL: ${urlValidation.error}`);
    }

    // Validate caption if provided
    if (caption && !isCarouselItem) {
      const captionValidation = this.validateCaption(caption);
      if (!captionValidation.valid) {
        throw new Error(`INSTAGRAM_INVALID_CAPTION: ${captionValidation.errors.join(', ')}`);
      }
    }

    const url = `${this.graphBaseUrl}/${instagramUserId}/media`;
    const body = new URLSearchParams({
      video_url: videoUrl,
      media_type: isReels ? 'REELS' : 'VIDEO',
    });

    if (caption && !isCarouselItem) {
      body.append('caption', caption);
    }

    if (isCarouselItem) {
      body.append('is_carousel_item', 'true');
    }

    if (coverUrl) {
      body.append('cover_url', coverUrl);
    }

    if (isReels) {
      body.append('share_to_feed', 'true');
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Bearer ${accessToken}`,
      },
      body,
    });

    if (!res.ok) {
      const err = await res.text();
      logger.error('Instagram create video container error:', res.status, res.statusText, err);
      throw new Error(`INSTAGRAM_CREATE_VIDEO_FAILED:${res.status}`);
    }

    const data = await res.json();
    if (!data?.id) {
      throw new Error('INSTAGRAM_CREATE_VIDEO_NO_ID');
    }

    logger.info('Instagram video container created:', data.id);
    return data.id as string;
  }

  /**
   * Create a carousel container
   */
  async createCarouselContainer(
    accessToken: string,
    instagramUserId: string,
    childContainerIds: string[],
    caption: string = ''
  ): Promise<string> {
    if (!childContainerIds?.length || childContainerIds.length < 2) {
      throw new Error('INSTAGRAM_CAROUSEL_MIN_2_ITEMS');
    }

    if (childContainerIds.length > 10) {
      throw new Error('INSTAGRAM_CAROUSEL_MAX_10_ITEMS');
    }

    // Validate caption if provided
    if (caption) {
      const captionValidation = this.validateCaption(caption);
      if (!captionValidation.valid) {
        throw new Error(`INSTAGRAM_INVALID_CAPTION: ${captionValidation.errors.join(', ')}`);
      }
    }

    const url = `${this.graphBaseUrl}/${instagramUserId}/media`;
    const body = new URLSearchParams({
      media_type: 'CAROUSEL',
      children: childContainerIds.join(','),
    });

    if (caption) {
      body.append('caption', caption);
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Bearer ${accessToken}`,
      },
      body,
    });

    if (!res.ok) {
      const err = await res.text();
      logger.error('Instagram create carousel container error:', res.status, res.statusText, err);
      throw new Error(`INSTAGRAM_CREATE_CAROUSEL_FAILED:${res.status}`);
    }

    const data = await res.json();
    if (!data?.id) {
      throw new Error('INSTAGRAM_CREATE_CAROUSEL_NO_ID');
    }

    logger.info('Instagram carousel container created:', data.id);
    return data.id as string;
  }

  /**
   * Check container status (for video processing)
   */
  async getContainerStatus(
    accessToken: string,
    containerId: string
  ): Promise<MediaContainer> {
    const response = await this.makeRequest(
      `/${containerId}?fields=status,status_code`,
      accessToken
    );

    return {
      id: containerId,
      status: response.status as MediaContainerStatus,
      statusCode: response.status_code,
    };
  }

  /**
   * Wait for container to be ready (polling for video processing)
   * Uses AbortController to allow cancellation and prevent memory leaks
   */
  async waitForContainerReady(
    accessToken: string,
    containerId: string,
    maxWaitMs: number = 60000,
    pollIntervalMs: number = 3000
  ): Promise<MediaContainer> {
    const startTime = Date.now();
    const abortController = new AbortController();

    // Track this poller for cleanup
    this.activePollers.set(containerId, abortController);

    try {
      while (Date.now() - startTime < maxWaitMs) {
        // Check if polling was cancelled
        if (abortController.signal.aborted) {
          throw new Error('INSTAGRAM_POLLING_CANCELLED');
        }

        const container = await this.getContainerStatus(accessToken, containerId);

        if (container.status === 'FINISHED') {
          return container;
        }

        if (container.status === 'ERROR' || container.status === 'EXPIRED') {
          throw new Error(`INSTAGRAM_CONTAINER_${container.status}: ${container.statusCode || 'Unknown error'}`);
        }

        // Still processing, wait and retry with cancellation support
        await new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(resolve, pollIntervalMs);
          abortController.signal.addEventListener('abort', () => {
            clearTimeout(timeout);
            reject(new Error('INSTAGRAM_POLLING_CANCELLED'));
          }, { once: true });
        });
      }

      throw new Error('INSTAGRAM_CONTAINER_TIMEOUT');
    } finally {
      // Always cleanup the poller from tracking
      this.activePollers.delete(containerId);
    }
  }

  /**
   * Publish a container to make it live
   */
  async publishContainer(
    accessToken: string,
    instagramUserId: string,
    containerId: string
  ): Promise<string> {
    const url = `${this.graphBaseUrl}/${instagramUserId}/media_publish`;
    const body = new URLSearchParams({
      creation_id: containerId,
    });

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Bearer ${accessToken}`,
      },
      body,
    });

    if (!res.ok) {
      const err = await res.text();
      logger.error('Instagram publish error:', res.status, res.statusText, err);

      // Parse error for better messaging
      try {
        const errorJson = JSON.parse(err);
        if (errorJson.error) {
          logger.error('Instagram API Error:', errorJson.error);
        }
      } catch {
        // Not JSON
      }

      throw new Error(`INSTAGRAM_PUBLISH_FAILED:${res.status}`);
    }

    const data = await res.json();
    if (!data?.id) {
      throw new Error('INSTAGRAM_PUBLISH_NO_ID');
    }

    logger.info('Instagram post published:', data.id);
    return data.id as string;
  }

  /**
   * Publish a single image post
   */
  async publishImage(
    accessToken: string,
    instagramUserId: string,
    imageUrl: string,
    caption: string = ''
  ): Promise<PublishResult> {
    try {
      // Step 1: Create image container
      const containerId = await this.createImageContainer(
        accessToken,
        instagramUserId,
        imageUrl,
        caption
      );

      // Step 2: Wait a moment for container to be ready
      await new Promise(resolve => setTimeout(resolve, 1000));

      // Step 3: Publish
      const postId = await this.publishContainer(accessToken, instagramUserId, containerId);

      // Step 4: Get permalink
      const permalink = await this.getPermalinkById(accessToken, postId);

      return {
        success: true,
        postId,
        permalink: permalink || undefined,
      };
    } catch (error) {
      logger.error('Instagram publishImage error:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'INSTAGRAM_PUBLISH_FAILED',
      };
    }
  }

  /**
   * Publish a video post
   */
  async publishVideo(
    accessToken: string,
    instagramUserId: string,
    videoUrl: string,
    caption: string = '',
    isReels: boolean = false,
    coverUrl?: string
  ): Promise<PublishResult> {
    try {
      // Step 1: Create video container
      const containerId = await this.createVideoContainer(
        accessToken,
        instagramUserId,
        videoUrl,
        caption,
        false,
        isReels,
        coverUrl
      );

      // Step 2: Wait for video processing
      logger.info('Waiting for Instagram video processing...');
      await this.waitForContainerReady(accessToken, containerId, 120000); // 2 min timeout

      // Step 3: Publish
      const postId = await this.publishContainer(accessToken, instagramUserId, containerId);

      // Step 4: Get permalink
      const permalink = await this.getPermalinkById(accessToken, postId);

      return {
        success: true,
        postId,
        permalink: permalink || undefined,
      };
    } catch (error) {
      logger.error('Instagram publishVideo error:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'INSTAGRAM_PUBLISH_FAILED',
      };
    }
  }

  /**
   * Publish a carousel post
   * Video processing is parallelized for better performance
   */
  async publishCarousel(
    accessToken: string,
    instagramUserId: string,
    mediaItems: Array<{ url: string; type: 'IMAGE' | 'VIDEO' }>,
    caption: string = ''
  ): Promise<PublishResult> {
    try {
      // Validate carousel items
      const validation = this.validateCarouselItems(mediaItems);
      if (!validation.valid) {
        return { success: false, error: validation.errors.join('; ') };
      }

      // Validate caption if provided
      if (caption) {
        const captionValidation = this.validateCaption(caption);
        if (!captionValidation.valid) {
          return { success: false, error: captionValidation.errors.join('; ') };
        }
      }

      logger.info(`Publishing carousel with ${mediaItems.length} items...`);

      // Step 1: Create all child containers in parallel
      // Separate images and videos for different processing
      const containerPromises = mediaItems.map(async (item, index) => {
        let containerId: string;

        if (item.type === 'VIDEO') {
          logger.info(`Creating video container for item ${index + 1}...`);
          containerId = await this.createVideoContainer(
            accessToken,
            instagramUserId,
            item.url,
            '',
            true // isCarouselItem
          );

          // Wait for video processing (each video processes independently)
          logger.info(`Waiting for video ${index + 1} processing...`);
          await this.waitForContainerReady(accessToken, containerId, 180000); // 3 min for videos
        } else {
          logger.info(`Creating image container for item ${index + 1}...`);
          containerId = await this.createImageContainer(
            accessToken,
            instagramUserId,
            item.url,
            '',
            true // isCarouselItem
          );

          // Wait for image container to be ready (shorter timeout than video)
          logger.info(`Waiting for image ${index + 1} processing...`);
          await this.waitForContainerReady(accessToken, containerId, 30000); // 30s for images
        }

        return { index, containerId };
      });

      // Wait for all containers to be created (parallel processing)
      const containerResults = await Promise.all(containerPromises);

      // Sort by original index to maintain order
      containerResults.sort((a, b) => a.index - b.index);
      const childContainerIds = containerResults.map(r => r.containerId);

      logger.info(`All ${childContainerIds.length} containers created, creating carousel...`);

      // Step 2: Create carousel container
      const carouselContainerId = await this.createCarouselContainer(
        accessToken,
        instagramUserId,
        childContainerIds,
        caption
      );

      // Step 3: Wait for carousel container to be ready
      logger.info('Waiting for carousel container to be ready...');
      await this.waitForContainerReady(accessToken, carouselContainerId, 60000); // 1 min for carousel

      // Step 4: Publish
      const postId = await this.publishContainer(accessToken, instagramUserId, carouselContainerId);

      // Step 5: Get permalink
      const permalink = await this.getPermalinkById(accessToken, postId);

      logger.info(`Carousel published successfully: ${postId}`);

      return {
        success: true,
        postId,
        permalink: permalink || undefined,
      };
    } catch (error) {
      logger.error('Instagram publishCarousel error:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'INSTAGRAM_PUBLISH_FAILED',
      };
    }
  }

  /**
   * Get permalink for a post
   */
  async getPermalinkById(accessToken: string, postId: string): Promise<string | null> {
    try {
      const response = await this.makeRequest(
        `/${postId}?fields=permalink`,
        accessToken
      );
      return response?.permalink || null;
    } catch (error) {
      logger.warn('Failed to get Instagram permalink:', error);
      return null;
    }
  }

  /**
   * Get post permalink (IChannelClient interface)
   */
  async getPermalink(
    credentials: ChannelCredentials,
    postId: string
  ): Promise<string | null> {
    if (!isOAuthCredentials(credentials)) {
      throw new Error('Instagram requires OAuth credentials');
    }
    return this.getPermalinkById(credentials.accessToken, postId);
  }

  /**
   * Get post metrics (IChannelClient interface)
   */
  async getPostMetrics(
    credentials: ChannelCredentials,
    postId: string
  ): Promise<ChannelMetrics> {
    if (!isOAuthCredentials(credentials)) {
      throw new Error('Instagram requires OAuth credentials');
    }
    return this.getPostInsights(credentials.accessToken, postId);
  }

  /**
   * Get follower count
   */
  async getFollowersCount(
    credentials: ChannelCredentials,
    userId: string
  ): Promise<number> {
    if (!isOAuthCredentials(credentials)) {
      throw new Error('Instagram requires OAuth credentials');
    }

    try {
      const response = await this.makeRequest(
        `/${userId}?fields=followers_count`,
        credentials.accessToken
      );
      return response.followers_count || 0;
    } catch (error) {
      logger.error('Failed to get Instagram followers count:', error);
      throw error;
    }
  }

  /**
   * Validate credentials
   */
  async validateCredentials(credentials: ChannelCredentials): Promise<boolean> {
    if (!isOAuthCredentials(credentials)) {
      return false;
    }

    try {
      await this.getMe(credentials);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Exchange short-lived token for long-lived token
   */
  async exchangeForLongLivedToken(
    shortLivedToken: string,
    clientSecret: string
  ): Promise<InstagramLongLivedToken> {
    const url = `${this.baseUrl}/access_token`;
    const params = new URLSearchParams({
      grant_type: 'ig_exchange_token',
      client_secret: clientSecret,
      access_token: shortLivedToken,
    });

    const response = await fetch(`${url}?${params.toString()}`, {
      method: 'GET',
    });

    if (!response.ok) {
      const err = await response.text();
      logger.error('Instagram token exchange error:', response.status, err);
      throw new Error(`INSTAGRAM_TOKEN_EXCHANGE_FAILED:${response.status}`);
    }

    const data = await response.json();
    return {
      access_token: data.access_token,
      token_type: data.token_type,
      expires_in: data.expires_in,
    };
  }

  /**
   * Refresh a long-lived Instagram access token
   * Instagram long-lived tokens can be refreshed using the ig_refresh_token grant type
   * Tokens must be refreshed before they expire (valid for 60 days, can refresh after 24 hours)
   */
  async refreshLongLivedToken(
    accessToken: string
  ): Promise<InstagramLongLivedToken> {
    logger.info('InstagramClient.refreshLongLivedToken: Refreshing Instagram token');

    // Use Instagram's token refresh endpoint
    const url = new URL('https://graph.instagram.com/refresh_access_token');
    url.searchParams.set('grant_type', 'ig_refresh_token');
    url.searchParams.set('access_token', accessToken);

    const response = await fetch(url.toString(), { method: 'GET' });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error('Instagram token refresh failed:', response.status, errorText);

      // Check if token is expired or invalid
      if (response.status === 400 || response.status === 401) {
        throw new Error('TOKEN_REFRESH_REQUIRES_REAUTH: Token expired or invalid, re-authentication required');
      }

      throw new Error(`INSTAGRAM_TOKEN_REFRESH_FAILED: ${errorText}`);
    }

    const data = await response.json();

    if (!data.access_token) {
      throw new Error('INSTAGRAM_INVALID_REFRESH_RESPONSE');
    }

    logger.info('InstagramClient.refreshLongLivedToken: Token refreshed, expires in:', data.expires_in);

    return {
      access_token: data.access_token,
      token_type: data.token_type || 'bearer',
      expires_in: data.expires_in || 60 * 24 * 60 * 60, // Default 60 days
    };
  }

  /**
   * Refresh a Page Access Token by re-fetching it from the User Access Token
   * This is the correct way to get a fresh Page Access Token
   */
  async refreshPageAccessToken(
    userAccessToken: string,
    pageId: string
  ): Promise<{ accessToken: string; expiresIn: number }> {
    logger.info(`Refreshing Page Access Token for page ${pageId}`);

    const url = `https://graph.facebook.com/v21.0/${pageId}?fields=access_token&access_token=${userAccessToken}`;
    const response = await fetch(url);

    if (!response.ok) {
      const errorText = await response.text();
      logger.error('Failed to refresh Page Access Token:', response.status, errorText);
      throw new Error(`PAGE_TOKEN_REFRESH_FAILED: ${errorText}`);
    }

    const data = await response.json();

    if (!data.access_token) {
      throw new Error('PAGE_TOKEN_REFRESH_NO_TOKEN');
    }

    logger.info('Page Access Token refreshed successfully');

    return {
      accessToken: data.access_token,
      expiresIn: 0, // Page Access Tokens from long-lived User Tokens don't expire
    };
  }

  /**
   * Make an API request to Instagram Graph API
   * @param endpoint - API endpoint (can include query params but NOT access_token)
   * @param accessToken - Optional access token for Authorization header
   */
  private async makeRequest(endpoint: string, accessToken?: string): Promise<any> {
    const url = endpoint.startsWith('http')
      ? endpoint
      : `${this.baseUrl}${endpoint}`;

    // Log URL without any tokens (defensive - tokens should not be in URL)
    const sanitizedUrl = url.replace(/access_token=[^&]+/, 'access_token=[REDACTED]');
    logger.info('InstagramClient.makeRequest:', sanitizedUrl);

    const headers: Record<string, string> = {
      'Accept': 'application/json',
    };

    // Use Authorization header instead of URL parameter for security
    if (accessToken) {
      headers['Authorization'] = `Bearer ${accessToken}`;
    }

    const response = await fetch(url, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error(`Instagram API error: ${response.status}`, errorText);

      // Parse error for specific handling
      let errorData: any = null;
      try {
        errorData = JSON.parse(errorText);
      } catch {
        // Not JSON
      }

      if (response.status === 401 || (errorData?.error?.code === 190)) {
        throw new Error('INSTAGRAM_TOKEN_EXPIRED');
      } else if (response.status === 403) {
        throw new Error('INSTAGRAM_INSUFFICIENT_PERMISSIONS');
      } else if (response.status === 429) {
        throw new Error('INSTAGRAM_RATE_LIMITED');
      }

      throw new Error(`Instagram API request failed: ${response.status} ${errorText.substring(0, 200)}`);
    }

    return await response.json();
  }
}

// Export singleton instance
export const instagramClient = new InstagramAPIClient();
