import { isPublished } from '../../utils/publishDate';

describe('isPublished', () => {
  const now = new Date('2026-10-30T12:00:00Z');

  it('treats content with no publish date as published', () => {
    expect(isPublished(undefined, now)).toBe(true);
  });

  it('hides content before its publish date', () => {
    expect(isPublished('2026-11-01', now)).toBe(false);
  });

  it('shows content from the start of its publish date (UTC)', () => {
    expect(isPublished('2026-11-01', new Date('2026-11-01T00:00:00Z'))).toBe(true);
    expect(isPublished('2026-11-01', new Date('2026-10-31T23:59:59Z'))).toBe(false);
  });

  it('shows content after its publish date', () => {
    expect(isPublished('2026-10-01', now)).toBe(true);
  });
});
