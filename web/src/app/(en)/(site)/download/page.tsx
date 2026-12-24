import type { Metadata } from 'next';
import Link from 'next/link';
import { AppData } from '@/components/app-data';
import { checksums, linuxFiles, releasePage, version, windowsFiles } from '@/data/release';

export const metadata: Metadata = {
  title: 'Download for Windows and Linux',
  description: 'Download the Ghosthands alpha for Windows and Linux from GitHub, or run it from source.',
  alternates: { canonical: '/download/' },
};

const systems = [
  { id: 'windows', name: 'Windows 10 and 11 (x64)', files: windowsFiles, checksum: checksums.windows, tested: 'The installer works on Windows 11. Windows 10 hasn\'t been tried yet.', later: 'winget install --id Tctcl.Ghosthands -e' },
  { id: 'linux', name: 'Linux (x64)', files: linuxFiles, checksum: checksums.linux, tested: 'Built, but nobody has tried these files yet.', later: 'yay -S ghosthands-bin' },
];

export default function DownloadPage() {
  return (
    <div className="wrap page">
      <AppData />
      <header className="page__head">
        <h1>Try the alpha</h1>
        <p className="lead">Version {version} is out for Windows and Linux. It works with Android phones, and things will break.</p>
        <p className="actions">
          <a className="btn btn--primary" href={windowsFiles[0]?.href}>Download for Windows</a>
          <a className="btn" href="#linux">Download for Linux</a>
          <Link className="btn" href="/docs/install/">Install guide</Link>
        </p>
      </header>
      <div className="split">
        {systems.map((system) => (
          <section className="card" key={system.name} id={system.id}>
            <h2>{system.name}</h2>
            <p>{system.tested}</p>
            <p className="row">
              {system.files.map((item) => <a className="btn" key={item.href} href={item.href}>{item.label} ({item.size})</a>)}
            </p>
            <p className="fine"><a href={system.checksum}>SHA-256 checksums</a></p>
            <p className="fine">Comes with 1.0, doesn&apos;t work yet:</p>
            <pre><code>{system.later}</code></pre>
          </section>
        ))}
      </div>
      <section className="split">
        <div>
          <h2>Before you try the alpha</h2>
          <ul className="limits">
            <li>It is early and changes without notice. <Link href="/status/">See what is tested</Link>.</li>
            <li>Windows will show a SmartScreen warning, because the installer isn&apos;t signed yet. Only continue if the file came from this page or from GitHub.</li>
            <li>What is in this version: <a href={releasePage}>release notes on GitHub</a>.</li>
            <li>Already on 0.1.0-alpha.1? To be offered newer alphas, choose Preview in Settings under Updates.</li>
            <li>Tried it? <Link href="/testers/">Tell us how it went</Link>, also when it simply worked.</li>
            <li>The app asks once if you want to share how you use it. Nothing is sent unless you say yes. <Link href="/privacy/">What that includes</Link>.</li>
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
