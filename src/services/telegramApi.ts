import { getAuth } from 'firebase/auth';
import { getApiBaseUrl, HeaderMap, readErrorBody } from './api';
import { appendPageParams, toPostsPage, fetchPostsUpTo, fetchAllPosts, PagedPost, PostsPage, PageParams } from './postPagination';

const NOT_AVAILABLE_MESSAGE = 'Telegram API not available';

export interface RequestOptions extends Omit<RequestInit, 'headers'> {
  headers?: HeaderMap;
}


/** A connected bot + channel, as returned by GET /telegram/accounts and POST /telegram/connect. */
export interface TelegramAccount {
  id?: string;
  accountId: string;
  handle?: string;
  botUsername?: string;
  channelId: string;
  channelTitle?: string;
  channelUsername?: string;
  channelType?: string;
  status?: string;
  isPrimary?: boolean;
  [field: string]: unknown;
}

export interface TelegramAccountLimits {
  current: number;
  limit: number;
  canAddMore: boolean;
}

export interface TelegramAccountsResponse {
  accounts: TelegramAccount[];
  limits: TelegramAccountLimits;
}

export interface TelegramConnectionResult {
  success?: boolean;
  account?: TelegramAccount;
  [field: string]: unknown;
}

export interface TelegramActionResult {
  success?: boolean;
  message?: string;
  [field: string]: unknown;
}

export interface AllPostsOptions {
  since?: string | Date | null;
  maxPosts?: number;
}

const errorMessageOf = (error: unknown): string | undefined => (error instanceof Error ? error.message : undefined);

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
    // Handle 404 - route not implemented yet
    if (response.status === 404) {
      throw new Error(NOT_AVAILABLE_MESSAGE);
    }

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

  // Return empty object for successful requests with no body
  return {} as T;
}

/**
 * Telegram API Service
 *
 * Handles Telegram account management (bot token + channel connection) and
 * reading posts published through Sidecar. Publishing runs on the backend.
 *
 * Telegram Bot API Documentation: https://core.telegram.org/bots/api
 */
export const telegramApiService = {
  /**
   * Connect a Telegram bot using bot token
   * @param botToken - Telegram bot token from @BotFather
   * @param channelId - Channel username (@channel) or chat ID (-100...)
   * @param isPrimary - Whether to set as primary account
   */
  async connectAccount(botToken: string, channelId: string, isPrimary: boolean = false): Promise<TelegramConnectionResult> {
    try {
      const result = await makeAuthenticatedRequest<TelegramConnectionResult>('/telegram/connect', {
        method: 'POST',
        body: JSON.stringify({
          botToken,
          channelId,
          isPrimary,
        }),
      });

      return result;
    } catch (error) {
      console.error('❌ Error connecting Telegram account:', error);
      throw error;
    }
  },

  /**
   * Get all connected Telegram accounts.
   * Never rejects: on error it resolves to an empty list that still allows adding one.
   * @param bustCache - Whether to bypass cache
   */
  async getAccounts(bustCache: boolean = false): Promise<TelegramAccountsResponse> {
    try {
      const endpoint = bustCache ? `/telegram/accounts?_t=${Date.now()}` : '/telegram/accounts';
      const result = await makeAuthenticatedRequest<{ accounts?: TelegramAccount[]; limits?: Partial<TelegramAccountLimits> }>(endpoint);

      const accounts = result.accounts || [];
      const current = accounts.length;
      const limit = result.limits?.limit || 1;

      return {
        accounts,
        limits: {
          current,
          limit,
          canAddMore: current < limit,
        },
      };
    } catch (error) {
      // Don't log error if Telegram API is just not available yet
      if (!errorMessageOf(error)?.includes('not available')) {
        console.error('❌ Error fetching Telegram accounts:', error);
      }
      // Return empty accounts with ability to add first one
      return {
        accounts: [],
        limits: { current: 0, limit: 1, canAddMore: true },
      };
    }
  },

  /**
   * Disconnect a Telegram account
   * @param accountId - Account ID to disconnect
   */
  async disconnectAccount(accountId: string): Promise<TelegramActionResult> {
    try {
      console.log('🔵 [telegramApi.disconnectAccount] Called with accountId:', accountId);
      console.log('🔵 [telegramApi.disconnectAccount] Request payload:', JSON.stringify({ accountId }));

      const result = await makeAuthenticatedRequest<TelegramActionResult>('/telegram/disconnect', {
        method: 'POST',
        body: JSON.stringify({ accountId }),
      });

      console.log('✅ [telegramApi.disconnectAccount] Success:', result);
      return result;
    } catch (error) {
      console.error('❌ [telegramApi.disconnectAccount] Error:', error);
      console.error('❌ [telegramApi.disconnectAccount] Error message:', errorMessageOf(error));
      console.error('❌ [telegramApi.disconnectAccount] Error stack:', error instanceof Error ? error.stack : undefined);
      throw error;
    }
  },

  /**
   * Set a Telegram account as primary
   * @param accountId - Account ID to set as primary
   */
  async setPrimaryAccount(accountId: string): Promise<TelegramActionResult> {
    try {
      const result = await makeAuthenticatedRequest<TelegramActionResult>('/telegram/set-primary', {
        method: 'POST',
        body: JSON.stringify({ accountId }),
      });
      return result;
    } catch (error) {
      console.error('❌ Error setting primary Telegram account:', error);
      throw error;
    }
  },

  /**
   * Get posts for a Telegram channel.
   * The Bot API can't read channel history, so these come from our database
   * (posts scheduled/published through Sidecar). Resolves to [] on error.
   * @param accountId - Account ID
   * @param limit - Max posts to return
   */
  async getPosts(accountId: string, limit: number = 100): Promise<PagedPost[]> {
    try {
      return await fetchPostsUpTo((id, opts) => this.getPostsPage(id, opts), accountId, limit);
    } catch (error) {
      console.error('❌ Error fetching Telegram posts:', error);
      // Return empty array on error to not break the UI
      return [];
    }
  },

  /**
   * Get one page of posts, newest first. Pass `before` (nextCursor) for older posts.
   */
  async getPostsPage(accountId: string, { limit = 50, before = null }: PageParams = {}): Promise<PostsPage> {
    try {
      const params = appendPageParams(
        new URLSearchParams({ accountId, channelType: 'telegram' }),
        { limit, before }
      );
      const result = await makeAuthenticatedRequest<Partial<PostsPage>>(`/posts?${params.toString()}`);
      return toPostsPage(result);
    } catch (error) {
      console.error('❌ Error fetching Telegram posts page:', error);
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
      console.error('❌ Error fetching all Telegram posts:', error);
      throw error;
    }
  },
};

export default telegramApiService;
