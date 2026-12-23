import { auth } from '../firebase';
import apiService, { getApiBaseUrl, applyImpersonationHeader, HeaderMap, BrandProfile } from './api';

/** Loosely shaped JSON returned by the analysis/posts endpoints. */
export type JsonObject = Record<string, unknown>;

/** One platform limit problem; scheduling nests them per post, publish-now returns them flat. */
export interface PlatformViolation {
  message?: string;
  violations?: { message?: string }[];
  [field: string]: unknown;
}

interface ApiErrorBody {
  message?: string;
  error?: string;
  code?: string;
  limit?: number;
  current?: number;
  violations?: PlatformViolation[];
  platformSummary?: unknown;
  hint?: string;
}

/** Error thrown by schedule/publish calls, carrying the API's error details. */
export interface PostingError extends Error {
  code?: string;
  limit?: number;
  current?: number;
  violations?: PlatformViolation[];
  platformSummary?: unknown;
  hint?: string;
}

export interface ScheduledPost {
  id?: string;
  status?: string;
  scheduledFor?: string;
  accountId?: string;
  [field: string]: unknown;
}

export interface ScheduledPostsResult {
  posts: ScheduledPost[];
}

export interface PublishNowInput {
  content: string;
  accountId: string;
  channelType?: string;
  media?: unknown[];
  platformContent?: unknown;
  engagementPrediction?: unknown;
}

class AIAnalysisService {
  async getAuthHeaders(): Promise<HeaderMap> {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('User not authenticated');
    }

