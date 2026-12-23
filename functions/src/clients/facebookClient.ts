/**
 * Facebook Graph API Client
 * Handles Facebook Pages API interactions for publishing posts, stories, reels, and insights
 */

import logger from '../utils/logger';

export interface FacebookPage {
  id: string;
  name: string;
  accessToken: string;
  category?: string;
  tasks?: string[];
  pictureUrl?: string;
}

export interface FacebookUser {
  id: string;
  name: string;
  email?: string;
}

export interface FacebookPageInsights {
  pageId: string;
  pageName: string;
  followers: number;
  engagement: number;
  reach: number;
  impressions: number;
}

export interface FacebookPost {
  id: string;
  message?: string;
  createdTime: string;
  permalink?: string;
  fullPicture?: string;
  type?: string;
  shares?: { count: number };
  reactions?: { summary: { total_count: number } };
  comments?: { summary: { total_count: number } };
}

export class FacebookAPIClient {
  private readonly baseUrl = 'https://graph.facebook.com';
  private readonly apiVersion = 'v21.0';

  /**
   * Get the authenticated user's basic info
   */
  async getMe(accessToken: string): Promise<FacebookUser> {
    const response = await this.makeRequest(
      `/me?fields=id,name,email&access_token=${accessToken}`
    );

    return {
      id: response.id,
      name: response.name,
      email: response.email,
    };
  }

  /**
   * Get all pages the user has access to manage
   * Requires pages_show_list permission
   * Handles pagination for users with many pages
   */
  async getUserPages(accessToken: string): Promise<FacebookPage[]> {
    const allPages: FacebookPage[] = [];

    const response = await this.makeRequest(
      `/me/accounts?fields=id,name,access_token,category,tasks,picture&limit=100&access_token=${accessToken}`
    );

    logger.info('=== GET USER PAGES RESPONSE ===');
    logger.info('Data array length:', (response.data || []).length);

    allPages.push(...(response.data || []).map(this.mapPageData));

    // Handle pagination - Facebook may return pages across multiple requests
    let nextUrl = response.paging?.next;
    while (nextUrl) {
      logger.info('Fetching next page of results from /me/accounts...');
      const nextResponse = await this.makeFullUrlRequest(nextUrl);
      allPages.push(...(nextResponse.data || []).map(this.mapPageData));
      nextUrl = nextResponse.paging?.next;
    }

    if (allPages.length === 0) {
      logger.warn('⚠️ Facebook API returned no pages in /me/accounts');
      logger.warn('This means either:');
      logger.warn('  1. User has no Facebook Pages');
      logger.warn('  2. User is not an admin/editor of their pages (only viewer/analyst)');
      logger.warn('  3. Pages are managed through Business Suite and only accessible via Business Manager API');
      logger.warn('  4. App is in development mode and pages are not added as test pages');
      logger.warn('  5. pages_show_list permission was not granted');
    }

    return allPages;
  }

  /**
   * Get pages accessible through Business Manager / Business Suite
   * Fallback for when /me/accounts returns empty (common for Business Suite-managed pages)
   * Tries /me/businesses -> /{business_id}/owned_pages and /{business_id}/client_pages
   */
  async getUserBusinessPages(accessToken: string): Promise<FacebookPage[]> {
    try {
      const businessResponse = await this.makeRequest(
        `/me/businesses?fields=id,name&access_token=${accessToken}`
      );

      const businesses = businessResponse.data || [];
      logger.info(`Found ${businesses.length} businesses for user`);

      if (businesses.length === 0) {
        return [];
      }

      const allPages: FacebookPage[] = [];

      for (const business of businesses) {
        // Try owned_pages first (pages the business directly owns)
        try {
          const ownedResponse = await this.makeRequest(
            `/${business.id}/owned_pages?fields=id,name,access_token,category,tasks,picture&limit=100&access_token=${accessToken}`
          );
          const ownedPages = (ownedResponse.data || []).map(this.mapPageData);
          logger.info(`Found ${ownedPages.length} owned pages for business "${business.name}"`);
          allPages.push(...ownedPages);
        } catch (error) {
          logger.warn(`Failed to fetch owned_pages for business ${business.id}:`, error);
        }

        // Also try client_pages (pages managed on behalf of clients)
        try {
          const clientResponse = await this.makeRequest(
            `/${business.id}/client_pages?fields=id,name,access_token,category,tasks,picture&limit=100&access_token=${accessToken}`
          );
          const clientPages = (clientResponse.data || []).map(this.mapPageData);
          logger.info(`Found ${clientPages.length} client pages for business "${business.name}"`);
          allPages.push(...clientPages);
        } catch (error) {
          logger.warn(`Failed to fetch client_pages for business ${business.id}:`, error);
        }
      }

      // Deduplicate by page ID (a page could appear in both owned and client lists)
      const seen = new Set<string>();
      const uniquePages = allPages.filter(page => {
        if (seen.has(page.id)) return false;
        seen.add(page.id);
        return true;
      });

      return uniquePages;
    } catch (error) {
      logger.warn('Failed to fetch business pages (may require business_management permission):', error);
      return [];
    }
  }

