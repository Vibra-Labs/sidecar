/**
 * Prediction Cache Service
 *
 * In-memory caching layer for prediction computations to reduce
 * repeated Firestore queries and expensive calculations.
 *
 * Note: In Firebase Functions (serverless), cache is per-instance
 * and won't persist across cold starts. Still valuable for reducing
 * repeated calls within the same instance lifetime.
 */

import logger from '../utils/logger';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class PredictionCache {
  private cache: Map<string, CacheEntry<any>> = new Map();
  private defaultTTL: number = 5 * 60 * 1000; // 5 minutes in ms

  /**
   * Get a cached value
   * @param key - Cache key
   * @returns Cached value or undefined if not found/expired
   */
  get<T>(key: string): T | undefined {
    const entry = this.cache.get(key);
    if (!entry) return undefined;

    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return undefined;
    }

    return entry.value as T;
  }

  /**
   * Set a value in cache
   * @param key - Cache key
   * @param value - Value to cache
   * @param ttlMs - Time to live in milliseconds (default: 5 minutes)
   */
  set<T>(key: string, value: T, ttlMs?: number): void {
    const expiresAt = Date.now() + (ttlMs || this.defaultTTL);
    this.cache.set(key, { value, expiresAt });
  }

  /**
   * Invalidate cache entries for a specific account
   * @param accountId - Account ID to invalidate
   */
  invalidateAccount(accountId: string): number {
    let count = 0;
    for (const key of this.cache.keys()) {
      if (key.includes(accountId)) {
        this.cache.delete(key);
        count++;
      }
    }
    logger.info(`[PredictionCache] Invalidated ${count} entries for account: ${accountId}`);
    return count;
  }

  /**
   * Invalidate all cache entries
   */
  invalidateAll(): void {
    const count = this.cache.size;
    this.cache.clear();
    logger.info(`[PredictionCache] Cleared all ${count} entries`);
  }

  /**
   * Get cache stats
   */
  getStats(): { size: number; keys: string[] } {
    // Clean expired entries first
    this.cleanExpired();
    return {
      size: this.cache.size,
      keys: Array.from(this.cache.keys()),
    };
  }

  /**
   * Remove expired entries
   */
  private cleanExpired(): void {
    const now = Date.now();
    for (const [key, entry] of this.cache.entries()) {
      if (now > entry.expiresAt) {
        this.cache.delete(key);
      }
    }
  }

  /**
   * Generate a cache key for predictions
   * @param accountId - Account ID
   * @param endpoint - Endpoint name (e.g., 'best-times', 'forecast', 'summary')
   * @param params - Additional parameters
   */
  static makeKey(
    accountId: string,
    endpoint: string,
    params?: Record<string, string | number>
  ): string {
    const base = `predictions:${accountId}:${endpoint}`;
    if (!params || Object.keys(params).length === 0) {
      return base;
    }
    const paramStr = Object.entries(params)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join(':');
    return `${base}:${paramStr}`;
  }
}

// Singleton instance
export const predictionCache = new PredictionCache();

// Helper functions for common operations
export const getCachedPrediction = <T>(key: string): T | undefined => {
  return predictionCache.get<T>(key);
};

export const cachePrediction = <T>(key: string, value: T, ttlMs?: number): void => {
  predictionCache.set(key, value, ttlMs);
};

export const invalidateAccountCache = (accountId: string): number => {
  return predictionCache.invalidateAccount(accountId);
};

export const makePredictionKey = PredictionCache.makeKey;

export default predictionCache;