    const token = await user.getIdToken();
    return applyImpersonationHeader({
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    });
  }

  async getBrandContext(brandSetIdOrAccountId: string | null = null): Promise<BrandProfile | null> {
    try {
      const user = auth.currentUser;
      if (!user) return null;

      // Can pass either brandSetId (preferred) or accountId for backward compatibility
      return await apiService.getBrandProfile(user.uid, brandSetIdOrAccountId);
    } catch (error) {
      console.warn('Failed to load brand profile for AI generation:', error);
      return null;
    }
  }

  async generateAIAnalysis(accountId: string): Promise<JsonObject> {
    const headers = await this.getAuthHeaders();

    const response = await fetch(`${getApiBaseUrl()}/analysis/ai`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ accountId }),
    });

    if (!response.ok) {
      const errorData: ApiErrorBody = await response.json();
      throw new Error(errorData.message || 'Failed to generate AI analysis');
    }

    return response.json();
  }

  async generateAIAnalysisWithContent(
    accountId: string,
    postCount: number = 5,
    preferences: JsonObject = {},
    brandSetId: string | null = null
  ): Promise<JsonObject> {
    const headers = await this.getAuthHeaders();

    // Get brand context using brandSetId (preferred) or accountId for backward compatibility
    const brandProfile = await this.getBrandContext(brandSetId || accountId);

    const response = await fetch(`${getApiBaseUrl()}/analysis/ai-with-content`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        accountId,
        postCount,
        preferences,
        brandProfile,
        brandSetId,
      }),
    });

    if (!response.ok) {
      const errorData: ApiErrorBody = await response.json();
      throw new Error(errorData.message || 'Failed to generate AI analysis with content');
    }

    return response.json();
  }

  async checkUsageLimits(): Promise<JsonObject> {
    const headers = await this.getAuthHeaders();

    const response = await fetch(`${getApiBaseUrl()}/analysis/usage`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      const errorData: ApiErrorBody = await response.json();
      throw new Error(errorData.message || 'Failed to check usage limits');
    }

    return response.json();
  }

  async getAnalysisHistory(limit: number = 10): Promise<JsonObject> {
    const headers = await this.getAuthHeaders();

    const response = await fetch(`${getApiBaseUrl()}/analysis/history?limit=${limit}`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      const errorData: ApiErrorBody = await response.json();
      throw new Error(errorData.message || 'Failed to fetch analysis history');
    }

    return response.json();
  }

  async scheduleGeneratedPosts(scheduledPosts: ScheduledPost[]): Promise<JsonObject> {
    const headers = await this.getAuthHeaders();

    const response = await fetch(`${getApiBaseUrl()}/posts/schedule`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ posts: scheduledPosts }),
    });

    if (!response.ok) {
      const errorData: ApiErrorBody = await response.json();

      // Enhanced error handling for platform limit violations
      if (errorData.code === 'PLATFORM_LIMITS_EXCEEDED' && errorData.violations?.length) {
        // Build a user-friendly message from violations
        const violationMessages = errorData.violations.flatMap(v =>
          v.violations?.map(violation => violation.message) || []
        );
        const detailedMessage = violationMessages.length > 0
          ? violationMessages.join('. ')
          : errorData.message;

        const error: PostingError = Object.assign(new Error(detailedMessage), {
          code: errorData.code,
          violations: errorData.violations,
          platformSummary: errorData.platformSummary,
          hint: errorData.hint,
        });
        throw error;
      }

      const error: PostingError = Object.assign(
        new Error(errorData.message || errorData.error || 'Failed to schedule posts'),
        { code: errorData.code, limit: errorData.limit, current: errorData.current }
      );
      throw error;
    }

    return response.json();
  }

  /**
   * Publish a post immediately (bypass scheduler)
   * This publishes instantly without waiting for the polling function
   */
  async publishNow(postData: PublishNowInput): Promise<JsonObject> {
    const headers = await this.getAuthHeaders();

    const response = await fetch(`${getApiBaseUrl()}/posts/publish-now`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        content: postData.content,
        accountId: postData.accountId,
        channelType: postData.channelType || 'threads',
        media: postData.media || [],
        platformContent: postData.platformContent,
        engagementPrediction: postData.engagementPrediction || null,
      }),
    });

    if (!response.ok) {
      const errorData: ApiErrorBody = await response.json();

      // Enhanced error handling for platform limit violations
      if (errorData.code === 'PLATFORM_LIMITS_EXCEEDED' && errorData.violations?.length) {
        const violationMessages = errorData.violations.map(v => v.message).filter(Boolean);
        const detailedMessage = violationMessages.length > 0
          ? violationMessages.join('. ')
          : errorData.message;

        const error: PostingError = Object.assign(new Error(detailedMessage), {
          code: errorData.code,
          violations: errorData.violations,
        });
        throw error;
      }

      throw new Error(errorData.message || 'Failed to publish post');
    }

    return response.json();
  }

  async getScheduledPosts(accountId: string | null = null, brandId: string | null = null): Promise<ScheduledPostsResult> {
    const headers = await this.getAuthHeaders();

    let url = `${getApiBaseUrl()}/posts/scheduled`;
    const params = new URLSearchParams();
    if (accountId) {
      params.append('accountId', accountId);
    }
    if (brandId) {
      params.append('brandId', brandId);
    }
    if (params.toString()) {
      url += `?${params.toString()}`;
    }

    const response = await fetch(url, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      let errorMessage = 'Failed to get scheduled posts';
      try {
        const errorData: ApiErrorBody = await response.json();
        errorMessage = errorData.message || errorMessage;
      } catch (parseError) {
        console.error('Failed to parse error response:', parseError);
        errorMessage = `HTTP ${response.status}: ${response.statusText}`;
      }
      throw new Error(errorMessage);
    }

    return response.json();
  }

  async updateScheduledPost(postId: string, updates: Partial<ScheduledPost>): Promise<JsonObject> {
    const headers = await this.getAuthHeaders();

    const response = await fetch(`${getApiBaseUrl()}/posts/scheduled/${postId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(updates),
    });

    if (!response.ok) {
      const errorData: ApiErrorBody = await response.json();
      throw new Error(errorData.message || 'Failed to update scheduled post');
    }

    return response.json();
  }

  /**
   * Bulk update multiple scheduled posts at once
   * @param postIds - IDs of the posts to update
   * @param updates - Updates to apply to all posts (e.g., { scheduledFor: '...' })
   */
  async bulkUpdateScheduledPosts(
    postIds: string[],
    updates: Partial<ScheduledPost>
  ): Promise<{ updated: number; posts: ScheduledPost[] }> {
    const headers = await this.getAuthHeaders();

    const response = await fetch(`${getApiBaseUrl()}/posts/scheduled/bulk`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ postIds, updates }),
    });

    if (!response.ok) {
      const errorData: ApiErrorBody = await response.json();
      throw new Error(errorData.message || 'Failed to bulk update scheduled posts');
    }

    return response.json();
  }

  async deleteScheduledPost(postId: string): Promise<JsonObject> {
    const headers = await this.getAuthHeaders();

    const response = await fetch(`${getApiBaseUrl()}/posts/scheduled/${postId}`, {
      method: 'DELETE',
      headers,
    });

    if (!response.ok) {
      const errorData: ApiErrorBody = await response.json();
      throw new Error(errorData.message || 'Failed to delete scheduled post');
    }

    return response.json();
  }
}

const aiAnalysisService = new AIAnalysisService();
export default aiAnalysisService;
