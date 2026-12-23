/**
 * Single source of truth for indexable public pages.
 * Used by scripts/generate-sitemap.js and mirrored in package.json "reactSnap.include".
 * Authenticated /app/* routes are intentionally excluded.
 */
const today = new Date().toISOString().split('T')[0];

module.exports = [
  { url: '/', lastmod: today, changefreq: 'weekly', priority: 1.0, hreflang: true },
  { url: '/blog', lastmod: today, changefreq: 'weekly', priority: 0.9 },
  { url: '/blog/hashtags-on-threads', lastmod: '2025-11-05', changefreq: 'monthly', priority: 0.8 },
  { url: '/blog/social-media-2026', lastmod: '2026-01-15', changefreq: 'monthly', priority: 0.8 },
  { url: '/blog/best-times-to-post-instagram', lastmod: '2026-02-01', changefreq: 'monthly', priority: 0.8 },
  { url: '/blog/best-times-to-post-on-threads', lastmod: '2026-10-24', changefreq: 'monthly', priority: 0.8 },
  // publishDate: left out of the sitemap until that day (a scheduled deploy in firebase-hosting-merge.yml publishes it)
  { url: '/blog/how-to-schedule-threads-posts', lastmod: '2026-11-01', publishDate: '2026-11-01', changefreq: 'monthly', priority: 0.8 },
  { url: '/blog/post-to-threads-bluesky-mastodon', lastmod: '2026-11-08', publishDate: '2026-11-08', changefreq: 'monthly', priority: 0.8 },
  { url: '/social-media-tips', lastmod: '2025-10-15', changefreq: 'monthly', priority: 0.8 },
  { url: '/help', lastmod: today, changefreq: 'monthly', priority: 0.6 },
  { url: '/tools', lastmod: today, changefreq: 'monthly', priority: 0.8 },
  { url: '/thread-creator', lastmod: today, changefreq: 'monthly', priority: 0.7 },
  { url: '/image-resizer', lastmod: today, changefreq: 'monthly', priority: 0.7 },
  { url: '/color-extractor', lastmod: today, changefreq: 'monthly', priority: 0.7 },
  { url: '/utm-builder', lastmod: today, changefreq: 'monthly', priority: 0.7 },
  { url: '/image-compressor', lastmod: today, changefreq: 'monthly', priority: 0.7 },
  { url: '/privacy', lastmod: today, changefreq: 'yearly', priority: 0.3 },
  { url: '/terms', lastmod: today, changefreq: 'yearly', priority: 0.3 },
  { url: '/data-deletion', lastmod: today, changefreq: 'yearly', priority: 0.3 },
];
