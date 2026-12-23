import { auth } from './firebase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logger } from './logger';
import { ApiError } from './apiError';
import { cacheService, CacheKeys, CacheTTL } from './cache';
import {
  asArray,
  asRecord,
  asString,
  buildDashboardStats,
  EngagementTrend,
  normalizeAccount,
  normalizeBestTimes,
  normalizeEmailPreferences,
  normalizeEngagementTrend,
  normalizeFollowerHistory,
  normalizePlatformLimits,
  normalizePost,
  normalizePostingRecommendations,
  normalizePredictionsSummary,
  normalizeQueueStatus,
  normalizeScheduledPost,
  normalizeViolations,
} from './normalizers';
import {
  BestTimesResult,
  BrandSetupStatus,
  DashboardStats,
  EmailPreferences,
  EmailPreferencesUpdate,
  FollowerHistory,
  GeneratedPost,
  GeneratePostParams,
  ImproveTextParams,
  ImproveTextResult,
  Platform,
  PlatformLimitsMap,
  Post,
  PostingRecommendations,
  PostMedia,
  PostsPage,
  PostValidationResult,
  PredictionsSummary,
  PublishResult,
  QueueStatus,
  ScheduledPost,
  ScheduledPostPatch,
  ThreadsAccount,
  UserProfile,
  ValidatePostParams,
} from '../types';

// Re-exports so existing `import { Post } from '../services/api'` keeps working
export * from '../types';
export { ApiError, isApiError, getErrorMessage } from './apiError';
export type { ApiErrorCode } from './apiError';

// Default timeout for API requests (15 seconds)
const DEFAULT_TIMEOUT_MS = 15000;
// AI generation and immediate publishing can take a while
const LONG_TIMEOUT_MS = 60000;

// Retry configuration (GET requests only)
const DEFAULT_MAX_RETRIES = 3;
const INITIAL_RETRY_DELAY_MS = 1000;

// API Base URL configuration
const getApiBase = (): string => {
  // Use environment variable if set, otherwise a placeholder
  const customUrl = process.env.EXPO_PUBLIC_API_URL;
  if (customUrl) {
    return customUrl;
  }

  // Production API URL (routes are mounted at /api/<route> on the backend)
  return 'https://your-project-id.web.app/api';
};

const API_BASE = getApiBase();

interface StoredImpersonation {
  sessionId: string | null;
  /** Impersonated user's uid (same shape as the web ImpersonationContext state). */
  targetUserId: string | null;
}

// Read the admin impersonation state from AsyncStorage
const readImpersonation = async (): Promise<StoredImpersonation | null> => {
  try {
    const impersonation = await AsyncStorage.getItem('impersonation');
    if (impersonation) {
      const parsed = asRecord(JSON.parse(impersonation));
      return {
        sessionId: asString(parsed.sessionId) ?? null,
        targetUserId: asString(parsed.targetUserId) ?? null,
      };
    }
  } catch (error) {
    logger.error('API', 'Failed to read impersonation session:', error);
  }
  return null;
};

const getImpersonationSessionId = async (): Promise<string | null> =>
  (await readImpersonation())?.sessionId ?? null;

// Build auth headers for API requests
const getAuthHeaders = async (): Promise<Record<string, string>> => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  try {
    const token = await auth.currentUser?.getIdToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  } catch (error) {
    logger.error('API', 'Failed to get auth token:', error);
  }

  const sessionId = await getImpersonationSessionId();
  if (sessionId) {
    headers['x-impersonation-session'] = sessionId;
  }

  return headers;
};

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/**
 * Fetch with timeout wrapper
 * Aborts the request if it takes longer than the specified timeout
 */
