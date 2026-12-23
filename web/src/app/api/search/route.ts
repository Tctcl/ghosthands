import { createFromSource } from 'fumadocs-core/search/server';
import { docs } from '@/lib/source';

export const revalidate = false;

export const { staticGET: GET } = createFromSource(docs, { language: 'english' });
