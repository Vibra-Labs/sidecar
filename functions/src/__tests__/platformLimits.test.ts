/**
 * Pre-scheduling validation against platform limits, so posts don't fail at publish time.
 * Limits are literal on purpose: they mirror each platform's real API constraints.
 */
import {
  validatePostAgainstLimits,
  validatePosts,
  validateContentForPlatforms,
  truncateContent,
} from '../config/platformLimits';
import { ChannelType } from '../types/channel';

const images = (n: number): Array<{ url: string }> => Array.from({ length: n }, (_, i) => ({ url: `img${i}.jpg` }));

describe('validatePostAgainstLimits', () => {
  test.each([
    ['bluesky', 300],
    ['threads', 500],
    ['mastodon', 500],
    ['twitter', 280],
    ['instagram', 2200],
    ['telegram', 4096],
  ] as Array<[ChannelType, number]>)('%s allows exactly %i characters and rejects one more', (channel, limit) => {
    const media = channel === 'instagram' ? images(1) : undefined;

    expect(validatePostAgainstLimits(channel, 'a'.repeat(limit), media)).toEqual([]);
    const [violation] = validatePostAgainstLimits(channel, 'a'.repeat(limit + 1), media);
    expect(violation).toMatchObject({ violationType: 'POST_TOO_LONG', limit, actual: limit + 1 });
    expect(violation.suggestedContent!.length).toBeLessThanOrEqual(limit);
  });

  test.each([
    ['bluesky', 4],
    ['mastodon', 4],
    ['threads', 10],
  ] as Array<[ChannelType, number]>)('%s allows %i images and rejects one more', (channel, max) => {
    expect(validatePostAgainstLimits(channel, 'hi', images(max))).toEqual([]);
    expect(validatePostAgainstLimits(channel, 'hi', images(max + 1))[0]).toMatchObject({ violationType: 'TOO_MANY_IMAGES', limit: max });
  });

  test('Bluesky rejects video and oversized (>1MB) images', () => {
    const types = validatePostAgainstLimits('bluesky', 'hi', [
      { type: 'video/mp4', url: 'v.mp4' },
      { url: 'big.jpg', size: 2 * 1024 * 1024 },
    ]).map(v => v.violationType);

    expect(types).toEqual(['VIDEO_NOT_SUPPORTED', 'IMAGE_TOO_LARGE']);
    expect(validatePostAgainstLimits('threads', 'hi', [{ type: 'video/mp4', url: 'v.mp4' }])).toEqual([]);
  });

  test('Instagram requires media', () => {
    expect(validatePostAgainstLimits('instagram', 'caption only')[0].violationType).toBe('MEDIA_REQUIRED');
  });
});

describe('validatePosts (batch used by POST /posts/schedule)', () => {
  test('cross-posting the same text splits valid and invalid posts per platform', () => {
    const text = 'a'.repeat(350);
    const result = validatePosts([
      { id: 'bsky', accountId: 'a1', channelType: 'bluesky', content: text },
      { id: 'thr', accountId: 'a2', channelType: 'threads', content: text },
      { id: 'img-only', accountId: 'a2', channelType: 'threads', content: '', media: images(1) },
    ]);

    expect(result.allValid).toBe(false);
    expect(result.validPosts.map(p => p.postId)).toEqual(['thr', 'img-only']);
    expect(result.invalidPosts.map(p => p.postId)).toEqual(['bsky']);
    expect(result.platformSummary.bluesky.valid).toBe(false);
    expect(result.platformSummary.threads.valid).toBe(true);
  });
});

describe('validateContentForPlatforms', () => {
  test('reports remaining/exceeded characters per platform', () => {
    const result = validateContentForPlatforms('a'.repeat(350), ['threads', 'bluesky']);

    expect(result.validPlatforms).toEqual(['threads']);
    expect(result.invalidPlatforms).toEqual(['bluesky']);
    expect(result.platforms.threads.charsRemaining).toBe(150);
    expect(result.platforms.bluesky.exceededBy).toBe(50);
  });
});

describe('truncateContent', () => {
  test('leaves fitting content untouched', () => {
    expect(truncateContent('a'.repeat(300), 300)).toBe('a'.repeat(300));
  });

  test('cuts at a word boundary and appends an ellipsis within the limit', () => {
    const content = 'This is a long sentence that needs to be truncated at a word boundary for readability';
    expect(truncateContent(content, 50)).toBe('This is a long sentence that needs to be...');
    expect(truncateContent('a'.repeat(350), 300)).toBe('a'.repeat(297) + '...');
  });
});
