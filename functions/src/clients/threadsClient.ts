import logger from '../utils/logger';

export interface ThreadsUser {
  threadsUserId: string;
  handle: string;
  displayName: string;
  avatarUrl?: string;
}

export interface ThreadsPost {
  id: string;
  text?: string;
  permalink: string;
  timestamp: string;
  mediaType?: 'TEXT' | 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM';
  mediaUrl?: string;
  thumbnailUrl?: string;
  children?: ThreadsPost[];
  isReply?: boolean;
  replyToId?: string;
  username?: string; // Available from keyword_search endpoint
  hasReplies?: boolean; // Available from keyword_search endpoint
  isQuotePost?: boolean; // Available from keyword_search endpoint
}

export interface PostMetrics {
  views?: number;
  likes?: number;
  replies?: number;
  reposts?: number;
  quotes?: number;
}

export interface PostWithMetrics extends ThreadsPost {
  metrics?: PostMetrics;
}

export class ThreadsAPIClient {
  private readonly baseUrl = 'https://graph.threads.net';
  
  async getMe(accessToken: string): Promise<ThreadsUser> {
    logger.info('ThreadsClient.getMe: Starting with token length:', accessToken?.length || 'undefined');
    
    if (!accessToken) {
      throw new Error('THREADS_MISSING_TOKEN');
    }
    
    try {
      // Use v1.0 API version explicitly
      const response = await this.makeRequest(
        `/v1.0/me?fields=id,username,name,threads_profile_picture_url&access_token=${accessToken}`
      );
      
      logger.info('ThreadsClient.getMe: API response received:', {
        hasId: !!response.id,
        hasUsername: !!response.username,
        hasName: !!response.name
      });
      
      if (!response.id || !response.username) {
        throw new Error('THREADS_INVALID_USER_RESPONSE');
      }
      
      return {
        threadsUserId: response.id,
        handle: response.username,
        displayName: response.name || response.username, // Fallback to username if name is not provided
        avatarUrl: response.threads_profile_picture_url,
      };
    } catch (error) {
      logger.error('ThreadsClient.getMe: Error occurred:', error);
      throw error;
    }
  }
  
  async getRecentPosts(
    accessToken: string, 
    sinceIso: string, 
    limit: number = 25
  ): Promise<PostWithMetrics[]> {
    // Get user's media posts
    const response = await this.makeRequest(
      `/v1.0/me/threads?fields=id,media_product_type,media_type,media_url,permalink,owner,username,text,timestamp,shortcode,thumbnail_url,children,is_quote_post&limit=${limit}&access_token=${accessToken}`
    );
    
    const posts: PostWithMetrics[] = [];
    const sinceDate = new Date(sinceIso);
    
    for (const item of response.data || []) {
      const postDate = new Date(item.timestamp);
      
      // Filter by date
      if (postDate < sinceDate) continue;
      
      const post: PostWithMetrics = {
        id: item.id,
        text: item.text,
        permalink: item.permalink,
        timestamp: item.timestamp,
        mediaType: item.media_type,
        mediaUrl: item.media_url,
        thumbnailUrl: item.thumbnail_url,
        isReply: false, // TODO: Detect replies based on text patterns or API fields
      };
      
      // Get insights for this post if available
      try {
        const insights = await this.getPostInsights(accessToken, item.id);
        post.metrics = insights;
      } catch (error) {
        logger.warn(`Insights not available for post ${item.id}:`, error);
        // Set empty metrics but don't break the sync
        post.metrics = {
          views: 0,
          likes: 0,
          replies: 0,
          reposts: 0,
          quotes: 0
        };
      }
      
      posts.push(post);
    }
    
    return posts;
  }
  
