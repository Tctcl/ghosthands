// Copies the shared docs (site/docs and site/de/docs) into content/, where Fumadocs reads them.
// site/ stays the only source: tctcl.dev builds from the same files. Never edit content/ by hand.
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const site = path.resolve(web, '..', 'site');

const groups = [
  ['Start', 'Loslegen', ['index', 'install', 'getting-started', 'adb']],
  ['Use', 'Benutzen', ['camera-and-audio', 'games', 'rooms-and-many-phones', 'rescue', 'secure-screens']],
  ['Automate', 'Automatisieren', ['agents', 'apps', 'macros', 'script-api', 'sdks']],
  ['Background', 'Hintergrund', ['security', 'architecture', 'compared-with-scrcpy', 'faq']],
];

const languages = [
  { from: site, to: 'content/en', base: '/docs', label: 0 },
  { from: path.join(site, 'de'), to: 'content/de', base: '/de/docs', label: 1 },
];

function convert(text, base) {
  const [, frontmatter = '', body = text] = text.replaceAll('\r\n', '\n').match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
  // Fumadocs only needs title and description. hero and sidebar belong to Starlight.
  const keep = frontmatter.split('\n').filter((line) => /^(title|description):/.test(line));
  const links = body
    .replace(/\]\(\.\/docs\/([^)]*)\)/g, `](${base}/$1)`)
    .replaceAll('](../../)', `](${base}/)`)
    .replace(/\]\(\.\.\/([a-z][^)]*)\)/g, `](${base}/$1)`);
  return `---\n${keep.join('\n')}\n---\n${links}`;
}

for (const { from, to, base, label } of languages) {
  const target = path.join(web, to);
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });

  const files = (await readdir(path.join(from, 'docs'))).filter((name) => name.endsWith('.md'));
  const pages = [['index.md', path.join(from, 'index.md')], ...files.map((name) => [name, path.join(from, 'docs', name)])];
  for (const [name, source] of pages) {
    await writeFile(path.join(target, name), convert(await readFile(source, 'utf8'), base));
  }

  const names = new Set(pages.map(([name]) => name.replace(/\.md$/, '')));
  const order = groups.flatMap((group) => [`---${group[label]}---`, ...group[2].filter((name) => names.has(name))]);
  // "..." lists any page that is new in site/ and not in a group yet.
  await writeFile(path.join(target, 'meta.json'), JSON.stringify({ pages: [...order, '...'] }, null, 2));
  console.log(`${to}: ${pages.length} pages`);
}
