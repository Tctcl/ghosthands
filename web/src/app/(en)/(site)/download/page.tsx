import type { Metadata } from 'next';
import { DownloadContent } from '@/components/pages/download';
import { alternates } from '@/lib/language';

export const metadata: Metadata = {
  title: 'Download for Windows and Linux',
  description: 'Download the Ghosthands alpha for Windows and Linux from GitHub, or run it from source.',
  alternates: alternates('en', '/download/'),
};

export default function Page() {
  return <DownloadContent language="en" />;
}
