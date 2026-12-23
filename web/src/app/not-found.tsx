import Link from 'next/link';
import { Hand } from '@/components/hand';

export default function NotFound() {
  return (
    <main className="site wrap page lost">
      <Hand size={96} />
      <h1>Nothing here</h1>
      <p className="lead">This page moved or never existed.</p>
      <p className="actions"><Link className="btn btn--primary" href="/">Go to the start page</Link><Link className="btn" href="/docs/">Open the docs</Link></p>
    </main>
  );
}
