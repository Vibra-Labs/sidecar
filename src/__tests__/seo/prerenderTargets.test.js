import fs from 'fs';
import path from 'path';
import browserslist from 'browserslist';

const root = path.join(__dirname, '../../..');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

// react-snap pre-renders public pages with the Chromium bundled in puppeteer 1.x (Chrome 78).
// If production JS uses syntax Chrome 78 can't parse (e.g. `?.`, `??`), every page is
// pre-rendered empty and search engines see no content.
describe('production build targets', () => {
  test('include the Chrome version react-snap renders with', () => {
    const targets = browserslist(packageJson.browserslist.production);
    expect(targets).toContain('chrome 78');
  });
});
