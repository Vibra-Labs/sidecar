import * as fs from 'fs';
import * as path from 'path';

const read = (file: string): string => fs.readFileSync(path.join(__dirname, file), 'utf8');

test('email links open pages that exist', () => {
  const routes: string[] = [...read('../../../src/App.tsx').matchAll(/path="(\/[^"*:]*)"/g)].map(match => match[1]);
  const links: string[] = [...read('../services/emailTemplates.ts').matchAll(/\$\{baseUrl\}(\/[\w/-]+)/g)]
    .map(match => match[1])
    .filter(link => !link.startsWith('/api/'));

  expect(links.length).toBeGreaterThan(0);
  expect(links.filter(link => !routes.includes(link))).toEqual([]);
});