  async getPostInsights(accessToken: string, postId: string): Promise<PostMetrics> {
    try {
      // Note: Insights API requires specific permissions and app review
      // The app must have threads_manage_insights permission
      const response = await this.makeRequest(
        `/v1.0/${postId}/insights?metric=views,likes,replies,reposts,quotes&access_token=${accessToken}`
      );
      
      const metrics: PostMetrics = {};
      
      for (const insight of response.data || []) {
        switch (insight.name) {
          case 'views':
            metrics.views = insight.values?.[0]?.value || 0;
            break;
          case 'likes':
            metrics.likes = insight.values?.[0]?.value || 0;
            break;
          case 'replies':
            metrics.replies = insight.values?.[0]?.value || 0;
            break;
          case 'reposts':
            metrics.reposts = insight.values?.[0]?.value || 0;
            break;
          case 'quotes':
            metrics.quotes = insight.values?.[0]?.value || 0;
            break;
        }
      }
      
      return metrics;
    } catch (error) {
      // Check if it's a permission error
      const errorStr = String(error);
      if (errorStr.includes('does not have permission') || errorStr.includes('THApiException')) {
        logger.warn(`Insights permission denied for post ${postId}. App may need threads_manage_insights permission or Meta app review.`);
        throw new Error('INSIGHTS_PERMISSION_DENIED');
      }
      
      logger.warn(`Insights not available for post ${postId}:`, error);
      throw error;
    }
  }

  // Test if the token has insights permission by making a test insights call
  async validateInsightsPermission(accessToken: string, userId: string): Promise<boolean> {
    try {
      // Try to get insights for the user's account (not a specific post)
      // This is a lightweight way to test the permission
      await this.makeRequest(
        `/v1.0/${userId}?fields=followers_count&access_token=${accessToken}`
      );
      return true;
    } catch (error) {
      const errorStr = String(error);
      if (errorStr.includes('does not have permission') || errorStr.includes('THApiException')) {
        return false;
      }
      // If it's a different error (not permission), assume permissions are OK
      return true;
    }
  }

  // Get follower count for a user using the Threads Insights API
  async getFollowersCount(accessToken: string, userId: string): Promise<number> {
    try {
      // followers_count is ONLY available through Threads Insights API
      // It is NOT a profile field - attempting to access it as a field returns error:
      // "Tried accessing nonexisting field (followers_count) on node type (User)"
      //
      // Correct endpoint: /v1.0/{user-id}/threads_insights?metric=followers_count
      // Docs: https://developers.facebook.com/docs/threads/insights
      const response = await this.makeRequest(
        `/v1.0/${userId}/threads_insights?metric=followers_count&access_token=${accessToken}`
      );

      logger.info(`[Threads API] Insights API response for followers_count:`, JSON.stringify(response, null, 2));

      // Response format:
      // {
      //   "data": [{
      //     "name": "followers_count",
      //     "period": "day",
      //     "total_value": { "value": 123 }
      //   }]
      // }
      if (response.data && response.data.length > 0) {
        const followersMetric = response.data.find((metric: any) => metric.name === 'followers_count');
        if (followersMetric?.total_value?.value !== undefined) {
          const rawValue = followersMetric.total_value.value;
          const count = typeof rawValue === 'number' ? rawValue : parseInt(rawValue, 10);

          if (isNaN(count) || count < 0) {
            logger.warn(`[Threads API] Invalid followers_count value:`, rawValue);
            throw new Error('THREADS_FOLLOWERS_UNAVAILABLE: invalid followers_count value');
          }

          logger.info(`[Threads API] Successfully retrieved follower count: ${count}`);
          return count;
        }
      }

      logger.warn('[Threads API] followers_count metric not found in insights response');
      logger.warn('[Threads API] Full response:', JSON.stringify(response, null, 2));
      // Throw rather than return 0 so callers never overwrite a real count with a fake zero
      throw new Error('THREADS_FOLLOWERS_UNAVAILABLE: followers_count metric missing');
    } catch (error) {
      logger.error(`[Threads API] Failed to get followers count for user ${userId}:`, error);

      // Check for specific error types
      const errorStr = String(error);
      if (errorStr.includes('does not have permission') || errorStr.includes('403')) {
        throw new Error('INSIGHTS_PERMISSION_DENIED: followers_count requires threads_manage_insights permission');
      }

      throw error;
    }
  }

