import type { MetadataRoute } from 'next';
import { useCases } from '@/data/use-cases';
import { siteUrl } from '@/lib/shared';
import { docs, docsDe } from '@/lib/source';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ['/', '/devices/', '/status/', '/compare/', '/testers/', '/de/testers/', '/download/', '/privacy/', ...useCases.map((item) => `/${item.slug}/`)];
  const docPages = [...docs.getPages(), ...docsDe.getPages()].map((page) => `${page.url.replace(/\/$/, '')}/`);
  return [...pages, ...docPages].map((path) => ({ url: `${siteUrl}${path}` }));
}
