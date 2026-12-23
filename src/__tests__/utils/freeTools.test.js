import {
  getToolFromLocation,
  splitIntoThread,
  buildUtmUrl,
  getResizerSize,
  formatKb,
} from '../../utils/freeTools';

describe('getToolFromLocation', () => {
  it.each([
    ['/thread-creator', '', 'thread-creator'],
    ['/image-resizer', '', 'resizer'],
    ['/color-extractor', '', 'colors'],
    ['/utm-builder', '', 'utm'],
    ['/image-compressor', '', 'compressor'],
  ])('maps the %s route to its tool', (pathname, hash, tool) => {
    expect(getToolFromLocation(pathname, hash)).toBe(tool);
  });

  it.each([
    ['#thread-creator', 'thread-creator'],
    ['#resizer', 'resizer'],
    ['#colors', 'colors'],
    ['#utm', 'utm'],
    ['#compressor', 'compressor'],
  ])('maps the %s hash on /tools to its tool', (hash, tool) => {
    expect(getToolFromLocation('/tools', hash)).toBe(tool);
  });

  it('returns null for /tools without a hash so the current tool stays', () => {
    expect(getToolFromLocation('/tools', '')).toBeNull();
  });
});

describe('splitIntoThread', () => {
  it('returns no posts for blank text', () => {
    expect(splitIntoThread('   \n ', 500)).toEqual([]);
  });

  it('keeps short text as a single unnumbered post', () => {
    expect(splitIntoThread('Hello world', 500)).toEqual(['Hello world']);
  });

  it('splits on word boundaries and numbers each post', () => {
    const posts = splitIntoThread('one two three four', 9);
    expect(posts.map((p) => p.split('\n\n')[0])).toEqual(['one two', 'three', 'four']);
    expect(posts[0]).toBe('one two\n\n(1/3)');
    expect(posts[2]).toBe('four\n\n(3/3)');
  });

  it('keeps paragraph breaks inside a post', () => {
    expect(splitIntoThread('first\nsecond', 500)).toEqual(['first\nsecond']);
  });

  it('hard-splits a single word longer than the limit', () => {
    const posts = splitIntoThread('abcdefghij', 4).map((p) => p.split('\n\n')[0]);
    expect(posts).toEqual(['abcd', 'efgh', 'ij']);
  });
});

describe('buildUtmUrl', () => {
  it('returns an empty string without a URL', () => {
    expect(buildUtmUrl({ url: '', source: 'x' })).toBe('');
  });

  it('adds https:// and only the filled parameters', () => {
    expect(buildUtmUrl({ url: 'example.com', source: 'threads', medium: '', campaign: 'launch', term: '', content: '' }))
      .toBe('https://example.com/?utm_source=threads&utm_campaign=launch');
  });

  it('keeps existing query parameters', () => {
    expect(buildUtmUrl({ url: 'https://example.com/a?x=1', source: 'news', medium: 'email' }))
      .toBe('https://example.com/a?x=1&utm_source=news&utm_medium=email');
  });

  it('falls back to the raw text when it is not a valid URL', () => {
    expect(buildUtmUrl({ url: 'http://', source: 'x' })).toBe('http://');
  });
});

describe('getResizerSize', () => {
  it.each([
    ['square', { width: 1080, height: 1080 }],
    ['portrait', { width: 1080, height: 1350 }],
    ['story', { width: 1080, height: 1920 }],
  ])('returns preset dimensions for %s', (format, size) => {
    expect(getResizerSize(format, { width: 10, height: 10 })).toEqual(size);
  });

  it('uses the custom size for custom', () => {
    expect(getResizerSize('custom', { width: 800, height: 600 })).toEqual({ width: 800, height: 600 });
  });
});

describe('formatKb', () => {
  it('rounds bytes to whole kilobytes', () => {
    expect(formatKb(1536)).toBe('2 KB');
    expect(formatKb(0)).toBe('0 KB');
  });
});
