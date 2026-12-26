import type { Metadata } from 'next';
import { ImprintPage } from '@/components/pages/imprint';
import { alternates } from '@/lib/language';

export const metadata: Metadata = {
  title: 'Imprint',
  description: 'Who is behind ghosthands.top and how to reach us.',
  alternates: alternates('en', '/imprint/'),
};

export default function Page() {
  return <ImprintPage language="en" />;
}
