import Link from 'next/link';
import { statusLabel, type Status } from '@/data/features';
import { useCases } from '@/data/use-cases';
import { imprintUrl, repoUrl } from '@/lib/shared';
import { Hand } from './hand';

export function StatusChip({ status }: { status: Status }) {
  return <span className="chip" data-status={status}>{statusLabel[status]}</span>;
}

/** Holds the place of a real recording. Swap for a video or image once it exists; never for a mockup. */
export function Placeholder({ shot, ratio = 'wide' }: { shot: string; ratio?: 'wide' | 'tall' | 'square' }) {
  return (
    <figure className="placeholder" data-ratio={ratio}>
      <Hand size={40} color="var(--line)" />
      <figcaption>
        <span className="label">Placeholder: recording to come</span>
        {shot}
      </figcaption>
    </figure>
  );
}

export function Footer() {
  return (
    <footer className="foot">
      <div className="wrap foot__grid">
        <div>
          <p className="foot__brand"><Hand size={28} /> Ghosthands</p>
          <p className="fine">Free and open source under the MIT licence. Built on scrcpy&apos;s server by Genymobile and Romain Vimont (Apache-2.0).</p>
        </div>
        <nav aria-label="What it does">
          <p className="label">What it does</p>
          {useCases.map((item) => <Link key={item.slug} href={`/${item.slug}/`}>{item.nav}</Link>)}
        </nav>
        <nav aria-label="Project">
          <p className="label">Project</p>
          <Link href="/devices/">Devices</Link>
          <Link href="/status/">Status</Link>
          <Link href="/download/">Download</Link>
          <Link href="/testers/">Become a tester</Link>
          <Link href="/docs/">Docs</Link>
          <Link href="/de/docs/">Doku auf Deutsch</Link>
          <Link href="/de/testers/">Tester werden (Deutsch)</Link>
          <Link href="/compare/">Compared with other tools</Link>
        </nav>
        <nav aria-label="Elsewhere">
          <p className="label">Elsewhere</p>
          <a href={repoUrl}>GitHub</a>
          <a href="https://ko-fi.com/tctcl">Support on Ko-fi</a>
          <Link href="/privacy/">Privacy</Link>
          <a href={imprintUrl}>Impressum</a>
        </nav>
      </div>
      <p className="wrap fine">© 2026 Luke Hohlin (<a href="https://tctcl.de/">tctcl</a>). A <a href="https://tctcl.dev/">Tctcl Labs</a> release.</p>
    </footer>
  );
}

export function FooterDe() {
  return (
    <footer className="foot">
      <div className="wrap foot__grid">
        <div>
          <p className="foot__brand"><Hand size={28} /> Ghosthands</p>
          <p className="fine">Kostenlos und Open Source unter der MIT-Lizenz. Nutzt den Server von scrcpy von Genymobile und Romain Vimont (Apache-2.0).</p>
        </div>
        <nav aria-label="Projekt">
          <p className="label">Projekt</p>
          <Link href="/de/testers/">Tester werden</Link>
          <Link href="/de/docs/">Doku</Link>
          <Link href="/">Website auf Englisch</Link>
        </nav>
        <nav aria-label="Mehr">
          <p className="label">Mehr</p>
          <a href={repoUrl}>GitHub</a>
          <a href="https://ko-fi.com/tctcl">Auf Ko-fi unterstützen</a>
          <Link href="/privacy/#deutsch">Datenschutz</Link>
          <a href={imprintUrl}>Impressum</a>
        </nav>
      </div>
      <p className="wrap fine">© 2026 Luke Hohlin (<a href="https://tctcl.de/">tctcl</a>)</p>
    </footer>
  );
}
