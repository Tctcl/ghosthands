import type { Metadata } from 'next';

export type Language = 'en' | 'de';

/** German pages live under /de/ with the same path as the English ones. */
export const localPath = (language: Language, path: string) => (language === 'de' ? `/de${path}` : path);

/** Tells search engines which page is the same one in the other language. */
export const alternates = (language: Language, path: string): Metadata['alternates'] => ({
  canonical: localPath(language, path),
  languages: { en: path, de: `/de${path}`, 'x-default': path },
});
