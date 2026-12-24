import type { Metadata } from 'next';
import { HomeContent } from '@/components/pages/home';
import { homeTitleDe } from '@/data/seo';
import { alternates } from '@/lib/language';
import { summaryDe } from '@/lib/shared';

export const metadata: Metadata = {
  title: { absolute: homeTitleDe },
  description: summaryDe,
  alternates: alternates('de', '/'),
};

export default function Page() {
  return <HomeContent language="de" />;
}
