import { getAuth } from 'firebase/auth';
import { getApiBaseUrl, HeaderMap } from './api';
import { appendPageParams, toPostsPage, fetchPostsUpTo, fetchAllPosts, PagedPost, PostsPage } from './postPagination';
import { downloadCSV } from '../utils/csv';

// Configuration: align with firebase.ts by using REACT_APP_USE_EMULATORS
const USE_EMULATORS: boolean = String(process.env.REACT_APP_USE_EMULATORS).toLowerCase() === 'true';

export interface RequestOptions extends Omit<RequestInit, 'headers'> {
  headers?: HeaderMap;
}

/** Error thrown for non-2xx responses; keeps the server's error code and HTTP status. */
export interface ThreadsApiError extends Error {
  code?: string;
  status?: number;
}

interface ApiErrorBody {
  message?: string;
  error?: string;
  code?: string;
}

export interface ThreadsAccount {
  accountId: string;
  handle?: string;
  isPrimary?: boolean;
  [field: string]: unknown;
}

export interface ThreadsAccountLimits {
  current: number;
  max: number;
  canAddMore: boolean;
}

export interface ThreadsAccountsResult {
  accounts: ThreadsAccount[];
  limits: ThreadsAccountLimits;
}

export interface ThreadsAuthStartResult {
  authorizationUrl?: string;
  authUrl?: string;
  [field: string]: unknown;
}

export interface ThreadsSyncResult {
  fetched?: { posts?: number };
  [field: string]: unknown;
}

export interface ThreadsActionResult {
  success?: boolean;
  message?: string;
  [field: string]: unknown;
}

export interface ThreadsMigrationResult extends ThreadsActionResult {
  migratedCount?: number;
}

export interface ThreadsPageOptions {
  limit?: number;
  before?: string | Date | null;
  after?: string | null;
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
    // Always use real token - Firebase Auth works with emulators
    return await user.getIdToken(true);
  } catch (error) {
    console.error('Failed to get fresh ID token:', error);
    throw new Error('Authentication token expired. Please refresh the page.');
  }
}

