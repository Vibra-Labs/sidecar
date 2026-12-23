/**
 * Typed API error thrown by every apiService method.
 * Screens can switch on `code` to render retry / upgrade / setup states.
 */

export type ApiErrorCode =
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'BAD_REQUEST'
  | 'RATE_LIMITED'
  | 'SERVER_ERROR'
  | 'PARSE_ERROR'
  | 'ACCOUNT_NOT_FOUND'
  | 'ACCOUNT_INACTIVE'
  | 'FREE_TIER_EXHAUSTED'
  | 'BRAND_PROFILE_REQUIRED'
  | 'PREMIUM_REQUIRED'
  | 'USAGE_LIMIT_EXCEEDED'
  | 'AI_UNAVAILABLE'
  | 'AI_FAILED'
  | 'VALIDATION_FAILED'
  | 'UNKNOWN';

/** Backend `code` values that get their own client code. */
const SERVER_CODE_MAP: Record<string, ApiErrorCode> = {
  FREE_TIER_CONTENT_EXHAUSTED: 'FREE_TIER_EXHAUSTED',
  FREE_TIER_IMPROVEMENTS_EXHAUSTED: 'FREE_TIER_EXHAUSTED',
  BRAND_PROFILE_REQUIRED: 'BRAND_PROFILE_REQUIRED',
  PREMIUM_REQUIRED: 'PREMIUM_REQUIRED',
  CONTENT_LIMIT_EXCEEDED: 'USAGE_LIMIT_EXCEEDED',
  IMPROVEMENT_LIMIT_EXCEEDED: 'USAGE_LIMIT_EXCEEDED',
  AI_SERVICE_UNAVAILABLE: 'AI_UNAVAILABLE',
  AI_UPSTREAM_ERROR: 'AI_FAILED',
  AI_EMPTY_RESPONSE: 'AI_FAILED',
  GENERATION_FAILED: 'AI_FAILED',
  IMPROVEMENT_FAILED: 'AI_FAILED',
  FREE_TIER_SCHEDULE_LIMIT: 'FREE_TIER_EXHAUSTED',
  ACCOUNT_NOT_FOUND: 'ACCOUNT_NOT_FOUND',
  ACCOUNT_INACTIVE: 'ACCOUNT_INACTIVE',
  INVALID_POSTS: 'VALIDATION_FAILED',
  INVALID_POST_DATA: 'VALIDATION_FAILED',
  PLATFORM_LIMITS_EXCEEDED: 'VALIDATION_FAILED',
  NO_VALID_POSTS: 'VALIDATION_FAILED',
  TOO_MUCH_MEDIA: 'VALIDATION_FAILED',
  VALIDATION_FAILED: 'VALIDATION_FAILED',
};

function codeFromStatus(status: number): ApiErrorCode {
  if (status === 400) return 'BAD_REQUEST';
  if (status === 401) return 'UNAUTHORIZED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 429) return 'RATE_LIMITED';
  if (status >= 500) return 'SERVER_ERROR';
  return 'UNKNOWN';
}

export class ApiError extends Error {
  /** HTTP status; 0 for network errors / timeouts */
  readonly status: number;
  readonly code: ApiErrorCode;
  /** Raw `code` from the backend response body, if any */
  readonly serverCode?: string;
  /** Parsed response body, for extra fields (remaining, violations, ...) */
  readonly details?: unknown;

  constructor(message: string, status: number, code: ApiErrorCode, serverCode?: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.serverCode = serverCode;
    this.details = details;
    Object.setPrototypeOf(this, ApiError.prototype);
  }

  /** Worth offering a "Try again" button */
  get isRetryable(): boolean {
    return (
      this.code === 'NETWORK_ERROR' ||
      this.code === 'TIMEOUT' ||
      this.code === 'SERVER_ERROR' ||
      this.code === 'RATE_LIMITED' ||
      this.code === 'AI_FAILED' ||
      this.code === 'AI_UNAVAILABLE'
    );
  }

  /** Build an ApiError from a non-2xx HTTP response body. */
  static fromResponse(status: number, body: unknown, fallbackMessage: string): ApiError {
    const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const serverCode = typeof record.code === 'string' ? record.code : undefined;
    const message =
      (typeof record.message === 'string' && record.message) ||
      (typeof record.error === 'string' && record.error) ||
      fallbackMessage;
    const code = (serverCode && SERVER_CODE_MAP[serverCode]) || codeFromStatus(status);
    return new ApiError(message, status, code, serverCode, body);
  }

  /** Wrap a thrown fetch error (network failure, abort, etc). */
  static fromUnknown(error: unknown, fallbackMessage: string): ApiError {
    if (error instanceof ApiError) return error;
    const message = error instanceof Error ? error.message : fallbackMessage;
    return new ApiError(message || fallbackMessage, 0, 'NETWORK_ERROR', undefined, error);
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/** The ApiError's user-facing message, or `fallback` for anything else. */
export function getErrorMessage(error: unknown, fallback: string): string {
  return isApiError(error) ? error.message : fallback;
}
