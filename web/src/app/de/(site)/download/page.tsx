import type { Metadata } from 'next';
import { DownloadContent } from '@/components/pages/download';
import { alternates } from '@/lib/language';

export const metadata: Metadata = {
  title: 'Download für Windows und Linux',
  description: 'Lade die Alpha von Ghosthands für Windows und Linux von GitHub herunter, oder starte sie aus dem Quellcode.',
  alternates: alternates('de', '/download/'),
};

export default function Page() {
  return <DownloadContent language="de" />;
}
