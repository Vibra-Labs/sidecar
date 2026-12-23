import fs from 'fs';
import path from 'path';

const root = path.join(__dirname, '../../..');
const publicPages = require(path.join(root, 'scripts/public-pages.js'));

const appSource = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

describe('public pages list', () => {
  const urls = publicPages.map((page) => page.url);

  test('every listed page has a matching route in App.js', () => {
    urls.forEach((url) => {
      expect(appSource).toContain(`path="${url}"`);
    });
  });

  test('covers the blog articles and tool pages', () => {
    expect(urls).toEqual(
      expect.arrayContaining([
        '/blog/social-media-2026',
        '/blog/best-times-to-post-instagram',
        '/blog/best-times-to-post-on-threads',
        '/blog/post-to-threads-bluesky-mastodon',
        '/blog/how-to-schedule-threads-posts',
        '/help',
        '/tools',
        '/thread-creator',
        '/image-resizer',
        '/color-extractor',
        '/utm-builder',
        '/image-compressor',
        '/privacy',
      ])
    );
    expect(urls).not.toContain('/privacy-policy');
  });

  test('react-snap prerenders exactly the listed pages', () => {
    expect([...packageJson.reactSnap.include].sort()).toEqual([...urls].sort());
  });

  test('sitemap generation runs before build', () => {
    expect(packageJson.scripts.prebuild).toContain('generate-sitemap');
  });
});
