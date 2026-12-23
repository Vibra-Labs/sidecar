import { getAuth } from 'firebase/auth';
import { getAbsoluteApiUrl, getApiBaseUrl, HeaderMap, readErrorBody } from './api';
import { appendPageParams, toPostsPage, fetchPostsUpTo, fetchAllPosts, PagedPost, PostsPage, PageParams } from './postPagination';

export interface RequestOptions extends Omit<RequestInit, 'headers'> {
  headers?: HeaderMap;
}


export interface MastodonAccount {
  accountId?: string;
  handle?: string;
  instance?: string;
  isPrimary?: boolean;
  [field: string]: unknown;
}

export interface MastodonAccountLimits {
  current: number;
  limit: number;
  canAddMore: boolean;
}

export interface MastodonAccountsResult {
  accounts: MastodonAccount[];
  limits: MastodonAccountLimits;
}

export interface MastodonAuthStartResult {
  authorizationUrl?: string;
  [field: string]: unknown;
}

export interface MastodonSyncResult {
  fetched?: { posts?: number };
  [field: string]: unknown;
}

export interface MastodonActionResult {
  success?: boolean;
  message?: string;
  [field: string]: unknown;
}

export interface AllPostsOptions {
  since?: string | Date | null;
  maxPosts?: number;
}

// Helper function to get auth token
async function getAuthToken(): Promise<string> {
  const auth = getAuth();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('User not authenticated');
  }

  try {
    return await user.getIdToken(true);
  } catch (error) {
    console.error('Failed to get fresh ID token:', error);
    throw new Error('Authentication token expired. Please refresh the page.');
  }
}

// Helper function to get impersonation session ID
function getImpersonationSessionId(): string | null {
  try {
    const impersonation = sessionStorage.getItem('impersonation');
    if (impersonation) {
      const parsed: { sessionId?: string } = JSON.parse(impersonation);
      return parsed.sessionId || null;
    }
  } catch (error) {
    console.error('Error getting impersonation session ID:', error);
  }
  return null;
}

