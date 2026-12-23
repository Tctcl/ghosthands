import type { Metadata } from 'next';
import { DocsContent, docsMetadata } from '@/components/docs';
import { docsDe } from '@/lib/source';

type Props = { params: Promise<{ slug?: string[] }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return docsDe.generateParams();
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return docsMetadata('de', (await params).slug);
}

export default async function Page({ params }: Props) {
  return <DocsContent language="de" slug={(await params).slug} />;
}
