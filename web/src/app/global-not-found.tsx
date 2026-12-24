import type { Metadata } from 'next';
import Link from 'next/link';
import { Hand } from '@/components/hand';
import { Root } from '@/components/root';

export const metadata: Metadata = { title: 'Page not found | Ghosthands', robots: { index: false } };

export default function NotFound() {
  return (
    <Root language="en"><main className="site"><div className="wrap page lost">
      <Hand size={96} />
      <h1>Nothing here</h1>
      <p className="lead">This page moved or never existed.</p>
      <p className="actions"><Link className="btn btn--primary" href="/">Go to the start page</Link><Link className="btn" href="/docs/">Open the docs</Link><Link className="btn" href="/de/" lang="de">Zur deutschen Startseite</Link></p>
    </div></main></Root>
  );
}
