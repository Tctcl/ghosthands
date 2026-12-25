import type { Metadata } from 'next';
import Link from 'next/link';
import { linuxFiles, version, windowsFiles } from '@/data/release';
import { alternates } from '@/lib/language';
import { repoUrl, discordUrl } from '@/lib/shared';

export const metadata: Metadata = {
  title: 'Tester gesucht für die Alpha',
  description: 'Ghosthands bringt dein Android-Handy auf den PC und lief bisher auf zwei Handys. Probier es auf deinem aus und sag uns, was klappt und was nicht.',
  alternates: alternates('de', '/testers/'),
};

const deviceReport = `${repoUrl}/issues/new?template=device_report_de.yml`;

const wanted = [
  { title: 'Handys anderer Marken', text: 'Wir haben ein Pixel 7 Pro und ein Nothing Phone (A059). Wie es auf Samsung, Xiaomi, OnePlus, Motorola und allen anderen läuft, wissen wir nicht. Verbinde es, klick dich durch, kopier eine Datei.' },
  { title: 'Die Webcam außerhalb von OBS', text: 'In OBS unter Windows 11 klappt sie. Probier sie in Discord, Teams, Zoom oder im Browser aus und schreib dazu, wo.' },
  { title: 'Windows 10', text: 'Dort hat es noch niemand installiert. Schon ob der Installer startet, ist einen Bericht wert.' },
  { title: 'Linux', text: 'AppImage, deb und rpm hat noch niemand ausprobiert. Schreib auch deine Distribution dazu.' },
  { title: 'Ton', text: 'Das Handy als Mikrofon oder PC-Ton auf dem Handy. Für das Mikrofon brauchst du unter Windows VB-Cable, das du selbst installierst.' },
  { title: 'Die Agenten-Seitenleiste', text: 'Wähle in den Einstellungen OpenCode, Claude Code, Gemini oder Codex, klick auf Agent und bitte um etwas Harmloses. Kommt eine Antwort an?' },
  { title: 'Spiele', text: 'Leg Tasten oder ein Gamepad auf ein Offline-Spiel. Bitte nicht in Online-Spielen testen, dafür kannst du gesperrt werden.' },
  { title: 'Eigene Tastenkürzel', text: 'Leg unter Settings, Shortcuts eins an, das ein Makro startet oder einen Text tippt.' },
];

export default function TestersPageDe() {
  return (
    <div className="wrap page">
      <header className="page__head">
        <h1>Tester gesucht</h1>
        <p className="lead">
          Ghosthands bringt dein Android-Handy auf den PC. Bisher lief es nur auf zwei Handys, deins wäre das dritte.
          Such dir etwas von der Liste aus, probier es und sag uns, wie es lief. Programmieren musst du nicht.
        </p>
        <p className="actions">
          <a className="btn btn--primary" href={windowsFiles[0]?.href}>Für Windows herunterladen</a>
          <a className="btn" href="#linux">Für Linux herunterladen</a>
          <a className="btn" href={discordUrl}>Auf Discord fragen</a>
        </p>
        <p className="fine">Version {version}. Die App selbst gibt es bisher nur auf Englisch. <Link href="/testers/">This page in English</Link></p>
      </header>

      <section>
        <h2>So geht&apos;s</h2>
        <ol className="steps">
          <li>
            <strong>Installieren.</strong> Lade den Installer und starte ihn. Windows meldet vielleicht &bdquo;Der Computer wurde durch
            Windows geschützt&ldquo;, weil Ghosthands noch nicht signiert ist. Klick dann auf &bdquo;Weitere Informationen&ldquo; und
            &bdquo;Trotzdem ausführen&ldquo;, aber nur, wenn die Datei von dieser Seite oder von GitHub kommt.
          </li>
          <li>
            <strong>Handy vorbereiten.</strong> Öffne die Einstellungen, dann &bdquo;Über das Telefon&ldquo;, und tippe siebenmal auf
            &bdquo;Build-Nummer&ldquo;. Schalte danach in den Entwickleroptionen &bdquo;USB-Debugging&ldquo; ein. Bei Samsung steht die
            Nummer unter &bdquo;Telefoninfo&ldquo; und &bdquo;Softwareinformationen&ldquo;.
          </li>
          <li>
            <strong>Verbinden.</strong> Starte Ghosthands und folge der Einrichtung. Fehlt das Hilfsprogramm adb, kannst du es dort unter Windows von
            Google laden. Steck das Handy an, entsperre es und stimm der Frage nach USB-Debugging zu.
          </li>
          <li><strong>Ausprobieren.</strong> Klick auf dein Handy in der Liste. Jetzt solltest du seinen Bildschirm sehen.</li>
          <li><strong>Erzählen, wie es lief.</strong> Auf <a href={discordUrl}>Discord</a> oder im <a href={deviceReport}>Handy-Bericht</a>. Auch &bdquo;hat nicht geklappt&ldquo; hilft uns weiter.</li>
        </ol>
        <p>Es hakt? Frag auf <a href={discordUrl}>Discord</a>, gern auf Deutsch. Mehr steht in der <Link href="/de/docs/getting-started/">Anleitung</Link> und bei den <Link href="/de/docs/faq/">häufigen Fragen</Link>.</p>
      </section>

      <section>
        <h2>Darüber wissen wir am wenigsten</h2>
        <div className="split">
          {wanted.map((item) => <div className="card" key={item.title}><h3>{item.title}</h3><p>{item.text}</p></div>)}
        </div>
      </section>

      <section className="split">
        <div>
          <h2>Gut zu wissen</h2>
          <ul className="limits">
            <li>Es ist eine frühe Version. Nimm lieber kein Handy, auf dem etwas liegt, das du nirgendwo sonst gespeichert hast.</li>
            <li>Schalte USB-Debugging wieder aus, wenn du fertig bist.</li>
            <li>Die App fragt einmal, ob du teilen willst, wie du sie nutzt. Ohne dein Ja wird nichts gesendet. <Link href="/privacy/#deutsch">Datenschutz</Link></li>
            <li>Verbindest du einen KI-Agenten, geht das, was er auf dem Handy sieht, an seinen Anbieter. Nimm dafür ein Konto ohne private Daten.</li>
          </ul>
        </div>
        <div>
          <h2>So erreichst du uns</h2>
          <ul className="limits">
            <li>Am einfachsten auf <a href={discordUrl}>Discord</a>. Schreib, welches Handy du hast und wie es lief.</li>
            <li>Oder füll den <a href={deviceReport}>Handy-Bericht</a> auf GitHub aus. Er ist auf Deutsch, du brauchst dafür ein kostenloses Konto.</li>
            <li>Beides können andere lesen. Lass alles Private weg.</li>
          </ul>
        </div>
      </section>

      <section id="linux">
        <h2>Alle Downloads</h2>
        <p className="row">
          {windowsFiles.map((item) => <a className="btn" key={item.href} href={item.href}>Windows: {item.label === 'Portable zip' ? 'Zip ohne Installation' : item.label} ({item.size})</a>)}
        </p>
        <p className="row">
          {linuxFiles.map((item) => <a className="btn" key={item.href} href={item.href}>Linux: {item.label} ({item.size})</a>)}
        </p>
        <p className="fine">Für Windows 10, Windows 11 und Linux (x64). Unter Linux installierst du adb über deine Distribution.</p>
      </section>
    </div>
  );
}
