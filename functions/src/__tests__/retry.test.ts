/**
 * Tests for the retry utility (used by Mastodon publishing/media upload)
 */

import { withRetry, isTransientError, retryAsync } from '../utils/retry';

describe('retry utility', () => {
  describe('isTransientError', () => {
    it.each([
      'MASTODON_POST_FAILED: 503',
      'Server error: 502',
      'MASTODON_POST_FAILED: 504',
      'ECONNRESET',
      'ETIMEDOUT',
      'Network error occurred',
      'fetch failed',
      'Too many requests',
      'MASTODON_POST_FAILED: 500',
      '502 Bad Gateway',
      'HTTP 503',
      'Request failed with status code 500',
    ])('treats "%s" as transient', (message: string) => {
      expect(isTransientError(new Error(message))).toBe(true);
    });

    it.each([
      'Unauthorized: 401',
      'Validation error: 422',
      'MASTODON_TOKEN_INVALID',
      'Invalid input',
      'Text exceeds 500 characters',
      'Caption is 5030 characters long',
      'Max 502 items allowed',
    ])('treats "%s" as permanent', (message: string) => {
      expect(isTransientError(new Error(message))).toBe(false);
    });
  });

  it('uses a numeric 5xx status on the error object', () => {
    const error = Object.assign(new Error('Upstream failure'), { status: 503 });
    expect(isTransientError(error)).toBe(true);
  });

  describe('withRetry', () => {
    it('does not retry when the first attempt succeeds', async () => {
      const operation = jest.fn().mockResolvedValue('success');

      const result = await withRetry(operation, { maxRetries: 3 });

      expect(result).toMatchObject({ success: true, data: 'success', attempts: 1, totalDelayMs: 0 });
      expect(operation).toHaveBeenCalledTimes(1);
    });

    it('retries a transient error and returns the eventual result', async () => {
      const operation = jest.fn()
        .mockRejectedValueOnce(new Error('MASTODON_POST_FAILED: 503'))
        .mockResolvedValueOnce('success');

      const result = await withRetry(operation, { maxRetries: 3, initialDelayMs: 10 });

      expect(result).toMatchObject({ success: true, data: 'success', attempts: 2 });
      expect(result.totalDelayMs).toBeGreaterThan(0);
    });

    it('gives up after maxRetries and surfaces the last error', async () => {
      const operation = jest.fn().mockRejectedValue(new Error('MASTODON_POST_FAILED: 503'));

      const result = await withRetry(operation, { maxRetries: 2, initialDelayMs: 10 });

      expect(result.success).toBe(false);
      expect(result.error?.message).toBe('MASTODON_POST_FAILED: 503');
      expect(operation).toHaveBeenCalledTimes(3); // initial + 2 retries
    });

    it('does not retry a non-retryable error', async () => {
      const operation = jest.fn().mockRejectedValue(new Error('MASTODON_TOKEN_INVALID'));

      const result = await withRetry(operation, { maxRetries: 3, initialDelayMs: 10 });

      expect(result.success).toBe(false);
      expect(result.error?.message).toBe('MASTODON_TOKEN_INVALID');
      expect(operation).toHaveBeenCalledTimes(1);
    });

    it('honours a custom isRetryable predicate over the default', async () => {
      // Mastodon marks 503-containing validation errors as non-retryable via a custom predicate
      const operation = jest.fn().mockRejectedValue(new Error('MASTODON_VALIDATION_ERROR: 503'));

      await withRetry(operation, {
        maxRetries: 3,
        initialDelayMs: 10,
        isRetryable: (error: Error) => !error.message.includes('VALIDATION_ERROR'),
      });

      expect(operation).toHaveBeenCalledTimes(1);
    });

    it('caps backoff delay at maxDelayMs (plus jitter)', async () => {
      const operation = jest.fn()
        .mockRejectedValueOnce(new Error('ETIMEDOUT'))
        .mockRejectedValueOnce(new Error('ETIMEDOUT'))
        .mockResolvedValueOnce('ok');

      const result = await withRetry(operation, {
        maxRetries: 3,
        initialDelayMs: 1000,
        maxDelayMs: 10,
      });

      expect(result.success).toBe(true);
      // Two delays, each <= maxDelay * 1.25
      expect(result.totalDelayMs).toBeLessThanOrEqual(2 * 12.5);
    });
  });

  describe('retryAsync', () => {
    it('throws the final error instead of returning a result object', async () => {
      const operation = jest.fn().mockRejectedValue(new Error('MASTODON_POST_FAILED: 503'));

      await expect(
        retryAsync(operation, { maxRetries: 1, initialDelayMs: 10 })
      ).rejects.toThrow('MASTODON_POST_FAILED: 503');
    });
  });
});
