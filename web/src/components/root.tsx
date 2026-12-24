import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import { Provider } from '@/components/provider';
import type { Language } from '@/lib/language';
import { siteUrl, summary, summaryDe } from '@/lib/shared';
import { homeTitle, homeTitleDe } from '@/data/seo';
import '@/app/global.css';

const display = localFont({ src: '../fonts/bricolage-grotesque-latin-wght-normal.woff2', variable: '--font-bricolage', weight: '200 800' });
const sans = localFont({ src: '../fonts/geist-latin-wght-normal.woff2', variable: '--font-geist', weight: '100 900' });
const mono = localFont({ src: '../fonts/geist-mono-latin-wght-normal.woff2', variable: '--font-geist-mono', weight: '100 900', preload: false });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: homeTitle, template: '%s | Ghosthands' },
  description: summary,
  icons: { icon: '/ghosthands-app-icon.svg' },
  openGraph: { type: 'website', siteName: 'Ghosthands', images: '/og.png' },
  twitter: { card: 'summary_large_image' },
};

export const metadataDe: Metadata = { ...metadata, title: { default: homeTitleDe, template: '%s | Ghosthands' }, description: summaryDe, openGraph: { ...metadata.openGraph, locale: 'de_DE' } };

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0f1115' },
    { media: '(prefers-color-scheme: light)', color: '#f6f5f1' },
  ],
};

/** The outer page. Each language has its own root layout, so <html lang> is right for search engines and screen readers. */
export function Root({ language, children }: { language: Language; children: ReactNode }) {
  return (
    <html lang={language} className={`${display.variable} ${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <body>
        <Provider language={language}>{children}</Provider>
      </body>
    </html>
  );
}
