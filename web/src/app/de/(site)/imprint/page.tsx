import type { Metadata } from 'next';
import { ImprintPage } from '@/components/pages/imprint';
import { alternates } from '@/lib/language';

export const metadata: Metadata = {
  title: 'Impressum',
  description: 'Wer hinter ghosthands.top steht und wie du uns erreichst.',
  alternates: alternates('de', '/imprint/'),
};

export default function Page() {
  return <ImprintPage language="de" />;
}
