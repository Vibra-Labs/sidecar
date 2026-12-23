/**
 * Mastodon API Client
 *
 * Implements the Mastodon REST API for federated social networking.
 * Each Mastodon instance has its own API endpoint, so the client
 * must be instance-aware.
 *
 * API Documentation: https://docs.joinmastodon.org/api/
 */

import {
  MastodonUser,
  MastodonStatus,
  MastodonApp,
  MastodonToken,
  MastodonPostWithMetrics,
  MastodonMediaAttachment,
} from '../types/mastodon';
import { randomUUID } from 'crypto';
import logger from '../utils/logger';
import { withRetry, isTransientError } from '../utils/retry';

// Default scopes for Mastodon OAuth
export const MASTODON_SCOPES = ['read', 'write', 'follow'];

export class MastodonClient {
  /**
   * Normalize instance URL to consistent format
   */
  private normalizeInstance(instance: string): string {
    let normalized = instance.trim().toLowerCase();

    // Remove trailing slash
    normalized = normalized.replace(/\/+$/, '');

    // Add https:// if no protocol
    if (!normalized.startsWith('http://') && !normalized.startsWith('https://')) {
      normalized = `https://${normalized}`;
    }

    return normalized;
  }

  /**
   * Register an OAuth application with a Mastodon instance
   * This needs to be done once per instance
   */
  async registerApp(
    instance: string,
    appName: string,
    redirectUri: string,
    scopes: string[] = MASTODON_SCOPES,
    website?: string
  ): Promise<MastodonApp> {
    const baseUrl = this.normalizeInstance(instance);

    const response = await fetch(`${baseUrl}/api/v1/apps`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_name: appName,
        redirect_uris: redirectUri,
        scopes: scopes.join(' '),
        website: website || null,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error('Mastodon app registration failed:', response.status, errorText);
      throw new Error(`MASTODON_APP_REGISTRATION_FAILED: ${response.status}`);
    }

    return await response.json() as MastodonApp;
  }