  /**
   * Map raw Facebook page API data to FacebookPage interface
   */
  private mapPageData(page: any): FacebookPage {
    return {
      id: page.id,
      name: page.name,
      accessToken: page.access_token,
      category: page.category,
      tasks: page.tasks,
      pictureUrl: page.picture?.data?.url,
    };
  }

  /**
   * Get a specific page's details
   */
  async getPage(pageId: string, pageAccessToken: string): Promise<FacebookPage> {
    const response = await this.makeRequest(
      `/${pageId}?fields=id,name,access_token,category,tasks,picture,followers_count&access_token=${pageAccessToken}`
    );

    return {
      id: response.id,
      name: response.name,
      accessToken: response.access_token || pageAccessToken,
      category: response.category,
      tasks: response.tasks,
      pictureUrl: response.picture?.data?.url,
    };
  }

  /**
   * Exchange short-lived user token for long-lived token (60 days)
   */
  async exchangeForLongLivedToken(
    shortLivedToken: string,
    clientId: string,
    clientSecret: string
  ): Promise<{ accessToken: string; expiresIn: number }> {
    const params = new URLSearchParams({
      grant_type: 'fb_exchange_token',
      client_id: clientId,
      client_secret: clientSecret,
      fb_exchange_token: shortLivedToken,
    });

    const response = await this.makeRequest(
      `/oauth/access_token?${params.toString()}`
    );

    return {
      accessToken: response.access_token,
      expiresIn: response.expires_in || 5184000, // 60 days default
    };
  }

  /**
   * Get page access token from user token
   * Page tokens don't expire if derived from a long-lived user token
   */
  async getPageAccessToken(
    pageId: string,
    userAccessToken: string
  ): Promise<string> {
    const response = await this.makeRequest(
      `/${pageId}?fields=access_token&access_token=${userAccessToken}`
    );

    return response.access_token;
  }

  /**
   * Publish a text post to a Facebook Page
   */
  async publishPost(
    pageId: string,
    pageAccessToken: string,
    message: string,
    options?: {
      link?: string;
      scheduledPublishTime?: number; // Unix timestamp
      published?: boolean;
    }
  ): Promise<{ postId: string }> {
    const url = `${this.baseUrl}/${this.apiVersion}/${pageId}/feed`;
    const body: Record<string, any> = {
      message,
      access_token: pageAccessToken,
    };

    if (options?.link) body.link = options.link;
    if (options?.scheduledPublishTime) {
      body.scheduled_publish_time = options.scheduledPublishTime;
      body.published = false;
    }
    if (options?.published !== undefined) body.published = options.published;

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.text();
      logger.error('Facebook publish error:', response.status, error);
      throw new Error(`FACEBOOK_PUBLISH_FAILED:${response.status}`);
    }

