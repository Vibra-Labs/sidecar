import { getAuth } from 'firebase/auth';
import { getApiBaseUrl, applyImpersonationHeader, HeaderMap } from './api';
import { PageParams, PostsPage } from './postPagination';

export interface AccountLimits {
  current: number;
  limit: number;
  canAddMore: boolean;
}

export interface FacebookPage {
  id: string;
  name?: string;
  pictureUrl?: string;
  [field: string]: unknown;
}

export interface FacebookPagesResult {
  pages: FacebookPage[];
  count: number;
  limits: AccountLimits;
}

/** A post as the backend returns it from the Graph API. */
interface RawFacebookPost {
  id: string;
  message?: string;
  createdTime?: string;
  permalink?: string;
  fullPicture?: string;
  type?: string;
  reactions?: { summary?: { total_count?: number } };
  comments?: { summary?: { total_count?: number } };
  shares?: { count?: number };
}

/** A Facebook post in the shape the Analytics page expects. */
export interface FacebookPost {
  id: string;
  text: string;
  publishedAt?: string;
  url?: string;
  permalink?: string;
  mediaUrl?: string;
  mediaType?: string;
  metrics: {
    likes: number;
    replies: number;
    reposts: number;
    views: number;
  };
  channelType: 'facebook';
  [field: string]: unknown;
}

/** Loosely-shaped JSON body returned by the backend. */
export interface ApiResult {
  [field: string]: unknown;
}

type RequestOptions = Omit<RequestInit, 'headers'> & { headers?: HeaderMap };

