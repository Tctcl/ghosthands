import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import { Provider } from '@/components/provider';
import { siteUrl, summary, tagline } from '@/lib/shared';
import './global.css';

const display = localFont({ src: '../fonts/bricolage-grotesque-latin-wght-normal.woff2', variable: '--font-bricolage', weight: '200 800' });
const sans = localFont({ src: '../fonts/geist-latin-wght-normal.woff2', variable: '--font-geist', weight: '100 900' });
const mono = localFont({ src: '../fonts/geist-mono-latin-wght-normal.woff2', variable: '--font-geist-mono', weight: '100 900', preload: false });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: `Ghosthands: ${tagline.toLowerCase().replace('.', '')}`, template: '%s | Ghosthands' },
  description: summary,
  icons: { icon: '/ghosthands-app-icon.svg' },
  openGraph: { type: 'website', siteName: 'Ghosthands', images: '/og.png' },
  twitter: { card: 'summary_large_image' },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0f1115' },
    { media: '(prefers-color-scheme: light)', color: '#f6f5f1' },
  ],
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <body>
        <Provider>{children}</Provider>
      </body>
    </html>
  );
}
