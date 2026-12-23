import { getAuth } from 'firebase/auth';
import { getApiBaseUrl, applyImpersonationHeader, HeaderMap } from './api';
import { appendPageParams, toPostsPage, fetchPostsUpTo, fetchAllPosts, PagedPost, PageParams, PostsPage } from './postPagination';

// Instagram OAuth Configuration - Uses Instagram Direct Login (Platform API)
// Instagram App ID is different from Facebook App ID
const INSTAGRAM_APP_ID: string = process.env.REACT_APP_INSTAGRAM_APP_ID || '';
// Register this URL in the Meta dashboard for every domain that serves the app
const INSTAGRAM_REDIRECT_URI: string = `${window.location.origin}/auth/instagram/callback`;

export interface AccountLimits {
  current: number;
  limit: number;
  canAddMore: boolean;
}

export interface InstagramAccount {
  id?: string;
  accountId?: string;
  username?: string;
  name?: string;
  profilePictureUrl?: string;
  [field: string]: unknown;
}

export interface InstagramAccountsResult {
  accounts: InstagramAccount[];
  limits: AccountLimits;
}

/** Loosely-shaped JSON body returned by the backend. */
export interface ApiResult {
  [field: string]: unknown;
}

type RequestOptions = Omit<RequestInit, 'headers'> & { headers?: HeaderMap };

interface ErrorBody {
  message?: string;
  error?: string;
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

// Helper function to make authenticated requests
async function makeAuthenticatedRequest<T = ApiResult>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const token = await getAuthToken();

