import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { Hand } from '@/components/hand';
import { useCases } from '@/data/use-cases';
import { repoUrl } from './shared';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: { title: <span className="brand"><Hand size={26} /> Ghosthands</span> },
    githubUrl: repoUrl,
  };
}

export const siteLinksDe: BaseLayoutProps['links'] = [
  { text: 'Tester werden', url: '/de/testers/' },
  { text: 'Doku', url: '/de/docs/' },
  { text: 'English', url: '/' },
];

export const siteLinks: BaseLayoutProps['links'] = [
  { type: 'menu', text: 'What it does', items: useCases.map((item) => ({ text: item.nav, description: item.title, url: `/${item.slug}/` })) },
  { text: 'Devices', url: '/devices/' },
  { text: 'Status', url: '/status/' },
  { text: 'Compare', url: '/compare/' },
  { text: 'Docs', url: '/docs/' },
  { text: 'Become a tester', url: '/testers/' },
  { text: 'Download', url: '/download/' },
];
