/**
 * AsyncStorage-based caching service with TTL support
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { logger } from './logger';

// Cache configuration (TTL in milliseconds)
export const CacheTTL = {
  DASHBOARD_STATS: 5 * 60 * 1000,  // 5 minutes
  ACCOUNTS: 10 * 60 * 1000,        // 10 minutes
  POSTS: 2 * 60 * 1000,            // 2 minutes
  USER_PROFILE: 15 * 60 * 1000,    // 15 minutes
  PLATFORM_LIMITS: 24 * 60 * 60 * 1000, // 24 hours (static config on the backend)
} as const;

// Cache key prefixes
const CACHE_PREFIX = '@sidecar_cache:';

interface CacheEntry<T> {
  data: T;
  timestamp: number;
  ttl: number;
}

/**
 * Generate a cache key with prefix
 */
function getCacheKey(key: string): string {
  return `${CACHE_PREFIX}${key}`;
}

/**
 * Check if a cache entry is still valid
 */
function isValid<T>(entry: CacheEntry<T> | null): entry is CacheEntry<T> {
  if (!entry) return false;
  const now = Date.now();
  return now - entry.timestamp < entry.ttl;
}

export const cacheService = {
  /**
   * Get a cached value
   * Returns null if not found or expired
   */
  async get<T>(key: string): Promise<T | null> {
    try {
      const raw = await AsyncStorage.getItem(getCacheKey(key));
      if (!raw) return null;

      const entry = JSON.parse(raw) as CacheEntry<T>;

      if (!isValid(entry)) {
        // Cache expired, remove it
        await this.remove(key);
        logger.debug('Cache', `Cache expired for key: ${key}`);
        return null;
      }

      logger.debug('Cache', `Cache hit for key: ${key}`);
      return entry.data;
    } catch (error) {
      logger.error('Cache', `Error reading cache for key ${key}:`, error);
      return null;
    }
  },

  /**
   * Set a cached value with TTL
   */
  async set<T>(key: string, data: T, ttl: number): Promise<void> {
    try {
      const entry: CacheEntry<T> = {
        data,
        timestamp: Date.now(),
        ttl,
      };
      await AsyncStorage.setItem(getCacheKey(key), JSON.stringify(entry));
      logger.debug('Cache', `Cached data for key: ${key}, TTL: ${ttl}ms`);
    } catch (error) {
      logger.error('Cache', `Error setting cache for key ${key}:`, error);
    }
  },

  /**
   * Remove a cached value
   */
  async remove(key: string): Promise<void> {
    try {
      await AsyncStorage.removeItem(getCacheKey(key));
      logger.debug('Cache', `Removed cache for key: ${key}`);
    } catch (error) {
      logger.error('Cache', `Error removing cache for key ${key}:`, error);
    }
  },

  /**
   * Clear all cached values
   */
  async clear(): Promise<void> {
    try {
      const keys = await AsyncStorage.getAllKeys();
      const cacheKeys = keys.filter((key) => key.startsWith(CACHE_PREFIX));
      await AsyncStorage.multiRemove(cacheKeys);
      logger.debug('Cache', `Cleared ${cacheKeys.length} cached items`);
    } catch (error) {
      logger.error('Cache', 'Error clearing cache:', error);
    }
  },

  /**
   * Get or fetch with cache
   * Returns cached data if available, otherwise fetches and caches
   */
  async getOrFetch<T>(
    key: string,
    fetchFn: () => Promise<T>,
    ttl: number
  ): Promise<T> {
    // Try cache first
    const cached = await this.get<T>(key);
    if (cached !== null) {
      return cached;
    }

    // Fetch fresh data
    const data = await fetchFn();

    // Cache the result
    await this.set(key, data, ttl);

    return data;
  },

  /**
   * Invalidate cache entries matching a pattern
   */
  async invalidatePattern(pattern: string): Promise<void> {
    try {
      const keys = await AsyncStorage.getAllKeys();
      const matchingKeys = keys.filter(
        (key) => key.startsWith(CACHE_PREFIX) && key.includes(pattern)
      );
      await AsyncStorage.multiRemove(matchingKeys);
      logger.debug('Cache', `Invalidated ${matchingKeys.length} cache entries matching: ${pattern}`);
    } catch (error) {
      logger.error('Cache', `Error invalidating cache pattern ${pattern}:`, error);
    }
  },
};

// Convenience cache key generators
export const CacheKeys = {
  dashboardStats: (accountId: string) => `dashboard:${accountId}`,
  accounts: (userId: string) => `accounts:${userId}`,
  posts: (accountId: string) => `posts:${accountId}`,
  scheduledPosts: (accountId?: string) => accountId ? `scheduled:${accountId}` : 'scheduled:all',
  userProfile: (userId: string) => `profile:${userId}`,
  followerHistory: (accountId: string, days: number) => `followers:${accountId}:${days}`,
  platformLimits: () => 'platform-limits',
};

export default cacheService;