async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeout: number = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
    logger.warn('API', `Request timed out after ${timeout}ms: ${url}`);
  }, timeout);

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } catch (error: unknown) {
    if (isAbortError(error)) {
      throw new ApiError('The request timed out. Please try again.', 0, 'TIMEOUT');
    }
    throw ApiError.fromUnknown(error, 'Network request failed');
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Retry on network errors, 5xx and 429 responses
 */
function isRetryableStatus(status: number): boolean {
  return (status >= 500 && status < 600) || status === 429;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fetch with retry logic
 * Retries on network errors and 5xx responses with exponential backoff
 */
async function fetchWithRetry(
  url: string,
  options: RequestInit,
  maxRetries: number = DEFAULT_MAX_RETRIES,
  timeout: number = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  let lastError: ApiError | null = null;
  let lastResponse: Response | null = null;

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const response = await fetchWithTimeout(url, options, timeout);
      if (response.ok || !isRetryableStatus(response.status)) {
        return response;
      }
      lastResponse = response;
      logger.warn('API', `Request failed with status ${response.status}, attempt ${attempt + 1}/${maxRetries}: ${url}`);
    } catch (error: unknown) {
      lastError = ApiError.fromUnknown(error, 'Network request failed');
      logger.warn('API', `Request error on attempt ${attempt + 1}/${maxRetries}: ${lastError.message}`);
    }

    if (attempt < maxRetries - 1) {
      const delay = INITIAL_RETRY_DELAY_MS * Math.pow(2, attempt);
      logger.debug('API', `Retrying in ${delay}ms...`);
      await sleep(delay);
    }
  }

  if (lastResponse) return lastResponse;
  throw lastError ?? new ApiError('Request failed after retries', 0, 'NETWORK_ERROR');
}

type QueryValue = string | number | boolean | null | undefined;

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  query?: Record<string, QueryValue>;
  body?: unknown;
  timeoutMs?: number;
  /** Defaults to true for GET, false otherwise (writes are not idempotent) */
  retry?: boolean;
  /** Used when the server doesn't send a message */
  errorMessage: string;
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const params = Object.entries(query ?? {})
    .filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined && entry[1] !== null && entry[1] !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  return params.length > 0 ? `${API_BASE}${path}?${params.join('&')}` : `${API_BASE}${path}`;
}

/** Encode a single path segment (Bluesky DIDs contain ':') */
function seg(value: string): string {
  return encodeURIComponent(value);
}

/**
 * Perform a request and return the parsed JSON body.
 * Throws ApiError for network errors, timeouts, non-2xx responses and unparsable bodies.
 */
async function request(path: string, options: RequestOptions): Promise<unknown> {
  const method = options.method ?? 'GET';
  const url = buildUrl(path, options.query);
  const init: RequestInit = {
    method,
    headers: await getAuthHeaders(),
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  };
  const timeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const shouldRetry = options.retry ?? method === 'GET';

  let response: Response;
  try {
    response = shouldRetry
      ? await fetchWithRetry(url, init, DEFAULT_MAX_RETRIES, timeout)
      : await fetchWithTimeout(url, init, timeout);
  } catch (error: unknown) {
    const apiError = ApiError.fromUnknown(error, options.errorMessage);
    logger.error('API', `${method} ${path} failed:`, apiError.message);
    throw apiError;
  }

  let body: unknown = null;
  let parseFailed = false;
  try {
    body = await response.json();
  } catch (error: unknown) {
    parseFailed = true;
    logger.warn('API', `Could not parse response body for ${method} ${path}:`, error);
  }

  if (!response.ok) {
    const apiError = ApiError.fromResponse(response.status, body, `${options.errorMessage} (${response.status})`);
    logger.error('API', `${method} ${path} -> ${response.status} ${apiError.serverCode ?? ''}`);
    throw apiError;
  }
  if (parseFailed) {
    throw new ApiError(`${options.errorMessage}: invalid response`, response.status, 'PARSE_ERROR');
  }
  return body;
}

