import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { Hand } from '@/components/hand';
import { LanguageLink } from '@/components/language-link';
import { useCasesIn } from '@/data/local';
import { localPath, type Language } from './language';
import { repoUrl } from './shared';

export function baseOptions(language: Language): BaseLayoutProps {
  return {
    nav: { title: <span className="brand"><Hand size={26} /> Ghosthands</span>, url: localPath(language, '/') },
    githubUrl: repoUrl,
  };
}

const labels = {
  en: { jobs: 'What it does', devices: 'Devices', status: 'Status', compare: 'Compare', docs: 'Docs', testers: 'Become a tester', download: 'Download' },
  de: { jobs: 'Was es kann', devices: 'Geräte', status: 'Stand', compare: 'Vergleich', docs: 'Doku', testers: 'Tester werden', download: 'Download' },
};

export function siteLinks(language: Language): NonNullable<BaseLayoutProps['links']> {
  const text = labels[language];
  const to = (path: string) => localPath(language, path);
  return [
    { type: 'menu', text: text.jobs, items: useCasesIn(language).map((item) => ({ text: item.nav, description: item.title, url: to(`/${item.slug}/`) })) },
    { text: text.devices, url: to('/devices/') },
    { text: text.status, url: to('/status/') },
    { text: text.compare, url: to('/compare/') },
    { text: text.docs, url: to('/docs/') },
    { text: text.testers, url: to('/testers/') },
    { text: text.download, url: to('/download/') },
    { type: 'custom', children: <LanguageLink /> },
  ];
}
