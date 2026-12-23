import { createFromSource } from 'fumadocs-core/search/server';
import { docsDe } from '@/lib/source';

export const revalidate = false;

export const { staticGET: GET } = createFromSource(docsDe, { language: 'german' });
