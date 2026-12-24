import Link from 'next/link';
import { AppData } from '@/components/app-data';
import { checksums, linuxFiles, releasePage, version, windowsFiles } from '@/data/release';
import { localPath, type Language } from '@/lib/language';

const systems = [
  { id: 'windows', name: 'Windows 10, 11 (x64)', files: windowsFiles, checksum: checksums.windows, later: 'winget install --id Tctcl.Ghosthands -e' },
  { id: 'linux', name: 'Linux (x64)', files: linuxFiles, checksum: checksums.linux, later: 'yay -S ghosthands-bin' },
] as const;

const texts = {
  en: {
    title: 'Try the alpha', lead: `Version ${version} is out for Windows and Linux. It works with Android phones, and things will break.`,
    forWindows: 'Download for Windows', forLinux: 'Download for Linux', guide: 'Install guide',
    tested: { windows: 'The installer works on Windows 11. Windows 10 hasn\'t been tried yet.', linux: 'Built, but nobody has tried these files yet.' },
    zip: 'Portable zip', sums: 'SHA-256 checksums', later: 'Comes with 1.0, doesn\'t work yet:', before: 'Before you try the alpha', need: 'What you need',
  },
  de: {
    title: 'Probier die Alpha aus', lead: `Version ${version} gibt es für Windows und Linux. Sie läuft mit Android-Handys, und manches geht noch kaputt.`,
    forWindows: 'Für Windows herunterladen', forLinux: 'Für Linux herunterladen', guide: 'Installationsanleitung',
    tested: { windows: 'Der Installer läuft unter Windows 11. Unter Windows 10 hat ihn noch niemand ausprobiert.', linux: 'Gebaut, aber diese Dateien hat noch niemand ausprobiert.' },
    zip: 'Zip ohne Installation', sums: 'SHA-256-Prüfsummen', later: 'Kommt mit 1.0, geht noch nicht:', before: 'Bevor du die Alpha ausprobierst', need: 'Das brauchst du',
  },
};

export function DownloadContent({ language }: { language: Language }) {
  const text = texts[language];
  const to = (path: string) => localPath(language, path);
  return (
    <div className="wrap page">
      <AppData language={language} />
      <header className="page__head">
        <h1>{text.title}</h1>
        <p className="lead">{text.lead}</p>
        <p className="actions">
          <a className="btn btn--primary" href={windowsFiles[0]?.href}>{text.forWindows}</a>
          <a className="btn" href="#linux">{text.forLinux}</a>
          <Link className="btn" href={to('/docs/install/')}>{text.guide}</Link>
        </p>
      </header>
      <div className="split">
        {systems.map((system) => (
          <section className="card" key={system.name} id={system.id}>
            <h2>{system.name}</h2>
            <p>{text.tested[system.id]}</p>
            <p className="row">
              {system.files.map((item) => <a className="btn" key={item.href} href={item.href}>{item.label === 'Portable zip' ? text.zip : item.label} ({item.size})</a>)}
            </p>
            <p className="fine"><a href={system.checksum}>{text.sums}</a></p>
            <p className="fine">{text.later}</p>
            <pre><code>{system.later}</code></pre>
          </section>
        ))}
      </div>
      <section className="split">
        <div>
          <h2>{text.before}</h2>
          {language === 'de' ? (
          <ul className="limits">
            <li>Sie ist früh dran und ändert sich ohne Ankündigung. <Link href="/de/status/">Sieh, was getestet ist</Link>.</li>
            <li>Windows zeigt eine SmartScreen-Warnung, weil der Installer noch nicht signiert ist. Mach nur weiter, wenn die Datei von dieser Seite oder von GitHub kommt.</li>
            <li>Was in dieser Version steckt: <a href={releasePage}>Versionshinweise auf GitHub</a> (Englisch).</li>
            <li>Du hast schon 0.1.0-alpha.1? Damit dir neuere Alphas angeboten werden, wähle in den Einstellungen unter Updates Preview.</li>
            <li>Ausprobiert? <Link href="/de/testers/">Sag uns, wie es lief</Link>, auch wenn alles geklappt hat.</li>
            <li>Die App fragt einmal, ob du teilen willst, wie du sie nutzt. Ohne dein Ja wird nichts gesendet. <Link href="/privacy/#deutsch">Was dazugehört</Link>.</li>
            <li>Die App gibt es bisher nur auf Englisch, und nicht für macOS.</li>
          </ul>
          ) : (
          <ul className="limits">
            <li>It is early and changes without notice. <Link href="/status/">See what is tested</Link>.</li>
            <li>Windows will show a SmartScreen warning, because the installer isn&apos;t signed yet. Only continue if the file came from this page or from GitHub.</li>
            <li>What is in this version: <a href={releasePage}>release notes on GitHub</a>.</li>
            <li>Already on 0.1.0-alpha.1? To be offered newer alphas, choose Preview in Settings under Updates.</li>
            <li>Tried it? <Link href="/testers/">Tell us how it went</Link>, also when it simply worked.</li>
            <li>The app asks once if you want to share how you use it. Nothing is sent unless you say yes. <Link href="/privacy/">What that includes</Link>.</li>
            <li>There is no macOS build.</li>
          </ul>
          )}
        </div>
        <div>
          <h2>{text.need}</h2>
          {language === 'de' ? (
          <ul className="limits">
            <li>Ein Android-Handy mit eingeschaltetem USB-Debugging. <Link href="/de/docs/getting-started/">So geht&apos;s</Link>.</li>
            <li>adb. Unter Windows kann Ghosthands es von Google laden, wenn du den Bedingungen zustimmst. Unter Linux installierst du es über deine Distribution.</li>
          </ul>
          ) : (
          <ul className="limits">
            <li>An Android phone with USB debugging turned on.</li>
            <li>adb. On Windows, Ghosthands is built to download it from Google after you agree to the terms. On Linux, install it from your distribution.</li>
          </ul>
          )}
        </div>
      </section>
    </div>
  );
}
