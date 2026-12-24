import { DocsLayout } from 'fumadocs-ui/layouts/docs';
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from 'fumadocs-ui/layouts/docs/page';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { LanguageLink } from '@/components/language-link';
import { getMDXComponents } from '@/components/mdx';
import { docTitles } from '@/data/seo';
import type { Language } from '@/lib/language';
import { baseOptions } from '@/lib/layout.shared';
import { repoUrl } from '@/lib/shared';
import { docs, docsDe } from '@/lib/source';

const sources = { en: docs, de: docsDe };

export function DocsShell({ language, children }: { language: Language; children: ReactNode }) {
  return (
    <DocsLayout tree={sources[language].getPageTree()} links={[{ type: 'custom', children: <LanguageLink /> }]} {...baseOptions(language)}>
      {children}
    </DocsLayout>
  );
}

export async function DocsContent({ language, slug }: { language: Language; slug: string[] | undefined }) {
  const page = sources[language].getPage(slug);
  if (!page) notFound();
  const { body: Body, toc } = await page.data.load();
  const folder = language === 'en' ? 'site' : 'site/de';
  const file = page.path === 'index.md' ? 'index.md' : `docs/${page.path}`;

  return (
    <DocsPage toc={toc}>
      <DocsTitle>{page.data.title}</DocsTitle>
      <DocsDescription>{page.data.description}</DocsDescription>
      <DocsBody lang={language}>
        <Body components={getMDXComponents()} />
        <p className="docs-edit">
          <a href={`${repoUrl}/blob/main/${folder}/${file}`}>
            {language === 'en' ? 'Edit this page on GitHub' : 'Diese Seite auf GitHub bearbeiten'}
          </a>
        </p>
      </DocsBody>
    </DocsPage>
  );
}

export function docsMetadata(language: Language, slug: string[] | undefined): Metadata {
  const page = sources[language].getPage(slug);
  if (!page) notFound();
  const path = slug?.length ? `${slug.join('/')}/` : '';
  return {
    title: docTitles[language][slug?.join('/') ?? ''] ?? page.data.title,
    description: page.data.description ?? null,
    alternates: {
      canonical: language === 'en' ? `/docs/${path}` : `/de/docs/${path}`,
      languages: { en: `/docs/${path}`, de: `/de/docs/${path}`, 'x-default': `/docs/${path}` },
    },
  };
}
