import type { MetadataRoute } from 'next';
import { useCases } from '@/data/use-cases';
import { siteUrl } from '@/lib/shared';
import { docs, docsDe } from '@/lib/source';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  const both = ['/', '/devices/', '/status/', '/compare/', '/testers/', '/download/', '/privacy/', '/imprint/', ...useCases.map((item) => `/${item.slug}/`)];
  const pages = [...both, ...both.map((path) => `/de${path}`)];
  const docPages = [...docs.getPages(), ...docsDe.getPages()].map((page) => `${page.url.replace(/\/$/, '')}/`);
  return [...pages, ...docPages].map((path) => ({ url: `${siteUrl}${path}` }));
}