function generateClientId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Accept a single URL, a list of URLs, or full media objects */
function toMediaArray(media?: string | string[] | PostMedia[]): PostMedia[] {
  if (!media) return [];
  const list: Array<string | PostMedia> = Array.isArray(media) ? media : [media];
  return list.map((item) => (typeof item === 'string' ? { url: item, type: 'image' } : item));
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export interface PostsPageOptions {
  limit?: number;
  /** `nextCursor` from a previous page (sent as `before`) */
  cursor?: string | null;
  platform?: Platform | string;
}

export interface BestTimesOptions {
  topN?: number;
  daysBack?: number;
  platform?: Platform | string;
}

// API Service
export const apiService = {
  /**
   * @deprecated There is no GET /user/profile route on the backend; this always 404s and returns null.
   * Use the Firebase auth user instead.
   */
  async getUserProfile(): Promise<UserProfile | null> {
    try {
      const body = asRecord(await request('/user/profile', { errorMessage: 'Failed to get profile' }));
      return (body.data ?? body) as UserProfile;
    } catch (error: unknown) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  },

  /** GET /accounts -> { accounts, limits } */
  async getAccounts(): Promise<ThreadsAccount[]> {
    const body = asRecord(await request('/accounts', { errorMessage: 'Failed to get accounts' }));
    return asArray(body.accounts ?? body.data).map(normalizeAccount);
  },

  /**
   * Dashboard stats from GET /analytics/followers/history + GET /analytics/engagement-trend.
   * Returns partial stats (hasFollowerData / hasEngagementData = false) if one fails; throws if both fail.
   */
  async getDashboardStats(accountId: string, days: number = 30, platform?: Platform | string): Promise<DashboardStats> {
    const [followers, engagement] = await Promise.allSettled([
      apiService.getFollowerHistory(accountId, days, platform),
      request('/analytics/engagement-trend', {
        query: { accountId, days },
        errorMessage: 'Failed to get engagement trend',
      }).then(normalizeEngagementTrend),
    ]);

    if (followers.status === 'rejected' && engagement.status === 'rejected') {
      throw followers.reason instanceof ApiError
        ? followers.reason
        : ApiError.fromUnknown(followers.reason, 'Failed to load dashboard');
    }
    if (followers.status === 'rejected') {
      logger.warn('API', 'Dashboard: follower history unavailable', followers.reason);
    }
    if (engagement.status === 'rejected') {
      logger.warn('API', 'Dashboard: engagement trend unavailable', engagement.reason);
    }

    const followerData: FollowerHistory | null = followers.status === 'fulfilled' ? followers.value : null;
    const engagementData: EngagementTrend | null = engagement.status === 'fulfilled' ? engagement.value : null;
    return buildDashboardStats(followerData, engagementData, days);
  },

  /** GET /analytics/followers/history?accountId&days(1-365)&channelType */
  async getFollowerHistory(accountId: string, days: number = 30, platform?: Platform | string): Promise<FollowerHistory> {
    const body = await request('/analytics/followers/history', {
      query: { accountId, days, channelType: platform },
      errorMessage: 'Failed to get follower history',
    });
    return normalizeFollowerHistory(body);
  },

  /** GET /posts?accountId&limit&before&channelType -> { posts, nextCursor } */
  async getPostsPage(accountId: string, options: PostsPageOptions = {}): Promise<PostsPage> {
    const body = asRecord(
      await request('/posts', {
        query: {
          accountId,
          limit: options.limit ?? 20,
          before: options.cursor ?? undefined,
          channelType: options.platform,
        },
        errorMessage: 'Failed to get posts',
      })
    );
    return {
      posts: asArray(body.posts).map(normalizePost),
      nextCursor: asString(body.nextCursor) ?? null,
    };
  },

  /** First page of published posts (GET /posts). */
  async getPosts(accountId: string, limit: number = 50, platform?: Platform | string): Promise<Post[]> {
    const page = await apiService.getPostsPage(accountId, { limit, platform });
    return page.posts;
  },

  /** GET /posts/scheduled?accountId -> { posts } */
  async getScheduledPosts(accountId?: string): Promise<ScheduledPost[]> {
    const body = asRecord(
      await request('/posts/scheduled', {
        query: { accountId },
        errorMessage: 'Failed to get scheduled posts',
      })
    );
    return asArray(body.posts ?? body.data).map(normalizeScheduledPost);
  },

  /** No single-get route exists; looks the post up in GET /posts/scheduled. */
  async getScheduledPost(postId: string, accountId?: string): Promise<ScheduledPost | null> {
    const posts = await apiService.getScheduledPosts(accountId);
    return posts.find((p) => p.id === postId) ?? null;
  },

  /** POST /posts/publish-now { accountId, content, channelType, media[] } */
  async createPost(
    accountId: string,
    content: string,
    channelType: string = 'threads',
    media?: string | string[] | PostMedia[]
  ): Promise<PublishResult> {
    const body = asRecord(
      await request('/posts/publish-now', {
        method: 'POST',
        body: { accountId, content, channelType, media: toMediaArray(media) },
        timeoutMs: LONG_TIMEOUT_MS,
        errorMessage: 'Failed to publish post',
      })
    );
    return {
      postId: asString(body.postId) ?? '',
      permalink: asString(body.permalink) ?? null,
      internalId: asString(body.internalId) ?? null,
    };
  },

  /** POST /posts/schedule { posts: [{ id, accountId, content, scheduledFor, channelType, media[] }] } */
  async schedulePost(
    accountId: string,
    content: string,
    scheduledFor: string,
    channelType: string = 'threads',
    media?: string | string[] | PostMedia[]
  ): Promise<ScheduledPost> {
    const id = generateClientId('mobile');
    const body = asRecord(
      await request('/posts/schedule', {
        method: 'POST',
        body: {
          posts: [{ id, accountId, content, scheduledFor, channelType, media: toMediaArray(media) }],
        },
        errorMessage: 'Failed to schedule post',
      })
    );

    const scheduled = asArray(body.posts);
    if (scheduled.length === 0) {
      const skipped = asRecord(asArray(body.skippedPosts)[0]);
      const violations = normalizeViolations(skipped.violations);
      throw new ApiError(
        violations[0]?.message ?? 'Post was not scheduled',
        200,
        'VALIDATION_FAILED',
        undefined,
        { violations }
      );
    }
    return normalizeScheduledPost({ accountId, createdAt: new Date().toISOString(), ...asRecord(scheduled[0]) });
  },

  /**
   * PATCH /posts/scheduled/:postId. Backend accepts content, scheduledFor and status only;
   * media cannot be changed after scheduling.
   */
  async updateScheduledPost(postId: string, patch: ScheduledPostPatch): Promise<void> {
    const body: Record<string, string> = {};
    if (patch.text !== undefined) body.content = patch.text;
    if (patch.scheduledTime !== undefined) body.scheduledFor = toIsoString(patch.scheduledTime);
    if (patch.status !== undefined) body.status = patch.status;
    await request(`/posts/scheduled/${seg(postId)}`, {
      method: 'PATCH',
      body,
      errorMessage: 'Failed to update scheduled post',
    });
  },

  /** DELETE /posts/scheduled/:postId */
  async deleteScheduledPost(postId: string): Promise<void> {
    await request(`/posts/scheduled/${seg(postId)}`, {
      method: 'DELETE',
      errorMessage: 'Failed to delete scheduled post',
    });
  },

  /**
   * @deprecated The backend has no per-post analytics route (/analytics/post/:id).
   * Returns the metrics stored on the post from GET /posts, or null if not found in the latest 100.
   */
  async getPostAnalytics(postId: string, accountId: string, platform?: Platform | string): Promise<Post['metrics'] | null> {
    const posts = await apiService.getPosts(accountId, 100, platform);
    return posts.find((p) => p.id === postId)?.metrics ?? null;
  },

  // -------------------------------------------------------------------------
  // Predictions
  // -------------------------------------------------------------------------

  /** GET /predictions/summary/:accountId */
  async getPredictionsSummary(accountId: string, platform?: Platform | string): Promise<PredictionsSummary> {
    const body = await request(`/predictions/summary/${seg(accountId)}`, {
      query: { channelType: platform },
      errorMessage: 'Failed to get predictions',
    });
    return normalizePredictionsSummary(body);
  },

  /** GET /predictions/best-times/:accountId?topN(1-20)&daysBack(1-365) */
  async getBestTimes(accountId: string, options: BestTimesOptions = {}): Promise<BestTimesResult> {
    const body = await request(`/predictions/best-times/${seg(accountId)}`, {
      query: { topN: options.topN, daysBack: options.daysBack, channelType: options.platform },
      errorMessage: 'Failed to get best times',
    });
    return normalizeBestTimes(body);
  },

  /** GET /analytics/posting-recommendations/:accountId?count */
  async getPostingRecommendations(accountId: string, count: number = 5): Promise<PostingRecommendations> {
    const body = await request(`/analytics/posting-recommendations/${seg(accountId)}`, {
      query: { count },
      errorMessage: 'Failed to get posting recommendations',
    });
    return normalizePostingRecommendations(body);
  },

  // -------------------------------------------------------------------------
  // AI
  // -------------------------------------------------------------------------

  /**
   * POST /ai/generate-single-post
   * Errors: FREE_TIER_EXHAUSTED (403), BRAND_PROFILE_REQUIRED (400), USAGE_LIMIT_EXCEEDED (429), AI_*.
   */
  async generatePost(params: GeneratePostParams): Promise<GeneratedPost> {
    const body = asRecord(
      await request('/ai/generate-single-post', {
        method: 'POST',
        body: params,
        timeoutMs: LONG_TIMEOUT_MS,
        errorMessage: 'Failed to generate post',
      })
    );
    const metadata = asRecord(body.metadata);
    return {
      text: asString(body.post) ?? '',
      postsRemaining: typeof metadata.postsRemaining === 'number' ? metadata.postsRemaining : 0,
      contentLimit: typeof metadata.contentLimit === 'number' ? metadata.contentLimit : 0,
      isFreeTier: metadata.isFreeTier === true,
      billingPeriodEnd: asString(metadata.billingPeriodEnd) ?? null,
    };
  },

  /** POST /ai/improve-text (originalText 5-5000 chars) */
  async improveText(params: ImproveTextParams): Promise<ImproveTextResult> {
    const body = asRecord(
      await request('/ai/improve-text', {
        method: 'POST',
        body: params,
        timeoutMs: LONG_TIMEOUT_MS,
        errorMessage: 'Failed to improve text',
      })
    );
    const metadata = asRecord(body.metadata);
    return {
      suggestions: asArray(body.suggestions).filter((s): s is string => typeof s === 'string'),
      improvementsRemaining: typeof metadata.improvementsRemaining === 'number' ? metadata.improvementsRemaining : -1,
      improvementLimit: typeof metadata.improvementLimit === 'number' ? metadata.improvementLimit : 0,
      isFreeTier: metadata.isFreeTier === true,
    };
  },

  // -------------------------------------------------------------------------
  // Platform limits & validation
  // -------------------------------------------------------------------------

  /** GET /posts/platform-limits, cached for 24h. Keyed by channelType. */
  async getPlatformLimits(): Promise<PlatformLimitsMap> {
    return cacheService.getOrFetch<PlatformLimitsMap>(
      CacheKeys.platformLimits(),
      async () => normalizePlatformLimits(await request('/posts/platform-limits', { errorMessage: 'Failed to get platform limits' })),
      CacheTTL.PLATFORM_LIMITS
    );
  },

  /** POST /posts/validate { posts: [{ id, accountId, channelType, content, media }] } */
  async validatePost(params: ValidatePostParams): Promise<PostValidationResult> {
    const body = asRecord(
      await request('/posts/validate', {
        method: 'POST',
        body: {
          posts: [
            {
              id: 'mobile_validate',
              accountId: params.accountId,
              channelType: params.platform,
              content: params.content,
              media: params.media ?? [],
            },
          ],
        },
        errorMessage: 'Failed to validate post',
      })
    );
    const invalid = asRecord(asArray(body.invalidPosts)[0]);
    return {
      valid: body.allValid === true,
      violations: normalizeViolations(invalid.violations),
    };
  },

  // -------------------------------------------------------------------------
  // Settings
  // -------------------------------------------------------------------------

  /** GET /brand/setup-status/:userId (must be the signed-in user) */
  async getBrandSetupStatus(userId: string): Promise<BrandSetupStatus> {
    const body = asRecord(
      await request(`/brand/setup-status/${seg(userId)}`, { errorMessage: 'Failed to check brand setup' })
    );
    return { setupCompleted: body.setupCompleted === true };
  },

  /**
   * The user id that per-user endpoints (e.g. /email-preferences/:userId) must use: the impersonated
   * user's id during admin impersonation, otherwise `authUid`. Null when impersonating but the target
   * id is unknown, so callers should skip those calls.
   */
  async getEffectiveUserId(authUid: string): Promise<string | null> {
    const impersonation = await readImpersonation();
    if (!impersonation?.sessionId) return authUid;
    return impersonation.targetUserId;
  },

  /** GET /posts/queue/status */
  async getQueueStatus(): Promise<QueueStatus> {
    return normalizeQueueStatus(await request('/posts/queue/status', { errorMessage: 'Failed to get queue status' }));
  },

  /** POST /posts/queue/pause */
  async pauseQueue(): Promise<void> {
    await request('/posts/queue/pause', { method: 'POST', errorMessage: 'Failed to pause queue' });
  },

  /** POST /posts/queue/resume */
  async resumeQueue(): Promise<void> {
    await request('/posts/queue/resume', { method: 'POST', errorMessage: 'Failed to resume queue' });
  },

  /** GET /email-preferences/status/:userId */
  async getEmailPreferences(userId: string): Promise<EmailPreferences> {
    const body = await request(`/email-preferences/status/${seg(userId)}`, {
      errorMessage: 'Failed to get email preferences',
    });
    return normalizeEmailPreferences(body);
  },

  /** POST /email-preferences/update/:userId { welcomeEmails?, digestEmails?, alertEmails? } */
  async updateEmailPreferences(userId: string, update: EmailPreferencesUpdate): Promise<void> {
    await request(`/email-preferences/update/${seg(userId)}`, {
      method: 'POST',
      body: update,
      errorMessage: 'Failed to update email preferences',
    });
  },
};

export default apiService;
