import { getCharLimit, getPlatformLimit, PLATFORM_LIMITS } from '../../lib/platformLimits';
import { PlatformLimitsMap } from '../../types';

describe('platformLimits', () => {
  it('has static fallbacks for every platform', () => {
    expect(PLATFORM_LIMITS.threads.charLimit).toBe(500);
    expect(PLATFORM_LIMITS.instagram.charLimit).toBe(2200);
    expect(PLATFORM_LIMITS.instagram.requiresMedia).toBe(true);
    expect(PLATFORM_LIMITS.facebook.charLimit).toBe(63206);
    expect(PLATFORM_LIMITS.bluesky.charLimit).toBe(300);
    expect(PLATFORM_LIMITS.mastodon.charLimit).toBe(500);
  });

  it('getCharLimit uses the static map when no remote limits are given', () => {
    expect(getCharLimit('bluesky')).toBe(300);
    expect(getCharLimit('threads')).toBe(500);
  });

  it('getCharLimit prefers remote limits', () => {
    const remote: PlatformLimitsMap = {
      bluesky: { ...PLATFORM_LIMITS.bluesky, charLimit: 350 },
    };
    expect(getCharLimit('bluesky', remote)).toBe(350);
    expect(getCharLimit('threads', remote)).toBe(500);
  });

  it('falls back to threads limits for unknown platforms', () => {
    expect(getCharLimit('myspace')).toBe(500);
    expect(getPlatformLimit(null).channelType).toBe('threads');
  });
});