  /**
   * Build the authorization URL for OAuth flow
   */
  buildAuthorizationUrl(
    instance: string,
    clientId: string,
    redirectUri: string,
    scopes: string[] = MASTODON_SCOPES,
    state: string
  ): string {
    const baseUrl = this.normalizeInstance(instance);

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: scopes.join(' '),
      state: state,
    });

    return `${baseUrl}/oauth/authorize?${params.toString()}`;
  }

  /**
   * Exchange authorization code for access token
   */
  async exchangeCodeForToken(
    instance: string,
    clientId: string,
    clientSecret: string,
    code: string,
    redirectUri: string
  ): Promise<MastodonToken> {
    const baseUrl = this.normalizeInstance(instance);

    const response = await fetch(`${baseUrl}/oauth/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code: code,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error('Mastodon token exchange failed:', response.status, errorText);

      if (response.status === 401 || response.status === 400) {
        throw new Error('MASTODON_INVALID_CODE');
      }

      throw new Error(`MASTODON_TOKEN_EXCHANGE_FAILED: ${response.status}`);
    }

    return await response.json() as MastodonToken;
  }

  /**
   * Verify credentials and get current user
   */
  async verifyCredentials(instance: string, accessToken: string): Promise<MastodonUser> {
    const baseUrl = this.normalizeInstance(instance);

    const response = await fetch(`${baseUrl}/api/v1/accounts/verify_credentials`, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error('Mastodon verify credentials failed:', response.status, errorText);

      if (response.status === 401) {
        throw new Error('MASTODON_TOKEN_INVALID');
      }

      throw new Error(`MASTODON_VERIFY_FAILED: ${response.status}`);
    }

    return await response.json() as MastodonUser;
  }

  /**
   * Get user profile by ID
   */
  async getAccount(instance: string, accessToken: string, accountId: string): Promise<MastodonUser> {
    const baseUrl = this.normalizeInstance(instance);

    const response = await fetch(`${baseUrl}/api/v1/accounts/${accountId}`, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
      },
    });

    if (!response.ok) {
      throw new Error(`MASTODON_GET_ACCOUNT_FAILED: ${response.status}`);
    }

    return await response.json() as MastodonUser;
  }

  /**
   * Get recent statuses (posts) for an account
   */
  async getAccountStatuses(
    instance: string,
    accessToken: string,
    accountId: string,
    options: {
      limit?: number;
      sinceId?: string;
      maxId?: string;
      excludeReplies?: boolean;
      excludeReblogs?: boolean;
      onlyMedia?: boolean;
    } = {}
  ): Promise<MastodonStatus[]> {
    const baseUrl = this.normalizeInstance(instance);

    const params = new URLSearchParams();
    if (options.limit) params.set('limit', String(options.limit));
    if (options.sinceId) params.set('since_id', options.sinceId);
    if (options.maxId) params.set('max_id', options.maxId);
    if (options.excludeReplies) params.set('exclude_replies', 'true');
    if (options.excludeReblogs) params.set('exclude_reblogs', 'true');
    if (options.onlyMedia) params.set('only_media', 'true');

    const url = `${baseUrl}/api/v1/accounts/${accountId}/statuses?${params.toString()}`;

    const response = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
      },
    });

    if (!response.ok) {
      throw new Error(`MASTODON_GET_STATUSES_FAILED: ${response.status}`);
    }

    return await response.json() as MastodonStatus[];
  }

  /**
   * Get recent posts with metrics, formatted for internal use
   */
  async getRecentPosts(
    instance: string,
    accessToken: string,
    accountId: string,
    since: Date,
    limit: number = 40
  ): Promise<MastodonPostWithMetrics[]> {
    const statuses = await this.getAccountStatuses(instance, accessToken, accountId, {
      limit,
      excludeReblogs: true,
    });

    const sinceTime = since.getTime();
    const posts: MastodonPostWithMetrics[] = [];

    for (const status of statuses) {
      const postDate = new Date(status.created_at);

      // Skip posts older than since date
      if (postDate.getTime() < sinceTime) continue;

      // Skip reblogs
      if (status.reblog) continue;

      posts.push({
        id: status.id,
        text: this.stripHtml(status.content),
        permalink: status.url,
        timestamp: status.created_at,
        visibility: status.visibility,
        isReply: !!status.in_reply_to_id,
        replyToId: status.in_reply_to_id || undefined,
        mediaUrls: status.media_attachments.map(m => m.url),
        metrics: {
          favourites: status.favourites_count,
          reblogs: status.reblogs_count,
          replies: status.replies_count,
        },
      });
    }

    return posts;
  }

  /**
   * Post a new status (toot)
   * Includes automatic retry with exponential backoff for transient errors.
   */
  async postStatus(
    instance: string,
    accessToken: string,
    options: {
      status: string;
      mediaIds?: string[];
      inReplyToId?: string;
      sensitive?: boolean;
      spoilerText?: string;
      visibility?: 'public' | 'unlisted' | 'private' | 'direct';
      language?: string;
    }
  ): Promise<MastodonStatus> {
    const baseUrl = this.normalizeInstance(instance);

    // Validate post length (500 chars default, but can vary by instance)
    if (options.status && options.status.length > 500) {
      throw new Error('MASTODON_POST_TOO_LONG');
    }

    const body: any = {
      status: options.status,
    };

    if (options.mediaIds && options.mediaIds.length > 0) {
      body.media_ids = options.mediaIds;
    }
    if (options.inReplyToId) {
      body.in_reply_to_id = options.inReplyToId;
    }
    if (options.sensitive !== undefined) {
      body.sensitive = options.sensitive;
    }
    if (options.spoilerText) {
      body.spoiler_text = options.spoilerText;
    }
    if (options.visibility) {
      body.visibility = options.visibility;
    }
    if (options.language) {
      body.language = options.language;
    }

    // One key per publish, reused across retries, so Mastodon won't create a duplicate
    // status if an earlier attempt actually succeeded.
    const idempotencyKey: string = randomUUID();

    // Use retry for transient errors (5xx, network issues)
    const result = await withRetry(
      async () => {
        const response = await fetch(`${baseUrl}/api/v1/statuses`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify(body),
        });

        if (!response.ok) {
          const errorText = await response.text();
          logger.error('Mastodon post status failed:', response.status, errorText);

          if (response.status === 401) {
            throw new Error('MASTODON_TOKEN_INVALID');
          } else if (response.status === 422) {
            throw new Error('MASTODON_VALIDATION_ERROR');
          }

          throw new Error(`MASTODON_POST_FAILED: ${response.status}`);
        }

        return await response.json() as MastodonStatus;
      },
      {
        maxRetries: 3,
        initialDelayMs: 2000,  // Start with 2 seconds
        maxDelayMs: 15000,     // Cap at 15 seconds
        operationName: 'Mastodon postStatus',
        isRetryable: (error) => {
          // Don't retry auth or validation errors
          if (error.message.includes('TOKEN_INVALID') ||
              error.message.includes('VALIDATION_ERROR')) {
            return false;
          }
          return isTransientError(error);
        },
      }
    );

    if (result.success && result.data) {
      return result.data;
    }

    throw result.error || new Error('MASTODON_POST_FAILED: Unknown error');
  }

  /**
   * Upload media attachment
   * Includes automatic retry with exponential backoff for transient errors.
   */
  async uploadMedia(
    instance: string,
    accessToken: string,
    imageUrl: string,
    description?: string
  ): Promise<MastodonMediaAttachment> {
    const baseUrl = this.normalizeInstance(instance);

    // Download the image first (with retry)
    const downloadResult = await withRetry(
      async () => {
        const imageResponse = await fetch(imageUrl);
        if (!imageResponse.ok) {
          throw new Error(`MASTODON_IMAGE_DOWNLOAD_FAILED: ${imageResponse.status}`);
        }
        return imageResponse;
      },
      {
        maxRetries: 2,
        initialDelayMs: 1000,
        operationName: 'Mastodon image download',
      }
    );

    if (!downloadResult.success || !downloadResult.data) {
      throw downloadResult.error || new Error('MASTODON_IMAGE_DOWNLOAD_FAILED');
    }

    const imageResponse = downloadResult.data;
    const contentType = imageResponse.headers.get('content-type') || 'image/jpeg';
    const arrayBuffer = await imageResponse.arrayBuffer();
    const imageBuffer = Buffer.from(arrayBuffer);

    // Create form data
    const formData = new FormData();
    const blob = new Blob([imageBuffer], { type: contentType });
    formData.append('file', blob, 'image.jpg');

    if (description) {
      formData.append('description', description);
    }

    // Upload to Mastodon (with retry)
    const uploadResult = await withRetry(
      async () => {
        const response = await fetch(`${baseUrl}/api/v1/media`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
          },
          body: formData,
        });

        if (!response.ok) {
          const errorText = await response.text();
          logger.error('Mastodon media upload failed:', response.status, errorText);
          throw new Error(`MASTODON_MEDIA_UPLOAD_FAILED: ${response.status}`);
        }

        return await response.json() as MastodonMediaAttachment;
      },
      {
        maxRetries: 3,
        initialDelayMs: 2000,
        maxDelayMs: 15000,
        operationName: 'Mastodon media upload',
      }
    );

    if (uploadResult.success && uploadResult.data) {
      return uploadResult.data;
    }

    throw uploadResult.error || new Error('MASTODON_MEDIA_UPLOAD_FAILED');
  }

  /**
   * Get a single status by ID
   */
  async getStatus(
    instance: string,
    accessToken: string,
    statusId: string
  ): Promise<MastodonStatus> {
    const baseUrl = this.normalizeInstance(instance);

    const response = await fetch(`${baseUrl}/api/v1/statuses/${statusId}`, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
      },
    });

    if (!response.ok) {
      throw new Error(`MASTODON_GET_STATUS_FAILED: ${response.status}`);
    }

    return await response.json() as MastodonStatus;
  }

  /**
   * Delete a status
   */
  async deleteStatus(
    instance: string,
    accessToken: string,
    statusId: string
  ): Promise<void> {
    const baseUrl = this.normalizeInstance(instance);

    const response = await fetch(`${baseUrl}/api/v1/statuses/${statusId}`, {
      method: 'DELETE',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
      },
    });

    if (!response.ok) {
      throw new Error(`MASTODON_DELETE_STATUS_FAILED: ${response.status}`);
    }
  }

  /**
   * Revoke access token (logout)
   */
  async revokeToken(
    instance: string,
    clientId: string,
    clientSecret: string,
    accessToken: string
  ): Promise<void> {
    const baseUrl = this.normalizeInstance(instance);

    const response = await fetch(`${baseUrl}/oauth/revoke`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        token: accessToken,
      }),
    });

    if (!response.ok) {
      logger.warn('Mastodon token revocation failed:', response.status);
      // Don't throw - revocation failure shouldn't block disconnect
    }
  }

  /**
   * Strip HTML tags from content
   */
  private stripHtml(html: string): string {
    // Replace <br> and </p> with newlines
    let text = html.replace(/<br\s*\/?>/gi, '\n');
    text = text.replace(/<\/p>/gi, '\n\n');

    // Remove all other HTML tags
    text = text.replace(/<[^>]*>/g, '');

    // Decode HTML entities
    text = text.replace(/&amp;/g, '&');
    text = text.replace(/&lt;/g, '<');
    text = text.replace(/&gt;/g, '>');
    text = text.replace(/&quot;/g, '"');
    text = text.replace(/&#39;/g, "'");
    text = text.replace(/&nbsp;/g, ' ');

    // Trim extra whitespace
    text = text.trim();

    return text;
  }

  /**
   * Extract instance domain from a full handle (user@instance)
   */
  extractInstance(handle: string): string | null {
    const parts = handle.split('@');
    if (parts.length === 2 && parts[1]) {
      return parts[1];
    }
    return null;
  }

  /**
   * Format a full handle from username and instance
   */
  formatHandle(username: string, instance: string): string {
    // Remove protocol and trailing slashes from instance
    const cleanInstance = instance
      .replace(/^https?:\/\//, '')
      .replace(/\/+$/, '');

    return `${username}@${cleanInstance}`;
  }
}

// Export singleton instance
export const mastodonClient = new MastodonClient();
