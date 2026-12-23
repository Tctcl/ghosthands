import { pageTitles } from '@/data/seo';
import { statusLabel } from '@/data/features';
import { version } from '@/data/release';
import { useCases } from '@/data/use-cases';
import { repoUrl, siteUrl, summary } from '@/lib/shared';
import { docs } from '@/lib/source';

export const dynamic = 'force-static';

/** A short, honest index for AI assistants (llmstxt.org). */
export function GET() {
  const uses = useCases.map((item) => `- [${pageTitles[item.slug] ?? item.nav}](${siteUrl}/${item.slug}/): ${statusLabel[item.status]}. ${item.lead} ${item.statusNote}`);
  const pages = docs.getPages().map((page) => `- [${page.data.title}](${siteUrl}${page.url.replace(/\/$/, '')}/): ${page.data.description ?? ''}`);
  const text = `# Ghosthands

> ${summary}

Current version: ${version}, an alpha. Every page says what is tested, on which phone, and what is not.

## What it does

${uses.join('\n')}

## Project

- [What is tested](${siteUrl}/status/)
- [Download](${siteUrl}/download/)
- [Source code](${repoUrl}), MIT licence

## Docs

${pages.join('\n')}
`;
  return new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
}
