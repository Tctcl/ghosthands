import type { Metadata } from 'next';
import Link from 'next/link';
import { repoUrl } from '@/lib/shared';

export const metadata: Metadata = {
  title: 'Download',
  description: 'The Ghosthands alpha for Windows and Linux is not out yet. Run it from source, or follow the repository for the first release.',
  alternates: { canonical: '/download/' },
};

const systems = [
  { name: 'Windows 10 and 11', files: 'Installer or portable zip', later: ['winget install --id Tctcl.Ghosthands -e'] },
  { name: 'Linux (x64)', files: 'AppImage, deb or rpm', later: ['yay -S ghosthands-bin'] },
];

export default function DownloadPage() {
  return (
    <div className="wrap page">
      <header className="page__head">
        <h1>The alpha isn&apos;t out yet</h1>
        <p className="lead">There is nothing to download today. When the first release is ready, it will be here and on GitHub.</p>
        <p className="actions">
          <a className="btn btn--primary" href={repoUrl}>Follow it on GitHub</a>
          <Link className="btn" href="/docs/install/">Run it from source</Link>
        </p>
      </header>
      <div className="split">
        {systems.map((system) => (
          <section className="card" key={system.name}>
            <h2>{system.name}</h2>
            <p>{system.files}</p>
            <button type="button" className="btn" disabled>Not available yet</button>
            <p className="fine">Planned command, doesn&apos;t work yet:</p>
            {system.later.map((command) => <pre key={command}><code>{command}</code></pre>)}
          </section>
        ))}
      </div>
      <section className="split">
        <div>
          <h2>Before you try the alpha</h2>
          <ul className="limits">
            <li>It is early and changes without notice. <Link href="/status/">See what is tested</Link>.</li>
            <li>Windows will show a SmartScreen warning, because the installer isn&apos;t signed yet. Only continue if the file came from the GitHub releases page.</li>
            <li>There is no macOS build.</li>
          </ul>
        </div>
        <div>
          <h2>What you need</h2>
          <ul className="limits">
            <li>An Android phone with USB debugging turned on.</li>
            <li>adb. On Windows, Ghosthands is built to download it from Google after you agree to the terms. On Linux, install it from your distribution.</li>
          </ul>
        </div>
      </section>
    </div>
  );
}
