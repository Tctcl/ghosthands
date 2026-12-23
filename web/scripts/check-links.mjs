// Fails when a built page links to a page, file or heading that is not in out/. Run after "pnpm build".
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const out = path.resolve('out');
const pages = (await readdir(out, { recursive: true })).filter((name) => name.endsWith('.html'));
const cache = new Map();
const read = async (file) => {
  if (!cache.has(file)) cache.set(file, await readFile(file, 'utf8'));
  return cache.get(file);
};

const problems = new Set();
for (const page of pages) {
  const url = `/${page.replaceAll('\\', '/').replace(/index\.html$/, '')}`;
  for (const [, href] of (await read(path.join(out, page))).matchAll(/<a\b[^>]*?\shref="([^"]+)"/g)) {
    const target = new URL(href.replaceAll('&amp;', '&'), `http://site${url}`);
    if (target.host !== 'site') continue;
    const file = path.join(out, decodeURIComponent(target.pathname));
    const html = target.pathname.endsWith('/') ? path.join(file, 'index.html') : file;
    if (!existsSync(html)) problems.add(`${url} -> ${href}`);
    else if (target.hash && html.endsWith('.html') && !(await read(html)).includes(`id="${decodeURIComponent(target.hash.slice(1))}"`)) problems.add(`${url} -> ${href} (no such heading)`);
  }
}
console.log(problems.size ? [...problems].join('\n') : `${pages.length} pages, all internal links work`);
process.exitCode = problems.size ? 1 : 0;