// Helper function to make authenticated requests
async function makeAuthenticatedRequest<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const token = await getAuthToken();
  const impersonationSessionId = getImpersonationSessionId();

  const headers: HeaderMap = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`,
    ...options.headers,
  };

  if (impersonationSessionId) {
    headers['x-impersonation-session'] = impersonationSessionId;
  }

  const url = `${getApiBaseUrl()}${endpoint}`;

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (!response.ok) {
    let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
    const { text, json } = await readErrorBody(response);
    if (json) {
      errorMessage = json.message || json.error || errorMessage;
    } else {
      console.error('Non-JSON error response:', text.substring(0, 200));
      errorMessage = 'Network error - could not parse response';
    }
    throw new Error(errorMessage);
  }

  const contentType = response.headers.get('content-type');
  if (contentType && contentType.includes('application/json')) {
    return response.json();
  }

  const text = await response.text();
  console.error('Non-JSON successful response:', {
    url: response.url,
    status: response.status,
    contentType,
    preview: text.substring(0, 200)
  });
  throw new Error(`Expected JSON response but got ${contentType || 'unknown content type'}`);
}

/**
 * Mastodon API Service
 *
 * Handles all Mastodon-related API calls including:
 * - OAuth authentication flow
 * - Account connection/disconnection
 * - Post syncing
 * - Account management
 *
 * Note: Mastodon is federated, so instance URL is required for all operations.
 */
export const mastodonApiService = {
  /**
   * Start OAuth flow for a Mastodon instance
   * @param instance - Mastodon instance URL (e.g., 'mastodon.social')
   * @param isPrimary - Whether to set as primary account
   * @returns Authorization URL to redirect user to
   */
  async startAuth(instance: string, isPrimary: boolean = false): Promise<MastodonAuthStartResult> {
    try {
      // Use the backend callback URL for OAuth redirect
      const redirectUri = getAbsoluteApiUrl('/mastodon/callback');

      const result = await makeAuthenticatedRequest<MastodonAuthStartResult>('/mastodon/start', {
        method: 'POST',
        body: JSON.stringify({ instance, redirectUri, isPrimary }),
      });

      return result;
    } catch (error) {
      console.error('❌ Error starting Mastodon OAuth:', error);
      throw error;
    }
  },

  /**
   * Get all connected Mastodon accounts
   * @param bustCache - Whether to bypass cache
   */
  async getAccounts(bustCache: boolean = false): Promise<MastodonAccountsResult> {
    try {
      const endpoint = bustCache ? `/mastodon/accounts?_t=${Date.now()}` : '/mastodon/accounts';
      const result = await makeAuthenticatedRequest<Partial<MastodonAccountsResult>>(endpoint);

      return {
        accounts: result.accounts || [],
        limits: result.limits || { current: 0, limit: 1, canAddMore: false },
      };
    } catch (error) {
      console.error('❌ Error fetching Mastodon accounts:', error);
      throw error;
    }
  },

  /**
   * Disconnect a Mastodon account
   * @param accountId - Account ID to disconnect
   */
  async disconnectAccount(accountId: string): Promise<MastodonActionResult> {
    try {
      const result = await makeAuthenticatedRequest<MastodonActionResult>(`/mastodon/disconnect/${accountId}`, {
        method: 'POST',
      });

      return result;
    } catch (error) {
      console.error('❌ Error disconnecting Mastodon account:', error);
      throw error;
    }
  },

  /**
   * Set a Mastodon account as primary
   * @param accountId - Account ID to set as primary
   */
  async setPrimaryAccount(accountId: string): Promise<MastodonActionResult> {
    try {
      const result = await makeAuthenticatedRequest<MastodonActionResult>(`/mastodon/accounts/${accountId}/primary`, {
        method: 'PUT',
      });
      return result;
    } catch (error) {
      console.error('❌ Error setting primary Mastodon account:', error);
      throw error;
    }
  },

  /**
   * Sync posts from Mastodon
   * @param accountId - Account ID to sync
   * @param sinceDays - Number of days to sync back
   */
  async syncPosts(accountId: string, sinceDays: number = 7): Promise<MastodonSyncResult> {
    try {
      const result = await makeAuthenticatedRequest<MastodonSyncResult>('/mastodon/sync', {
        method: 'POST',
        body: JSON.stringify({ accountId, sinceDays }),
      });

      return result;
    } catch (error) {
      console.error('❌ Error syncing Mastodon posts:', error);
      throw error;
    }
  },

  /**
   * Get up to `limit` newest posts for a Mastodon account.
   * Resolves to [] on error so the UI keeps rendering.
   */
  async getPosts(accountId: string, limit: number = 100): Promise<PagedPost[]> {
    try {
      return await fetchPostsUpTo((id, opts) => this.getPostsPage(id, opts), accountId, limit);
    } catch (error) {
      console.error('❌ Error fetching Mastodon posts:', error);
      return [];
    }
  },

  /**
   * Get one page of posts, newest first. Pass `before` (nextCursor) for older posts.
   */
  async getPostsPage(accountId: string, { limit = 50, before = null }: PageParams = {}): Promise<PostsPage> {
    try {
      const params = appendPageParams(new URLSearchParams({ accountId }), { limit, before });
      const result = await makeAuthenticatedRequest<Partial<PostsPage>>(`/mastodon/posts?${params.toString()}`);
      return toPostsPage(result);
    } catch (error) {
      console.error('❌ Error fetching Mastodon posts page:', error);
      throw error;
    }
  },

  /**
   * Get the full post archive (newest first), optionally stopping at `since`
   */
  async getAllPosts(accountId: string, { since = null, maxPosts = 5000 }: AllPostsOptions = {}): Promise<PagedPost[]> {
    try {
      return await fetchAllPosts((id, opts) => this.getPostsPage(id, opts), accountId, { since, maxPosts });
    } catch (error) {
      console.error('❌ Error fetching all Mastodon posts:', error);
      throw error;
    }
  },

  /**
   * Cleanup duplicate posts for a Mastodon account.
   * Resolves to null on error (callers fire and forget).
   */
  async cleanupDuplicates(accountId: string): Promise<MastodonActionResult | null> {
    try {
      const result = await makeAuthenticatedRequest<MastodonActionResult>('/mastodon/posts/cleanup', {
        method: 'POST',
        body: JSON.stringify({ accountId }),
      });
      console.log('🧹 Mastodon cleanup result:', result);
      return result;
    } catch (error) {
      console.error('❌ Error cleaning up Mastodon posts:', error);
      return null;
    }
  },
};

export default mastodonApiService;
