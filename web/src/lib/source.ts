import { loader } from 'fumadocs-core/source';
import { metaSchema, pageSchema } from 'fumadocs-core/source/schema';
import { defineDocs } from 'fumadocs-mdx/macro';

const en = defineDocs({
  dir: 'content/en',
  docs: { schema: pageSchema },
  meta: { schema: metaSchema },
});

const de = defineDocs({
  dir: 'content/de',
  docs: { schema: pageSchema },
  meta: { schema: metaSchema },
});

export const docs = loader(en.toFumadocsSource(), { baseUrl: '/docs' });
export const docsDe = loader(de.toFumadocsSource(), { baseUrl: '/de/docs' });
