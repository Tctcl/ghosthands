'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Goes to the same page in the other language. */
export function LanguageLink() {
  const path = usePathname();
  const german = path === '/de' || path.startsWith('/de/');
  const target = german ? path.slice(3) || '/' : path.startsWith('/privacy') ? '/privacy/#deutsch' : `/de${path}`;
  return <Link className="language" href={target} lang={german ? 'en' : 'de'}>{german ? 'English' : 'Deutsch'}</Link>;
}
