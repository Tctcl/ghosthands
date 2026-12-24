import type { Metadata } from 'next';
import { UseCaseContent, useCaseMetadata } from '@/components/pages/use-case';
import { useCases } from '@/data/use-cases';

type Props = { params: Promise<{ useCase: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return useCases.map((item) => ({ useCase: item.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return useCaseMetadata('en', (await params).useCase);
}

export default async function Page({ params }: Props) {
  return <UseCaseContent language="en" slug={(await params).useCase} />;
}
