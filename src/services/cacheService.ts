type CacheParams = Record<string, unknown>;

interface CacheConfig {
  ttl: number;
}

class CacheService {
  cache: Map<string, unknown>;
  cacheExpiry: Map<string, number>;
  defaultTTL: number;
  maxCacheSize: number;

  constructor() {
    this.cache = new Map();
    this.cacheExpiry = new Map();
    this.defaultTTL = 5 * 60 * 1000; // 5 minutes default
    this.maxCacheSize = 100; // Maximum number of cached items
  }

  // Cache configuration for different API endpoints
  getCacheConfig(endpoint: string): CacheConfig {
    const configs: Record<string, CacheConfig> = {
      // User data - cache for 10 minutes
      'user_profile': { ttl: 10 * 60 * 1000 },
      'user_settings': { ttl: 10 * 60 * 1000 },
      'billing_status': { ttl: 5 * 60 * 1000 },

      // Analytics data - cache for 2 minutes (frequently updated)
      'analytics_overview': { ttl: 2 * 60 * 1000 },
      'usage_limits': { ttl: 2 * 60 * 1000 },

      // AI analysis - cache for 15 minutes (expensive operations)
      'analysis_history': { ttl: 15 * 60 * 1000 },
      'generatedPosts': { ttl: 10 * 60 * 1000 },

      // Posts data - cache for 1 minute (frequently updated)
      'scrapedPosts': { ttl: 1 * 60 * 1000 },
      'scheduledPosts': { ttl: 1 * 60 * 1000 },

      // Static/semi-static data - cache for 30 minutes
      'admin_analytics': { ttl: 30 * 60 * 1000 },
      'token_usage': { ttl: 30 * 60 * 1000 },

      // User funnel - cache for 5 minutes
      'user_funnel': { ttl: 5 * 60 * 1000 },
    };

    return configs[endpoint] || { ttl: this.defaultTTL };
  }

  // Generate cache key from endpoint and parameters
  generateCacheKey(endpoint: string, params: CacheParams = {}): string {
    const sortedParams = Object.keys(params)
      .sort()
      .reduce<CacheParams>((result, key) => {
        result[key] = params[key];
        return result;
      }, {});

    return `${endpoint}:${JSON.stringify(sortedParams)}`;
  }

  // Set cache entry
  set(endpoint: string, params: CacheParams, data: unknown): void {
    const key = this.generateCacheKey(endpoint, params);
    const config = this.getCacheConfig(endpoint);
    const expiryTime = Date.now() + config.ttl;

    // Implement LRU eviction if cache is full
    if (this.cache.size >= this.maxCacheSize) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
        this.cacheExpiry.delete(oldestKey);
      }
    }

    this.cache.set(key, data);
    this.cacheExpiry.set(key, expiryTime);
  }

  // Get cache entry
  get<T = unknown>(endpoint: string, params: CacheParams = {}): T | null {
    const key = this.generateCacheKey(endpoint, params);
    const expiryTime = this.cacheExpiry.get(key);

    // Check if entry exists and hasn't expired
    if (!expiryTime || Date.now() > expiryTime) {
      this.cache.delete(key);
      this.cacheExpiry.delete(key);
      return null;
    }

    return this.cache.get(key) as T;
  }

  // Invalidate cache entries by pattern
  invalidateByPattern(pattern: string): void {
    for (const key of this.cache.keys()) {
      if (key.includes(pattern)) {
        this.cache.delete(key);
        this.cacheExpiry.delete(key);
      }
    }
  }

  // Clean up expired entries
  cleanup(): void {
    const now = Date.now();

    for (const [key, expiryTime] of this.cacheExpiry.entries()) {
      if (now > expiryTime) {
        this.cache.delete(key);
        this.cacheExpiry.delete(key);
      }
    }
  }
}

// Enhanced API wrapper with caching
class CachedAPIService {
  cache: CacheService;
  cleanupInterval: ReturnType<typeof setInterval>;

  constructor() {
    this.cache = new CacheService();

    // Set up periodic cache cleanup
    this.cleanupInterval = setInterval(() => {
      this.cache.cleanup();
    }, 60000); // Cleanup every minute
  }

  // Generic cached API call wrapper
  async cachedApiCall<T>(
    endpoint: string,
    apiFunction: (params: CacheParams) => Promise<T>,
    params: CacheParams = {},
    forceRefresh: boolean = false
  ): Promise<T> {
    // Check cache first (unless forced refresh)
    if (!forceRefresh) {
      const cachedData = this.cache.get<T>(endpoint, params);
      if (cachedData) {
        return cachedData;
      }
    }

    try {
      // Make API call
      const data = await apiFunction(params);

      // Cache the response
      this.cache.set(endpoint, params, data);

      return data;
    } catch (error) {
      console.error(`API call failed for ${endpoint}:`, error);
      throw error;
    }
  }

  // Cache invalidation helper for admin data mutations
  invalidateAdminData(): void {
    this.cache.invalidateByPattern('admin_analytics');
    this.cache.invalidateByPattern('token_usage');
    this.cache.invalidateByPattern('admin_token_analytics');
    this.cache.invalidateByPattern('admin_activity_analytics');
    this.cache.invalidateByPattern('platform_analytics');
    this.cache.invalidateByPattern('user_funnel');
  }
}

// Create singleton instance
const cachedAPIService = new CachedAPIService();

export default cachedAPIService;
export { CacheService, CachedAPIService };