// Helper function to get impersonation session ID from sessionStorage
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

  // Add impersonation session header if present
  if (impersonationSessionId) {
    headers['x-impersonation-session'] = impersonationSessionId;
  }

  const response = await fetch(`${getApiBaseUrl()}${endpoint}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
    let errorCode: string | undefined;
    try {
      const errorData: ApiErrorBody = await response.json();
      errorMessage = errorData.message || errorData.error || errorMessage;
      errorCode = errorData.code;
      console.error('🔴 API Error Response:', {
        status: response.status,
        statusText: response.statusText,
        endpoint,
        errorData
      });
    } catch (parseError) {
      console.error('🔴 Failed to parse error response:', parseError);
      errorMessage = 'Network error - could not parse response';
    }
    const error: ThreadsApiError = new Error(errorMessage);
    error.code = errorCode;
    error.status = response.status;
    throw error;
  }

  // Check if response has content
  const contentType = response.headers.get('content-type');
  if (contentType && contentType.includes('application/json')) {
    return response.json();
  }

  // Return empty object for successful DELETE requests with no body
  return {} as T;
}

// New Threads API service for v2 backend
export const threadsApiService = {
  // Start OAuth flow to connect Threads account
  async startThreadsAuth(isPrimary: boolean = false): Promise<ThreadsAuthStartResult> {
    try {
      // Use the current origin (localhost or your deployed domain)
      // This ensures the callback works from any domain
      const callbackUri = USE_EMULATORS
        ? `${getApiBaseUrl()}/auth/threads/callback`
        : `${window.location.origin}/api/auth/threads/callback`;

      // Use original endpoint with multi-account support
      const result = await makeAuthenticatedRequest<ThreadsAuthStartResult>('/auth/threads/start', {
        method: 'POST',
        body: JSON.stringify({
          redirectUri: callbackUri,
          isPrimary
        }),
      });

      return result;
    } catch (error) {
      console.error('Error starting Threads auth v2:', error);
      throw error;
    }
  },

  // Get user's linked Threads accounts with limits info
  async getAccounts(bustCache: boolean = false): Promise<ThreadsAccountsResult> {
    try {
      // Add cache-busting timestamp to force fresh data from server
      const endpoint = bustCache ? `/accounts?_t=${Date.now()}` : '/accounts';

      const result = await makeAuthenticatedRequest<Partial<ThreadsAccountsResult>>(endpoint);

      return {
        accounts: result.accounts || [],
        limits: result.limits || { current: 0, max: 1, canAddMore: false }
      };
    } catch (error) {
      console.error('❌ Error getting accounts:', error);
      throw error;
    }
  },

  // Set account as primary
  async setPrimaryAccount(accountId: string): Promise<ThreadsActionResult> {
    try {
      const result = await makeAuthenticatedRequest<ThreadsActionResult>(`/accounts/${accountId}/primary`, {
        method: 'PUT',
      });
      return result;
    } catch (error) {
      console.error('Error setting primary account:', error);
      throw error;
    }
  },

  // Sync posts from Threads API
  async syncPosts(accountId: string, sinceDays: number = 90): Promise<ThreadsSyncResult> {
    try {
      const result = await makeAuthenticatedRequest<ThreadsSyncResult>('/threads/sync', {
        method: 'POST',
        body: JSON.stringify({ accountId, sinceDays }),
      });
      return result;
    } catch (error) {
      console.error('Error syncing posts:', error);
      throw error;
    }
  },

  // Get up to `limit` newest posts from Firestore (pages internally past 500)
  async getPosts(accountId: string, limit: number = 200, after: string | null = null): Promise<PagedPost[]> {
    try {
      return await fetchPostsUpTo((id, opts) => this.getPostsPage(id, { ...opts, after }), accountId, limit);
    } catch (error) {
      console.error('Error getting posts:', error);
      throw error;
    }
  },

  // Get one page of posts, newest first. Pass `before` (nextCursor) for older posts.
  async getPostsPage(
    accountId: string,
    { limit = 50, before = null, after = null }: ThreadsPageOptions = {}
  ): Promise<PostsPage> {
    try {
      const params = appendPageParams(new URLSearchParams({ accountId }), { limit, before });
      if (after) params.append('after', after);

      const result = await makeAuthenticatedRequest<Partial<PostsPage>>(`/posts?${params.toString()}`);
      return toPostsPage(result);
    } catch (error) {
      console.error('Error getting posts page:', error);
      throw error;
    }
  },

  // Get the full post archive (newest first), optionally stopping at `since`
  async getAllPosts(accountId: string, { since = null, maxPosts = 5000 }: AllPostsOptions = {}): Promise<PagedPost[]> {
    try {
      return await fetchAllPosts((id, opts) => this.getPostsPage(id, opts), accountId, { since, maxPosts });
    } catch (error) {
      console.error('Error getting all posts:', error);
      throw error;
    }
  },

  // Export data to CSV
  exportToCSV(data: Record<string, unknown>[], filename: string): void {
    downloadCSV(data, filename);
  },

  // Disconnect Threads account
  async disconnectAccount(accountId: string): Promise<ThreadsActionResult> {
    try {
      if (!accountId) {
        throw new Error('Account ID is required to disconnect');
      }

      const result = await makeAuthenticatedRequest<ThreadsActionResult>(`/accounts/${accountId}`, {
        method: 'DELETE'
      });

      return result;
    } catch (error) {
      console.error('Error disconnecting account:', error);
      throw error;
    }
  },

  // Migrate OAuth states to user subcollections
  async migrateOAuthStates(): Promise<ThreadsMigrationResult> {
    try {
      const result = await makeAuthenticatedRequest<ThreadsMigrationResult>('/cleanup/oauth-states-migration', {
        method: 'POST'
      });
      return result;
    } catch (error) {
      console.error('Error during OAuth states migration:', error);
      throw error;
    }
  },
};

export default threadsApiService;
