import type { Metadata } from 'next';
import Link from 'next/link';
import { CompareAll, CompareOne } from '@/components/compare';
import { readComparison } from '@/lib/compare';
import { repoUrl } from '@/lib/shared';

export const metadata: Metadata = {
  title: 'Compared with scrcpy, Escrcpy, Vysor and Phone Link',
  description: 'Ghosthands next to scrcpy, Escrcpy, QtScrcpy, Pinky, Vysor, Phone Link, DroidCam and others, feature by feature, with sources. Including where they are better.',
  alternates: { canonical: '/compare/' },
};

export default function ComparePage() {
  const comparison = readComparison();
  return (
    <div className="wrap page">
      <header className="page__head">
        <h1>Which one should you use?</h1>
        <p className="lead">
          Pick a tool to see it next to Ghosthands. We are strict with ourselves: Ghosthands is an alpha, and what
          hasn&apos;t been tested on a real phone only counts as partial.
        </p>
      </header>
      <CompareOne {...comparison} />
      <section>
        <h2>All of them at a glance</h2>
        <CompareAll {...comparison} />
        <p className="fine">Partial means limited, only on some systems, or built but not yet tested. No means we didn&apos;t find it in the tool&apos;s own documentation.</p>
      </section>
      <section>
        <h2>Pick something else if</h2>
        <ul className="plain">
          <li><strong>you only want the screen in a window:</strong> scrcpy is smaller and has more video options.</li>
          <li><strong>you want scrcpy with buttons, today:</strong> Escrcpy and QtScrcpy have been around for years.</li>
          <li><strong>you want an agent on an iPhone:</strong> Pinky does that. Ghosthands doesn&apos;t.</li>
          <li><strong>you have Windows 11 and want calls and messages on your PC:</strong> Phone Link is already there.</li>
          <li><strong>you use a Mac:</strong> there is no Ghosthands for macOS.</li>
        </ul>
      </section>
      <p>Facts come from each tool&apos;s official documentation, checked on 21 and 23 December 2026. <Link href="/docs/compared-with-scrcpy/#sources">See the sources</Link>, or <a href={`${repoUrl}/issues`}>tell us what is wrong</a>.</p>
    </div>
  );
}
