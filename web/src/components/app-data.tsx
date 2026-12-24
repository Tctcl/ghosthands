import { version } from '@/data/release';
import type { Language } from '@/lib/language';
import { repoUrl, siteUrl, summary, summaryDe } from '@/lib/shared';

/** Facts about the app for search engines (schema.org). No ratings: there are none. */
export function AppData({ language = 'en' }: { language?: Language }) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Ghosthands',
    url: `${siteUrl}/`,
    description: language === 'de' ? summaryDe : summary,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Windows 10, Windows 11, Linux',
    softwareVersion: version,
    downloadUrl: `${siteUrl}/download/`,
    image: `${siteUrl}/og.png`,
    license: `${repoUrl}/blob/main/LICENSE`,
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: 0, priceCurrency: 'EUR' },
    author: { '@type': 'Person', name: 'Luke Hohlin', url: 'https://tctcl.dev/' },
    sameAs: [repoUrl],
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />;
}
