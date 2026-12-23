import i18n from '../i18n';

const BANNED = [/month of content/i, /full month of posts/i, /months of content/i, /one click/i, /30 days of content/i];
const PLATFORMS = ['Threads', 'Instagram', 'Facebook', 'Bluesky', 'Mastodon'];

const collectLandingStrings = (obj, prefix = '') =>
  Object.entries(obj).flatMap(([key, value]) => {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') return fullKey.startsWith('landing') ? [[fullKey, value]] : [];
    return collectLandingStrings(value, fullKey);
  });

describe('landing copy', () => {
  const landingStrings = collectLandingStrings(i18n.options.resources.en.translation);

  test('makes no "month of content in one click" promise', () => {
    const offenders = landingStrings.filter(([, value]) =>
      BANNED.some((re) => re.test(value))
    );
    expect(offenders).toEqual([]);
  });

  test('SEO copy is multi-platform', () => {
    const strings = Object.fromEntries(landingStrings);
    const seoTitle = strings['landing.seo.title'];
    const seoKeywords = strings['landing.seo.keywords'];
    const ctaTitle = strings['landing.cta.title'];

    expect(seoTitle).not.toMatch(/for Threads$/i);
    expect(ctaTitle).not.toMatch(/Threads/);
    expect(strings['landing.hero.subtitle']).not.toMatch(/Threads/);
    PLATFORMS.forEach((platform) => {
      expect(seoKeywords.toLowerCase()).toContain(platform.toLowerCase());
    });
    PLATFORMS.forEach((platform) => {
      expect(strings['landing.seo.description']).toContain(platform);
    });
  });
});
