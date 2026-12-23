import { CacheService } from '../../services/cacheService';

describe('CacheService', () => {
  let cache;

  beforeEach(() => {
    cache = new CacheService();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('serves data until the endpoint TTL expires, then misses', () => {
    jest.useFakeTimers();
    cache.set('scheduledPosts', { userId: 'u1' }, ['post']); // 1 minute TTL

    jest.advanceTimersByTime(59 * 1000);
    expect(cache.get('scheduledPosts', { userId: 'u1' })).toEqual(['post']);

    jest.advanceTimersByTime(2 * 1000);
    expect(cache.get('scheduledPosts', { userId: 'u1' })).toBeNull();
  });

  test('keys ignore param order but separate different params', () => {
    cache.set('analytics_overview', { a: 1, b: 2 }, 'x');
    expect(cache.get('analytics_overview', { b: 2, a: 1 })).toBe('x');
    expect(cache.get('analytics_overview', { a: 1, b: 3 })).toBeNull();
  });

  test('invalidateByPattern drops only matching entries', () => {
    cache.set('user_funnel', {}, 'funnel');
    cache.set('admin_analytics', {}, 'admin');

    cache.invalidateByPattern('user_funnel');

    expect(cache.get('user_funnel', {})).toBeNull();
    expect(cache.get('admin_analytics', {})).toBe('admin');
  });
});