  // Create a text post by creating a container then publishing it
  async publishText(accessToken: string, threadsUserId: string, text: string): Promise<{ postId: string }> {
    if (!text || !text.trim()) {
      throw new Error('EMPTY_CONTENT');
    }

    // Step 1: Create container
    const creationId = await this.createTextContainer(accessToken, threadsUserId, text);

    // Step 2: Add small delay to allow container to propagate in Threads systems
    // This helps avoid race conditions where the container isn't immediately available
    await new Promise(resolve => setTimeout(resolve, 1000)); // 1 second delay

    // Step 3: Publish with retry logic
    try {
      const postId = await this.publishContainer(accessToken, threadsUserId, creationId);
      return { postId };
    } catch (error) {
      // If publish fails with "Media Not Found", retry once after another delay
      const errorStr = String(error);
      if (errorStr.includes('400') && errorStr.includes('THREADS_PUBLISH_FAILED')) {
        logger.warn(`First publish attempt failed for container ${creationId}, retrying after delay...`);
        await new Promise(resolve => setTimeout(resolve, 2000)); // 2 second delay
        const postId = await this.publishContainer(accessToken, threadsUserId, creationId);
        return { postId };
      }
      throw error;
    }
  }

  /**
   * Publish a single image post
   * Creates container, waits for it to be ready, then publishes with retry
   */
  async publishImage(
    accessToken: string,
    threadsUserId: string,
    imageUrl: string,
    text: string = ''
  ): Promise<{ postId: string }> {
    logger.info(`[Threads] Publishing single image post`);
    logger.info(`[Threads] Image URL: ${imageUrl.substring(0, 100)}...`);

    // Step 1: Create image container
    const containerId = await this.createImageContainer(accessToken, threadsUserId, imageUrl, text);
    logger.info(`[Threads] Created image container: ${containerId}`);

    // Step 2: Wait for container to be ready (images need processing time)
    await this.waitForContainerReady(accessToken, containerId);

    // Step 3: Publish with retry logic (Threads API can have propagation delays)
    let lastError: Error | null = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        logger.info(`[Threads] Publish attempt ${attempt}/3 for container ${containerId}`);
        const postId = await this.publishContainer(accessToken, threadsUserId, containerId);
        logger.info(`[Threads] Published image post: ${postId}`);
        return { postId };
      } catch (error) {
        lastError = error as Error;
        const errorStr = String(error);

        // Only retry on "resource not found" errors (propagation delay)
        if (errorStr.includes('code: 24') || errorStr.includes('4279009') || errorStr.includes('cannot be found')) {
          logger.warn(`[Threads] Publish attempt ${attempt} failed with propagation error, retrying in 5s...`);
          await new Promise(resolve => setTimeout(resolve, 5000));
        } else {
          // Don't retry on other errors
          throw error;
        }
      }
    }

    // All retries exhausted
    throw lastError || new Error('THREADS_PUBLISH_FAILED: All retry attempts exhausted');
  }

  /**
   * Publish a carousel post with multiple images
   * Creates child containers, waits for all to be ready, creates carousel, publishes with retry
   */
  async publishCarousel(
    accessToken: string,
    threadsUserId: string,
    imageUrls: string[],
    text: string = ''
  ): Promise<{ postId: string }> {
    logger.info(`[Threads] Publishing carousel with ${imageUrls.length} images`);

    if (imageUrls.length < 2) {
      throw new Error('THREADS_CAROUSEL_MIN_IMAGES: Carousel requires at least 2 images');
    }

    if (imageUrls.length > 10) {
      throw new Error('THREADS_CAROUSEL_MAX_IMAGES: Carousel cannot exceed 10 images');
    }

    // Step 1: Create all child containers
    const childIds: string[] = [];
    for (const imageUrl of imageUrls) {
      const childId = await this.createImageContainer(
        accessToken,
        threadsUserId,
        imageUrl,
        '', // No text for carousel items
        true // isCarouselItem
      );
      childIds.push(childId);
      logger.info(`[Threads] Created carousel child container: ${childId}`);
    }

    // Step 2: Wait for ALL child containers to be ready
    logger.info(`[Threads] Waiting for ${childIds.length} child containers to be ready...`);
    for (const childId of childIds) {
      await this.waitForContainerReady(accessToken, childId);
    }
    logger.info(`[Threads] All child containers ready`);

    // Step 3: Create the carousel container
    const carouselId = await this.createCarouselContainer(accessToken, threadsUserId, childIds, text);
    logger.info(`[Threads] Created carousel container: ${carouselId}`);

    // Step 4: Wait for carousel container to be ready
    await this.waitForContainerReady(accessToken, carouselId);

    // Step 5: Publish with retry logic (Threads API can have propagation delays)
    let lastError: Error | null = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        logger.info(`[Threads] Publish attempt ${attempt}/3 for carousel ${carouselId}`);
        const postId = await this.publishContainer(accessToken, threadsUserId, carouselId);
        logger.info(`[Threads] Published carousel post: ${postId}`);
        return { postId };
      } catch (error) {
        lastError = error as Error;
        const errorStr = String(error);

        // Only retry on "resource not found" errors (propagation delay)
        if (errorStr.includes('code: 24') || errorStr.includes('4279009') || errorStr.includes('cannot be found')) {
          logger.warn(`[Threads] Publish attempt ${attempt} failed with propagation error, retrying in 5s...`);
          await new Promise(resolve => setTimeout(resolve, 5000));
        } else {
          // Don't retry on other errors
          throw error;
        }
      }
    }

    // All retries exhausted
    throw lastError || new Error('THREADS_CAROUSEL_PUBLISH_FAILED: All retry attempts exhausted');
  }

  async createImageContainer(
    accessToken: string,
    threadsUserId: string,
    imageUrl: string,
    text: string = '',
    isCarouselItem: boolean = false
  ): Promise<string> {
    if (!imageUrl) {
      throw new Error('MISSING_IMAGE_URL');
    }

    const url = `${this.baseUrl}/v1.0/${threadsUserId}/threads`;
    const body = new URLSearchParams({
      media_type: 'IMAGE',
      image_url: imageUrl,
      access_token: accessToken,
    });

    if (text) body.append('text', text);
    if (isCarouselItem) body.append('is_carousel_item', 'true');

    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    if (!res.ok) {
      const err = await res.text();
      logger.error('Threads create image container error:', res.status, res.statusText, err);
      throw new Error(`THREADS_CREATE_IMAGE_FAILED:${res.status}`);
    }
    const data = await res.json();
    if (!data?.id) throw new Error('THREADS_CREATE_IMAGE_NO_ID');
    return data.id as string;
  }

  async createCarouselContainer(
    accessToken: string,
    threadsUserId: string,
    childCreationIds: string[],
    text: string = ''
  ): Promise<string> {
    if (!childCreationIds?.length) {
      throw new Error('MISSING_CHILDREN');
    }

    const url = `${this.baseUrl}/v1.0/${threadsUserId}/threads`;
    const body = new URLSearchParams({
      media_type: 'CAROUSEL',
      children: JSON.stringify(childCreationIds),
      access_token: accessToken,
    });
    if (text) body.append('text', text);

    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    if (!res.ok) {
      const err = await res.text();
      logger.error('Threads create carousel container error:', res.status, res.statusText, err);
      throw new Error(`THREADS_CREATE_CAROUSEL_FAILED:${res.status}`);
    }
    const data = await res.json();
    if (!data?.id) throw new Error('THREADS_CREATE_CAROUSEL_NO_ID');
    return data.id as string;
  }

  async getPermalink(accessToken: string, postId: string): Promise<string | null> {
    const endpoint = `/v1.0/${postId}?fields=permalink&access_token=${accessToken}`;
    try {
      const data = await this.makeRequest(endpoint);
      return data?.permalink || null;
    } catch (e) {
      logger.warn('Failed to fetch permalink for post', postId, e);
      return null;
    }
  }

  /**
   * Get the status of a media container
   * Threads requires checking status before publishing, especially for images/videos
   * @returns Container status: IN_PROGRESS, FINISHED, ERROR, or EXPIRED
   */
  async getContainerStatus(accessToken: string, containerId: string): Promise<{
    status: 'IN_PROGRESS' | 'FINISHED' | 'ERROR' | 'EXPIRED' | 'PUBLISHED';
    errorMessage?: string;
  }> {
    const endpoint = `/v1.0/${containerId}?fields=status,error_message&access_token=${accessToken}`;
    try {
      const data = await this.makeRequest(endpoint);
      return {
        status: data.status || 'IN_PROGRESS',
        errorMessage: data.error_message,
      };
    } catch (e) {
      logger.error('Failed to get container status:', e);
      throw e;
    }
  }

  /**
   * Wait for a media container to be ready for publishing
   * Polls the container status until it's FINISHED or times out
   * @param accessToken - Access token
   * @param containerId - Container ID to check
   * @param maxWaitMs - Maximum time to wait (default 60 seconds)
   * @param pollIntervalMs - Time between polls (default 3 seconds)
   */
  async waitForContainerReady(
    accessToken: string,
    containerId: string,
    maxWaitMs: number = 60000,
    pollIntervalMs: number = 3000
  ): Promise<void> {
    const startTime = Date.now();
    let lastStatus = '';

    while (Date.now() - startTime < maxWaitMs) {
      const { status, errorMessage } = await this.getContainerStatus(accessToken, containerId);
      lastStatus = status;

      logger.info(`[Threads] Container ${containerId} status: ${status}`);

      if (status === 'FINISHED') {
        // Add delay after FINISHED - Threads API has internal propagation delay
        // between status endpoint and publish endpoint
        logger.info(`[Threads] Container FINISHED, waiting 3s for propagation...`);
        await new Promise(resolve => setTimeout(resolve, 3000));
        return;
      }

      if (status === 'ERROR') {
        throw new Error(`THREADS_CONTAINER_ERROR: ${errorMessage || 'Container processing failed'}`);
      }

      if (status === 'EXPIRED') {
        throw new Error('THREADS_CONTAINER_EXPIRED: Container expired before publishing');
      }

      // Wait before polling again
      await new Promise(resolve => setTimeout(resolve, pollIntervalMs));
    }

    // Timeout reached
    throw new Error(`THREADS_CONTAINER_TIMEOUT: Container still ${lastStatus} after ${maxWaitMs / 1000}s`);
  }

  private async createTextContainer(accessToken: string, threadsUserId: string, text: string): Promise<string> {
    const url = `${this.baseUrl}/v1.0/${threadsUserId}/threads`;
    const body = new URLSearchParams({
      media_type: 'TEXT',
      text,
      access_token: accessToken,
    });

    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    if (!res.ok) {
      const err = await res.text();
      logger.error('Threads create container error:', res.status, res.statusText, err);
      throw new Error(`THREADS_CREATE_FAILED:${res.status}`);
    }
    const data = await res.json();
    if (!data?.id) throw new Error('THREADS_CREATE_NO_ID');
    return data.id as string;
  }

  async publishContainer(accessToken: string, threadsUserId: string, creationId: string): Promise<string> {
    const url = `${this.baseUrl}/v1.0/${threadsUserId}/threads_publish`;
    const body = new URLSearchParams({
      creation_id: creationId,
      access_token: accessToken,
    });
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    if (!res.ok) {
      const err = await res.text();
      logger.error('Threads publish error:', res.status, res.statusText, err);

      // Parse error details for better logging
      let errorDetails = '';
      try {
        const errorJson = JSON.parse(err);
        if (errorJson.error) {
          errorDetails = ` | Error: ${errorJson.error.message || ''} (code: ${errorJson.error.code || 'unknown'}, subcode: ${errorJson.error.error_subcode || 'unknown'})`;
          logger.error('Threads API Error Details:', {
            message: errorJson.error.message,
            type: errorJson.error.type,
            code: errorJson.error.code,
            error_subcode: errorJson.error.error_subcode,
            error_user_msg: errorJson.error.error_user_msg,
            creationId: creationId,
            threadsUserId: threadsUserId
          });
        }
      } catch (parseError) {
        // Error is not JSON, use raw text
        errorDetails = err.substring(0, 200);
      }

      throw new Error(`THREADS_PUBLISH_FAILED:${res.status}${errorDetails}`);
    }
    const data = await res.json();
    if (!data?.id) throw new Error('THREADS_PUBLISH_NO_ID');
    return data.id as string;
  }

  private async makeRequest(endpoint: string): Promise<any> {
    const url = `${this.baseUrl}${endpoint}`;
    
    logger.info('ThreadsClient.makeRequest: Making request to:', url.replace(/access_token=[^&]+/, 'access_token=[REDACTED]'));
    
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
      },
    });
    
    logger.info('ThreadsClient.makeRequest: Response status:', response.status);
    
    if (!response.ok) {
      const errorText = await response.text();
      logger.error(`Threads API error: ${response.status} ${response.statusText}`, errorText);
      
      // Try to parse error as JSON to get more specific error details
      let errorData: any = null;
      try {
        errorData = JSON.parse(errorText);
        logger.error('ThreadsClient.makeRequest: Parsed error data:', errorData);

        // Check if this matches the specific error format you're seeing
        if (errorData.error_code === 1 && errorData.error_message === 'An unknown error has occurred.') {
          logger.error('ThreadsClient.makeRequest: This is the specific error_code 1 issue');
        }
      } catch (parseError) {
        logger.info('ThreadsClient.makeRequest: Error response is not JSON');
      }
      
      if (response.status === 401) {
        throw new Error('THREADS_TOKEN_EXPIRED');
      } else if (response.status === 400 && errorData?.error?.code === 190) {
        // OAuth Exception code 190 means expired token
        throw new Error('THREADS_TOKEN_EXPIRED');
      } else if (response.status === 403) {
        throw new Error('THREADS_INSUFFICIENT_PERMISSIONS');
      } else if (response.status === 429) {
        throw new Error('THREADS_RATE_LIMITED');
      }
      
      throw new Error(`Threads API request failed: ${response.status} ${errorText}`);
    }
    
    const responseData = await response.json();
    logger.info('ThreadsClient.makeRequest: Response data keys:', Object.keys(responseData || {}));

    return responseData;
  }

  /**
   * Search for posts by keywords using Threads keyword search API
   * @param accessToken - Access token
   * @param keywords - Array of keywords to search
   * @param options - Optional limit, cursor, and since date
   * @returns Posts matching the keywords with pagination cursor
   */
  async searchPosts(
    accessToken: string,
    keywords: string[],
    options?: {
      limit?: number;
      cursor?: string;
      since?: Date;
    }
  ): Promise<{ posts: ThreadsPost[]; nextCursor?: string }> {
    // Threads keyword search API endpoint
    // Requires 'threads_keyword_search' permission
    // Docs: https://developers.facebook.com/docs/threads/keywords

    const limit = options?.limit || 25;
    const params = new URLSearchParams({
      q: keywords.join(' '), // Keywords as a single query string
      search_type: 'TOP', // Get most popular results
      limit: limit.toString(),
      fields: 'id,text,media_type,permalink,timestamp,username,has_replies,is_quote_post,is_reply',
      access_token: accessToken,
    });

    if (options?.cursor) {
      params.append('after', options.cursor);
    }
    if (options?.since) {
      // since must be Unix timestamp
      params.append('since', Math.floor(options.since.getTime() / 1000).toString());
    }

    const response = await this.makeRequest(`/v1.0/keyword_search?${params.toString()}`);

    logger.info('searchPosts: Response data length:', (response.data || []).length);
    logger.info('searchPosts: First item:', response.data?.[0]);

    const posts: ThreadsPost[] = (response.data || []).map((item: any) => ({
      id: item.id,
      text: item.text || '',
      permalink: item.permalink,
      timestamp: item.timestamp,
      mediaType: item.media_type,
      username: item.username,
      hasReplies: item.has_replies,
      isQuotePost: item.is_quote_post,
      isReply: item.is_reply,
    }));

    logger.info('searchPosts: Mapped posts count:', posts.length);
    logger.info('searchPosts: First mapped post:', posts[0]);

    return {
      posts,
      nextCursor: response.paging?.cursors?.after,
    };
  }

  /**
   * Post a reply to an existing thread
   * Uses container → publish pattern similar to normal posts
   * @param accessToken - Access token
   * @param threadsUserId - User's Threads ID
   * @param originalPostId - ID of the post to reply to
   * @param replyText - Text content of the reply
   * @returns Reply ID and permalink
   */
  async publishReply(
    accessToken: string,
    threadsUserId: string,
    originalPostId: string,
    replyText: string
  ): Promise<{ replyId: string; permalink?: string }> {
    // Step 1: Create reply container
    const creationId = await this.createReplyContainer(
      accessToken,
      threadsUserId,
      originalPostId,
      replyText
    );

    // Step 2: Wait for container propagation
    await new Promise((resolve) => setTimeout(resolve, 1000));

    // Step 3: Publish container
    const replyId = await this.publishContainer(accessToken, threadsUserId, creationId);

    // Step 4: Get permalink
    const permalink = await this.getPermalink(accessToken, replyId);

    return { replyId, permalink };
  }

  /**
   * Create a reply container
   * @param accessToken - Access token
   * @param threadsUserId - User's Threads ID
   * @param replyToId - ID of the post to reply to
   * @param text - Reply text
   * @returns Container ID
   */
  private async createReplyContainer(
    accessToken: string,
    threadsUserId: string,
    replyToId: string,
    text: string
  ): Promise<string> {
    const url = `${this.baseUrl}/v1.0/${threadsUserId}/threads`;
    const body = new URLSearchParams({
      media_type: 'TEXT',
      text,
      reply_to_id: replyToId,
      access_token: accessToken,
    });

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    if (!res.ok) {
      const errorText = await res.text();
      logger.error('ThreadsClient.createReplyContainer: Failed with status', res.status, errorText);
      throw new Error(`THREADS_CREATE_REPLY_FAILED:${res.status}`);
    }

    const data = await res.json();
    return data.id as string;
  }

  /**
   * Get replies to a post (for conversation context)
   * @param accessToken - Access token
   * @param postId - ID of the post
   * @param limit - Maximum number of replies to fetch
   * @returns Array of reply posts
   */
  async getPostReplies(
    accessToken: string,
    postId: string,
    limit: number = 25
  ): Promise<ThreadsPost[]> {
    const response = await this.makeRequest(
      `/v1.0/${postId}/replies?limit=${limit}&access_token=${accessToken}`
    );

    return (response.data || []).map((item: any) => ({
      id: item.id,
      text: item.text,
      permalink: item.permalink,
      timestamp: item.timestamp,
      isReply: true,
      replyToId: postId,
    }));
  }
}
