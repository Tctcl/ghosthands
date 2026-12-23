import type { Metadata } from 'next';
import { features, statusLabel, type Status } from '@/data/features';
import { repoUrl } from '@/lib/shared';

export const metadata: Metadata = {
  title: 'Status',
  description: 'What is tested, what is built but not yet tested on hardware, and what is planned in Ghosthands.',
  alternates: { canonical: '/status/' },
};

const intro: Record<Status, string> = {
  tested: 'Seen working on the devices named here.',
  built: 'The code is there. Nobody has confirmed it on real hardware yet, so expect problems.',
  planned: 'Not built. No dates.',
};

export default function StatusPage() {
  return (
    <div className="wrap page">
      <header className="page__head">
        <h1>What works today</h1>
        <p className="lead">Everything Ghosthands does or is meant to do, sorted by how sure we are.</p>
      </header>
      {(['tested', 'built', 'planned'] as const).map((status) => (
        <section className="status" key={status} data-status={status}>
          <div>
            <h2>{statusLabel[status]}</h2>
            <p>{intro[status]}</p>
          </div>
          <ul>
            {features.filter((feature) => feature.status === status).map((feature) => (
              <li key={feature.name}>{feature.name}{feature.on && <small>{feature.on}</small>}</li>
            ))}
          </ul>
        </section>
      ))}
      <p>Something wrong here? <a href={`${repoUrl}/issues`}>Open an issue on GitHub</a>.</p>
    </div>
  );
}