    const data = await response.json();
    return { postId: data.id };
  }

  /**
   * Publish a photo post to a Facebook Page
   */
  async publishPhoto(
    pageId: string,
    pageAccessToken: string,
    photoUrl: string,
    caption?: string
  ): Promise<{ postId: string }> {
    const url = `${this.baseUrl}/${this.apiVersion}/${pageId}/photos`;
    const body: Record<string, any> = {
      url: photoUrl,
      access_token: pageAccessToken,
    };

    if (caption) body.caption = caption;

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.text();
      logger.error('Facebook photo publish error:', response.status, error);
      throw new Error(`FACEBOOK_PHOTO_PUBLISH_FAILED:${response.status}`);
    }

    const data = await response.json();
    return { postId: data.id };
  }

  /**
   * Publish a video to a Facebook Page
   */
  async publishVideo(
    pageId: string,
    pageAccessToken: string,
    videoUrl: string,
    options?: {
      title?: string;
      description?: string;
    }
  ): Promise<{ videoId: string }> {
    const url = `${this.baseUrl}/${this.apiVersion}/${pageId}/videos`;
    const body: Record<string, any> = {
      file_url: videoUrl,
      access_token: pageAccessToken,
    };

    if (options?.title) body.title = options.title;
    if (options?.description) body.description = options.description;

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.text();
      logger.error('Facebook video publish error:', response.status, error);
      throw new Error(`FACEBOOK_VIDEO_PUBLISH_FAILED:${response.status}`);
    }

    const data = await response.json();
    return { videoId: data.id };
  }

  /**
   * Get page insights/analytics
   */
  async getPageInsights(
    pageId: string,
    pageAccessToken: string,
    metrics: string[] = ['page_fans', 'page_engaged_users', 'page_impressions', 'page_post_engagements'],
    period: 'day' | 'week' | 'days_28' = 'day'
  ): Promise<any> {
    const metricString = metrics.join(',');
    const response = await this.makeRequest(
      `/${pageId}/insights?metric=${metricString}&period=${period}&access_token=${pageAccessToken}`
    );

    const insights: Record<string, any> = {};
    for (const item of response.data || []) {
      insights[item.name] = item.values?.[0]?.value || 0;
    }

    return insights;
  }

  /**
   * Get page followers count (page_fans metric)
   * Requires pages_read_engagement permission
   */
  async getPageFollowers(
    pageId: string,
    pageAccessToken: string
  ): Promise<number> {
    // Throws on failure so callers never save a fake 0 over the real follower count
    try {
      const response = await this.makeRequest(
        `/${pageId}?fields=followers_count&access_token=${pageAccessToken}`
      );
      if (typeof response.followers_count !== 'number') {
        throw new Error('FACEBOOK_FOLLOWERS_UNAVAILABLE');
      }
      return response.followers_count;
    } catch (error) {
      logger.error('Error fetching page followers:', error);
      throw error;
    }
  }

  /**
   * Get engagement metrics for a single post
   * Requires pages_read_engagement permission
   */
  async getPostEngagement(
    postId: string,
    pageAccessToken: string
  ): Promise<{ likes: number; comments: number; shares: number } | null> {
    try {
      const response = await this.makeRequest(
        `/${postId}?fields=likes.summary(true),comments.summary(true),shares&access_token=${pageAccessToken}`
      );
      return {
        likes: response.likes?.summary?.total_count || 0,
        comments: response.comments?.summary?.total_count || 0,
        shares: response.shares?.count || 0,
      };
    } catch (error) {
      logger.error(`Error fetching engagement for post ${postId}:`, error);
      // null = unknown; returning zeros would overwrite real metrics downstream
      return null;
    }
  }

  /**
   * Get recent posts from a page with engagement metrics
   * Requires pages_read_user_content and pages_read_engagement permissions
   */
  async getPagePosts(
    pageId: string,
    pageAccessToken: string,
    limit: number = 25,
    includeEngagement: boolean = true
  ): Promise<FacebookPost[]> {
    // Basic post fields that are supported in v21.0
    const fields = [
      'id',
      'message',
      'created_time',
      'permalink_url',
      'full_picture',
    ].join(',');

    const response = await this.makeRequest(
      `/${pageId}/posts?fields=${fields}&limit=${limit}&access_token=${pageAccessToken}`
    );

    const posts = response.data || [];

    // If engagement is requested, fetch it for each post
    if (includeEngagement && posts.length > 0) {
      // Fetch engagement in parallel (batch of 10 at a time to avoid rate limits)
      const batchSize = 10;
      const postsWithEngagement: FacebookPost[] = [];

      for (let i = 0; i < posts.length; i += batchSize) {
        const batch = posts.slice(i, i + batchSize);
        const engagementPromises = batch.map((post: any) =>
          this.getPostEngagement(post.id, pageAccessToken)
        );
        const engagementResults = await Promise.all(engagementPromises);

        batch.forEach((post: any, index: number) => {
          const engagement = engagementResults[index];
          const fbPost: FacebookPost = {
            id: post.id,
            message: post.message,
            createdTime: post.created_time,
            permalink: post.permalink_url,
            fullPicture: post.full_picture,
            type: 'status',
          };
          if (engagement) {
            fbPost.shares = { count: engagement.shares };
            fbPost.reactions = { summary: { total_count: engagement.likes } };
            fbPost.comments = { summary: { total_count: engagement.comments } };
          }
          postsWithEngagement.push(fbPost);
        });
      }

      return postsWithEngagement;
    }

    // Return posts without engagement
    return posts.map((post: any) => ({
      id: post.id,
      message: post.message,
      createdTime: post.created_time,
      permalink: post.permalink_url,
      fullPicture: post.full_picture,
      type: 'status',
      shares: null,
      reactions: null,
      comments: null,
    }));
  }

  /**
   * Debug/validate an access token
   */
  async debugToken(
    inputToken: string,
    appAccessToken: string
  ): Promise<{
    isValid: boolean;
    expiresAt?: Date;
    scopes?: string[];
    userId?: string;
    appId?: string;
  }> {
    const response = await this.makeRequest(
      `/debug_token?input_token=${inputToken}&access_token=${appAccessToken}`
    );

    const data = response.data;
    return {
      isValid: data.is_valid,
      expiresAt: data.expires_at ? new Date(data.expires_at * 1000) : undefined,
      scopes: data.scopes,
      userId: data.user_id,
      appId: data.app_id,
    };
  }

  /**
   * Check granted permissions for a token
   */
  async getGrantedPermissions(accessToken: string): Promise<string[]> {
    const response = await this.makeRequest(
      `/me/permissions?access_token=${accessToken}`
    );

    return (response.data || [])
      .filter((p: any) => p.status === 'granted')
      .map((p: any) => p.permission);
  }

  /**
   * Make a request using a full URL (used for pagination where Facebook returns full next URLs)
   */
  private async makeFullUrlRequest(url: string): Promise<any> {
    logger.info('FacebookClient.makeFullUrlRequest:', url.replace(/access_token=[^&]+/, 'access_token=[REDACTED]'));

    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error(`Facebook API error: ${response.status}`, errorText);
      throw new Error(`Facebook API request failed: ${response.status} ${errorText}`);
    }

    return response.json();
  }

  private async makeRequest(endpoint: string): Promise<any> {
    const url = `${this.baseUrl}/${this.apiVersion}${endpoint}`;

    logger.info('FacebookClient.makeRequest:', url.replace(/access_token=[^&]+/, 'access_token=[REDACTED]'));

    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error(`Facebook API error: ${response.status}`, errorText);

      let errorData: any = null;
      try {
        errorData = JSON.parse(errorText);
      } catch (parseError) {
        // Error response is not JSON, continue with null errorData
        console.debug('Failed to parse Facebook error response as JSON:', parseError);
      }

      if (response.status === 401 || (errorData?.error?.code === 190)) {
        throw new Error('FACEBOOK_TOKEN_EXPIRED');
      } else if (response.status === 403) {
        throw new Error('FACEBOOK_INSUFFICIENT_PERMISSIONS');
      } else if (response.status === 429) {
        throw new Error('FACEBOOK_RATE_LIMITED');
      }

      throw new Error(`Facebook API request failed: ${response.status} ${errorText}`);
    }

    return response.json();
  }
}
