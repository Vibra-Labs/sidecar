/**
 * Retry Utility
 *
 * Provides retry logic with exponential backoff for transient failures.
 * Used primarily for external API calls that may fail temporarily.
 */

import logger from './logger';

export interface RetryOptions {
  /** Maximum number of retry attempts (default: 3) */
  maxRetries?: number;
  /** Initial delay in milliseconds (default: 1000) */
  initialDelayMs?: number;
  /** Maximum delay in milliseconds (default: 10000) */
  maxDelayMs?: number;
  /** Multiplier for exponential backoff (default: 2) */
  backoffMultiplier?: number;
  /** Function to determine if error is retryable (default: checks for 5xx errors) */
  isRetryable?: (error: Error) => boolean;
  /** Operation name for logging */
  operationName?: string;
}

export interface RetryResult<T> {
  success: boolean;
  data?: T;
  error?: Error;
  attempts: number;
  totalDelayMs: number;
}

/**
 * Default function to check if an error is retryable.
 * Retries on 5xx server errors and network errors.
 */
export function isTransientError(error: Error): boolean {
  const message = error.message || '';

  // Prefer a numeric HTTP status when the error carries one
  const status: unknown = (error as Error & { status?: unknown }).status;
  if (typeof status === 'number' && status >= 500 && status <= 599) {
    return true;
  }

  // Only treat "5xx" as a status code where it is clearly one, so messages like
  // "exceeds 500 characters" are not mistaken for server errors.
  const transientPatterns = [
    /:\s*5\d{2}$/,                                     // "MASTODON_POST_FAILED: 503"
    /\b(?:status|http|code)\b[\s:=]*(?:code\s*)?5\d{2}\b/i, // "HTTP 503", "status code 500"
    /\b5\d{2}\s+(?:internal server error|bad gateway|service unavailable|gateway time-?out)/i,
    /internal\s*server\s*error/i,
    /bad\s*gateway/i,
    /gateway\s*time-?out/i,
    /ECONNRESET/i,           // Connection reset
    /ETIMEDOUT/i,            // Connection timeout
    /ENOTFOUND/i,            // DNS lookup failed
    /ECONNREFUSED/i,         // Connection refused
    /network\s*error/i,      // Generic network error
    /fetch\s*failed/i,       // Fetch failed
    /temporarily\s*unavailable/i,
    /service\s*unavailable/i,
    /too\s*many\s*requests/i, // Rate limiting (429)
    /rate\s*limit/i,
  ];

  return transientPatterns.some(pattern => pattern.test(message));
}

/**
 * Sleep for a specified duration
 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Calculate delay with exponential backoff and jitter
 */
function calculateDelay(
  attempt: number,
  initialDelayMs: number,
  maxDelayMs: number,
  backoffMultiplier: number
): number {
  // Exponential backoff: initialDelay * multiplier^attempt
  const exponentialDelay = initialDelayMs * Math.pow(backoffMultiplier, attempt);

  // Cap at maxDelay
  const cappedDelay = Math.min(exponentialDelay, maxDelayMs);

  // Add jitter (±25%) to prevent thundering herd
  const jitter = cappedDelay * 0.25 * (Math.random() * 2 - 1);

  return Math.floor(cappedDelay + jitter);
}

/**
 * Execute an async operation with retry logic and exponential backoff.
 *
 * @param operation - The async function to execute
 * @param options - Retry configuration options
 * @returns RetryResult with success status, data/error, and attempt info
 *
 * @example
 * ```typescript
 * const result = await withRetry(
 *   () => mastodonClient.postStatus(instance, token, { status: 'Hello!' }),
 *   { operationName: 'Mastodon post', maxRetries: 3 }
 * );
 *
 * if (result.success) {
 *   console.log('Posted:', result.data);
 * } else {
 *   console.error('Failed after', result.attempts, 'attempts:', result.error);
 * }
 * ```
 */
export async function withRetry<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {}
): Promise<RetryResult<T>> {
  const {
    maxRetries = 3,
    initialDelayMs = 1000,
    maxDelayMs = 10000,
    backoffMultiplier = 2,
    isRetryable = isTransientError,
    operationName = 'operation',
  } = options;

  let lastError: Error | undefined;
  let totalDelayMs = 0;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const data = await operation();

      if (attempt > 0) {
        logger.info(`[Retry] ${operationName} succeeded on attempt ${attempt + 1}`);
      }

      return {
        success: true,
        data,
        attempts: attempt + 1,
        totalDelayMs,
      };
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      // Check if we should retry
      const shouldRetry = attempt < maxRetries && isRetryable(lastError);

      if (shouldRetry) {
        const delay = calculateDelay(attempt, initialDelayMs, maxDelayMs, backoffMultiplier);
        totalDelayMs += delay;

        logger.warn(
          `[Retry] ${operationName} failed (attempt ${attempt + 1}/${maxRetries + 1}): ${lastError.message}. ` +
          `Retrying in ${delay}ms...`
        );

        await sleep(delay);
      } else {
        // Either max retries reached or error is not retryable
        if (attempt === maxRetries) {
          logger.error(
            `[Retry] ${operationName} failed after ${attempt + 1} attempts: ${lastError.message}`
          );
        } else {
          logger.error(
            `[Retry] ${operationName} failed with non-retryable error: ${lastError.message}`
          );
        }
        break;
      }
    }
  }

  return {
    success: false,
    error: lastError,
    attempts: maxRetries + 1,
    totalDelayMs,
  };
}

/**
 * Simpler retry function that throws on final failure.
 * Useful when you want to handle the error in a catch block.
 */
export async function retryAsync<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const result = await withRetry(operation, options);

  if (result.success && result.data !== undefined) {
    return result.data;
  }

  throw result.error || new Error('Retry failed with unknown error');
}
