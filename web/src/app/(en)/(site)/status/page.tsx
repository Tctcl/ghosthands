import type { Metadata } from 'next';
import { StatusContent } from '@/components/pages/status';
import { alternates } from '@/lib/language';

export const metadata: Metadata = {
  title: 'What works: tested features and phones',
  description: 'What works in Ghosthands today and on which phone, what is built but not yet tested on hardware, and what is planned.',
  alternates: alternates('en', '/status/'),
};

export default function Page() {
  return <StatusContent language="en" />;
}