interface ErrorBody {
  message?: string;
  error?: string;
  code?: string;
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
    let errorCode: string | undefined;
    try {
      const errorData: ErrorBody = await response.json();
      errorMessage = errorData.message || errorData.error || errorMessage;
      errorCode = errorData.code;
    } catch (parseError) {
      try {
        const errorText = await response.text();
        console.error('Non-JSON error response:', errorText.substring(0, 200));
        // Check for common HTML error responses
        if (errorText.includes('Cannot GET') || errorText.includes('Cannot POST')) {
          errorMessage = 'API endpoint not found. Please ensure the backend is deployed with the latest changes.';
        } else if (errorText.includes('<!DOCTYPE') || errorText.includes('<html')) {
          errorMessage = 'Server returned an HTML error page instead of JSON. The backend may need to be redeployed.';
        } else {
          errorMessage = `Server error (${response.status}): ${errorText.substring(0, 100)}`;
        }
      } catch (e) {
        console.error('Could not read error response');
        errorMessage = `Network error (${response.status}) - could not read response`;
      }
    }
    const err = new Error(errorMessage) as Error & { code?: string };
    if (errorCode) {
      err.code = errorCode;
    } else if (response.status === 401) {
      err.code = 'TOKEN_EXPIRED';
    }
    throw err;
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
 * Facebook API Service
 *
 * Handles all Facebook Pages-related API calls including:
 * - OAuth connection flow
 * - Page management
 * - Post retrieval
 */
export const facebookApiService = {
  /**
   * Start Facebook OAuth flow for Pages permissions.
   * Resolves to the backend response, which carries the `authorizationUrl` to redirect to.
   */
  async startAuth(): Promise<ApiResult> {
    try {
      // Build callback URL for OAuth - must be absolute URL for Facebook OAuth
      // getApiBaseUrl() returns relative '/api' on production, so we need to build absolute URL
      const baseUrl = getApiBaseUrl();
      const callbackUrl = baseUrl.startsWith('http')
        ? `${baseUrl}/facebook/callback`
        : `${window.location.origin}${baseUrl}/facebook/callback`;

      const result = await makeAuthenticatedRequest('/facebook/connect', {
        method: 'POST',
        body: JSON.stringify({ redirectUri: callbackUrl }),
      });

      return result;
    } catch (error) {
      console.error('❌ Error starting Facebook auth:', error);
      throw error;
    }
  },

  /**
   * Get all connected Facebook Pages
   */
  async getPages(bustCache: boolean = false): Promise<FacebookPagesResult> {
    try {
      const endpoint = bustCache ? `/facebook/pages?_t=${Date.now()}` : '/facebook/pages';
      const result = await makeAuthenticatedRequest<Partial<FacebookPagesResult>>(endpoint);

      return {
        pages: result.pages || [],
        count: result.count || 0,
        limits: result.limits || { current: result.count || 0, limit: 1, canAddMore: (result.count || 0) < 1 },
      };
    } catch (error) {
      console.error('❌ Error fetching Facebook pages:', error);
      throw error;
    }
  },

  /**
   * Set a page as primary
   */
  async setPrimaryPage(pageId: string): Promise<ApiResult> {
    try {
      const result = await makeAuthenticatedRequest(`/facebook/pages/${pageId}/set-primary`, {
        method: 'POST',
      });

      return result;
    } catch (error) {
      console.error('❌ Error setting primary Facebook page:', error);
      throw error;
    }
  },

  /**
   * Disconnect a Facebook Page
   */
  async disconnectPage(pageId: string): Promise<ApiResult> {
    try {
      const result = await makeAuthenticatedRequest(`/facebook/pages/${pageId}`, {
        method: 'DELETE',
      });

      return result;
    } catch (error) {
      console.error('❌ Error disconnecting Facebook page:', error);
      throw error;
    }
  },

  /**
   * Get posts from a Facebook Page
   */
  async getPagePosts(pageId: string, limit: number = 100): Promise<FacebookPost[]> {
    const cacheKey = `sidecar_fb_posts_${pageId}`;
    try {
      const result = await makeAuthenticatedRequest<{ posts?: RawFacebookPost[] }>(`/facebook/pages/${pageId}/posts?limit=${limit}`);

      // Transform posts to match the format expected by Analytics page
      const posts = (result.posts || []).map((post): FacebookPost => ({
        id: post.id,
        text: post.message || '',
        publishedAt: post.createdTime,
        url: post.permalink,
        permalink: post.permalink,
        mediaUrl: post.fullPicture,
        mediaType: post.type,
        metrics: {
          likes: post.reactions?.summary?.total_count || 0,
          replies: post.comments?.summary?.total_count || 0,
          reposts: post.shares?.count || 0,
          views: 0, // Facebook doesn't provide view counts for regular posts
        },
        channelType: 'facebook',
      }));

      try {
        localStorage.setItem(cacheKey, JSON.stringify({ posts, timestamp: Date.now() }));
      } catch (storageErr) {
        // Quota exceeded or private browsing
      }

      return posts;
    } catch (error) {
      console.error('❌ Error fetching Facebook page posts:', error);
      throw error;
    }
  },

  /**
   * Get cached Facebook posts from previous successful fetches
   */
  getCachedPagePosts(pageId: string): FacebookPost[] | null {
    try {
      const raw = localStorage.getItem(`sidecar_fb_posts_${pageId}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed?.posts) ? parsed.posts : null;
    } catch {
      return null;
    }
  },

  /**
   * Page-shaped wrapper for Facebook posts. Facebook posts are fetched live (not archived
   * in Firestore), so there is only ever one page: nextCursor is always null.
   */
  async getPostsPage(pageId: string, { limit = 50, before = null }: PageParams = {}): Promise<PostsPage<FacebookPost>> {
    if (before) {
      return { posts: [], nextCursor: null };
    }
    const posts = await this.getPagePosts(pageId, limit);
    return { posts, nextCursor: null };
  },

  /**
   * Get all available Facebook posts (single live fetch), optionally stopping at `since`
   */
  async getAllPosts(
    pageId: string,
    { since = null, maxPosts = 5000 }: { since?: string | Date | null; maxPosts?: number } = {}
  ): Promise<FacebookPost[]> {
    const { posts } = await this.getPostsPage(pageId, { limit: Math.min(maxPosts, 100) });
    if (!since) return posts;
    const sinceTime = new Date(since).getTime();
    return posts.filter((post) => new Date(post.publishedAt || '').getTime() >= sinceTime);
  },
};

export default facebookApiService;