  const headers = applyImpersonationHeader({
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`,
    ...options.headers,
  });

  const url = `${getApiBaseUrl()}${endpoint}`;

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (!response.ok) {
    let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
    try {
      const errorData: ErrorBody = await response.json();
      errorMessage = errorData.message || errorData.error || errorMessage;
    } catch (parseError) {
      try {
        const errorText = await response.text();
        console.error('Non-JSON error response:', errorText.substring(0, 200));
      } catch (e) {
        console.error('Could not read error response');
      }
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
 * Instagram API Service
 *
 * Handles all Instagram-related API calls including:
 * - OAuth authentication
 * - Account connection/disconnection
 * - Post syncing
 * - Account management
 *
 * NOTE: Only Business and Creator accounts are supported.
 * Personal accounts do not have API access since the Basic Display API
 * was deprecated in December 2024.
 */
export const instagramApiService = {
  /**
   * Start Instagram OAuth flow via Instagram Direct Login (Platform API)
   * This allows direct authentication without requiring a Facebook Page
   * Launched July 2024 - supports Business and Creator accounts
   */
  startAuth(isPrimary: boolean = false): { authorizationUrl: string; state: string } {
    if (!INSTAGRAM_APP_ID) {
      throw new Error('REACT_APP_INSTAGRAM_APP_ID is not set');
    }

    // Store state for CSRF protection
    const state = Math.random().toString(36).substring(2, 15);
    sessionStorage.setItem('instagram_oauth_state', state);
    sessionStorage.setItem('instagram_is_primary', isPrimary.toString());

    // Use Instagram Direct Login (Platform API) - no Facebook Page required
    const authUrl = new URL('https://api.instagram.com/oauth/authorize');
    authUrl.searchParams.set('client_id', INSTAGRAM_APP_ID); // Use Instagram App ID, not Facebook App ID
    authUrl.searchParams.set('redirect_uri', INSTAGRAM_REDIRECT_URI);
    // Instagram Platform API scopes (different from Facebook Login scopes)
    authUrl.searchParams.set('scope', 'instagram_business_basic,instagram_business_content_publish');
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('state', state);

    return {
      authorizationUrl: authUrl.toString(),
      state,
    };
  },

  /**
   * Complete OAuth flow by exchanging code for token and connecting account
   */
  async completeAuth(code: string, state: string | null): Promise<ApiResult> {
    // Validate state
    const storedState = sessionStorage.getItem('instagram_oauth_state');

    if (state !== storedState) {
      throw new Error('Invalid OAuth state - possible CSRF attack');
    }

    const isPrimary = sessionStorage.getItem('instagram_is_primary') === 'true';

    // Clean up
    sessionStorage.removeItem('instagram_oauth_state');
    sessionStorage.removeItem('instagram_is_primary');

    try {
      // Exchange code for token on backend
      const result = await makeAuthenticatedRequest('/instagram/connect', {
        method: 'POST',
        body: JSON.stringify({
          code,
          redirectUri: INSTAGRAM_REDIRECT_URI,
          isPrimary,
        }),
      });

      return result;
    } catch (error) {
      console.error('Error completing Instagram OAuth:', error);
      throw error;
    }
  },

  /**
   * Get all connected Instagram accounts
   */
  async getAccounts(bustCache: boolean = false): Promise<InstagramAccountsResult> {
    try {
      const endpoint = bustCache ? `/instagram/accounts?_t=${Date.now()}` : '/instagram/accounts';
      const result = await makeAuthenticatedRequest<Partial<InstagramAccountsResult>>(endpoint);

      return {
        accounts: result.accounts || [],
        limits: result.limits || { current: 0, limit: 1, canAddMore: false },
      };
    } catch (error) {
      console.error('❌ Error fetching Instagram accounts:', error);
      throw error;
    }
  },

  /**
   * Disconnect an Instagram account
   */
  async disconnectAccount(accountId: string): Promise<ApiResult> {
    try {
      const result = await makeAuthenticatedRequest('/instagram/disconnect', {
        method: 'POST',
        body: JSON.stringify({ accountId }),
      });

      return result;
    } catch (error) {
      console.error('❌ Error disconnecting Instagram account:', error);
      throw error;
    }
  },

  /**
   * Set an Instagram account as primary
   */
  async setPrimaryAccount(accountId: string): Promise<ApiResult> {
    try {
      const result = await makeAuthenticatedRequest('/instagram/set-primary', {
        method: 'POST',
        body: JSON.stringify({ accountId }),
      });
      return result;
    } catch (error) {
      console.error('❌ Error setting primary Instagram account:', error);
      throw error;
    }
  },

  /**
   * Sync posts from Instagram
   */
  async syncPosts(accountId: string, sinceDays: number = 30): Promise<ApiResult> {
    try {
      const result = await makeAuthenticatedRequest('/instagram/sync', {
        method: 'POST',
        body: JSON.stringify({ accountId, sinceDays }),
      });

      return result;
    } catch (error) {
      console.error('❌ Error syncing Instagram posts:', error);
      throw error;
    }
  },

  /**
   * Get posts for an Instagram account.
   * Returns the response object ({ posts }) for backwards compatibility.
   */
  async getPosts(accountId: string, limit: number = 100): Promise<{ posts: PagedPost[] }> {
    try {
      const posts = await fetchPostsUpTo((id, opts) => this.getPostsPage(id, opts), accountId, limit);
      return { posts };
    } catch (error) {
      console.error('❌ Error fetching Instagram posts:', error);
      throw error;
    }
  },

  /**
   * Get one page of posts, newest first. Pass `before` (nextCursor) for older posts.
   */
  async getPostsPage(accountId: string, { limit = 50, before = null }: PageParams = {}): Promise<PostsPage> {
    try {
      const params = appendPageParams(
        new URLSearchParams({ accountId, channelType: 'instagram' }),
        { limit, before }
      );
      const result = await makeAuthenticatedRequest<{ posts?: PagedPost[]; nextCursor?: string | null }>(`/posts?${params.toString()}`);
      return toPostsPage(result);
    } catch (error) {
      console.error('❌ Error fetching Instagram posts page:', error);
      throw error;
    }
  },

  /**
   * Get the full post archive (newest first), optionally stopping at `since`
   */
  async getAllPosts(
    accountId: string,
    { since = null, maxPosts = 5000 }: { since?: string | Date | null; maxPosts?: number } = {}
  ): Promise<PagedPost[]> {
    try {
      return await fetchAllPosts((id, opts) => this.getPostsPage(id, opts), accountId, { since, maxPosts });
    } catch (error) {
      console.error('❌ Error fetching all Instagram posts:', error);
      throw error;
    }
  },
};

export default instagramApiService;
