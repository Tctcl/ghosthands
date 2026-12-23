import type { Metadata } from 'next';
import { StatusList } from '@/components/status-list';
import { repoUrl } from '@/lib/shared';

export const metadata: Metadata = {
  title: 'What works: tested features and phones',
  description: 'What works in Ghosthands today and on which phone, what is built but not yet tested on hardware, and what is planned.',
  alternates: { canonical: '/status/' },
};

export default function StatusPage() {
  return (
    <div className="wrap page">
      <header className="page__head">
        <h1>What works today</h1>
        <p className="lead">
          Green ran on the device named under it. Amber is written but nobody has confirmed it on real hardware, so
          expect problems. Grey isn&apos;t built and has no date.
        </p>
      </header>
      <StatusList />
      <p>Something wrong here? <a href={`${repoUrl}/issues`}>Open an issue on GitHub</a>.</p>
    </div>
  );
}
