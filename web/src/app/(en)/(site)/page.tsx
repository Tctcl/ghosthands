import type { Metadata } from 'next';
import { HomeContent } from '@/components/pages/home';
import { alternates } from '@/lib/language';

export const metadata: Metadata = {
  alternates: alternates('en', '/'),
};

export default function Page() {
  return <HomeContent language="en" />;
}
