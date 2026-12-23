import { getAuth } from 'firebase/auth';
import { getApiBaseUrl, HeaderMap, readErrorBody } from './api';
import { appendPageParams, toPostsPage, fetchPostsUpTo, fetchAllPosts, PagedPost, PostsPage, PageParams } from './postPagination';

export interface RequestOptions extends Omit<RequestInit, 'headers'> {
  headers?: HeaderMap;
}


export interface BlueskyAccount {
  accountId?: string;
  handle?: string;
  isPrimary?: boolean;
  [field: string]: unknown;
}

export interface BlueskyAccountLimits {
  current: number;
  limit: number;
  canAddMore: boolean;
}

export interface BlueskyAccountsResult {
  accounts: BlueskyAccount[];
  limits: BlueskyAccountLimits;
}

export interface BlueskyConnectResult {
  success?: boolean;
  account?: BlueskyAccount;
  [field: string]: unknown;
}

export interface BlueskySyncResult {
  fetched?: { posts?: number };
  [field: string]: unknown;
}

export interface BlueskyActionResult {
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

  // If response is ok but not JSON, log it for debugging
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
 * Bluesky API Service
 *
 * Handles all Bluesky-related API calls including:
 * - Account connection/disconnection
 * - Post syncing
 * - Account management
 */
export const blueskyApiService = {
  /**
   * Connect a Bluesky account using app password
   * @param identifier - Bluesky handle (e.g., 'user.bsky.social') or email
   * @param appPassword - App password generated from Bluesky settings
   * @param isPrimary - Whether to set as primary account
   */
  async connectAccount(identifier: string, appPassword: string, isPrimary: boolean = false): Promise<BlueskyConnectResult> {
    try {
      const result = await makeAuthenticatedRequest<BlueskyConnectResult>('/bluesky/connect', {
        method: 'POST',
        body: JSON.stringify({ identifier, appPassword, isPrimary }),
      });

      return result;
    } catch (error) {
      console.error('❌ Error connecting Bluesky account:', error);
      throw error;
    }
  },

  /**
   * Get all connected Bluesky accounts
   */
  async getAccounts(bustCache: boolean = false): Promise<BlueskyAccountsResult> {
    try {
      const endpoint = bustCache ? `/bluesky/accounts?_t=${Date.now()}` : '/bluesky/accounts';
      const result = await makeAuthenticatedRequest<Partial<BlueskyAccountsResult>>(endpoint);

      return {
        accounts: result.accounts || [],
        limits: result.limits || { current: 0, limit: 1, canAddMore: false },
      };
    } catch (error) {
      console.error('❌ Error fetching Bluesky accounts:', error);
      throw error;
    }
  },

  /**
   * Disconnect a Bluesky account
   */
  async disconnectAccount(accountId: string): Promise<BlueskyActionResult> {
    try {
      const result = await makeAuthenticatedRequest<BlueskyActionResult>(`/bluesky/disconnect/${accountId}`, {
        method: 'POST',
      });

      return result;
    } catch (error) {
      console.error('❌ Error disconnecting Bluesky account:', error);
      throw error;
    }
  },

  /**
   * Set a Bluesky account as primary
   */
  async setPrimaryAccount(accountId: string): Promise<BlueskyActionResult> {
    try {
      const result = await makeAuthenticatedRequest<BlueskyActionResult>(`/bluesky/accounts/${accountId}/primary`, {
        method: 'PUT',
      });
      return result;
    } catch (error) {
      console.error('❌ Error setting primary Bluesky account:', error);
      throw error;
    }
  },

  /**
   * Sync posts from Bluesky
   */
  async syncPosts(accountId: string, sinceDays: number = 7): Promise<BlueskySyncResult> {
    try {
      const result = await makeAuthenticatedRequest<BlueskySyncResult>('/bluesky/sync', {
        method: 'POST',
        body: JSON.stringify({ accountId, sinceDays }),
      });

      return result;
    } catch (error) {
      console.error('❌ Error syncing Bluesky posts:', error);
      throw error;
    }
  },

  /**
   * Get up to `limit` newest posts for a Bluesky account.
   * Resolves to [] on error so the UI keeps rendering.
   */
  async getPosts(accountId: string, limit: number = 100): Promise<PagedPost[]> {
    try {
      return await fetchPostsUpTo((id, opts) => this.getPostsPage(id, opts), accountId, limit);
    } catch (error) {
      console.error('❌ Error fetching Bluesky posts:', error);
      // Return empty array on error to not break the UI
      return [];
    }
  },

  /**
   * Get one page of posts, newest first. Pass `before` (nextCursor) for older posts.
   */
  async getPostsPage(accountId: string, { limit = 50, before = null }: PageParams = {}): Promise<PostsPage> {
    try {
      const params = appendPageParams(new URLSearchParams({ accountId }), { limit, before });
      const result = await makeAuthenticatedRequest<Partial<PostsPage>>(`/bluesky/posts?${params.toString()}`);
      return toPostsPage(result);
    } catch (error) {
      console.error('❌ Error fetching Bluesky posts page:', error);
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
      console.error('❌ Error fetching all Bluesky posts:', error);
      throw error;
    }
  },
};

export default blueskyApiService;
