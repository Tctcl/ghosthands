import type { Metadata } from 'next';
import { imprintUrl } from '@/lib/shared';

export const metadata: Metadata = {
  title: 'Privacy',
  description: 'What this website and the Ghosthands app do with your data. No tracking, no cookies, no account.',
  alternates: { canonical: '/privacy/' },
};

export default function PrivacyPage() {
  return (
    <div className="wrap page prose-page">
      <header className="page__head">
        <h1>Privacy</h1>
        <p className="lead">No tracking, no cookies, no account. <a href="#deutsch">Auf Deutsch</a></p>
      </header>

      <section>
        <h2>This website</h2>
        <p>
          When you open a page, the server sees your IP address, the time, the address of the page and your
          browser&apos;s name. It needs that to send you the page and to keep the server safe (Art. 6(1)(f) GDPR). These
          logs are deleted after 7 days at most.
        </p>
        <p>
          Fonts and search come from this site, not from other companies. If you switch between light and dark, your
          browser remembers it. That never leaves your device.
        </p>
      </section>

      <section>
        <h2>The app</h2>
        <p>Ghosthands runs on your computer. It has no account and sends no usage data to us. It goes online for these things:</p>
        <ul>
          <li>It asks GitHub whether there is a new version. You can turn that off in the settings.</li>
          <li>It downloads adb from Google if you click the button for it.</li>
          <li>If you report a problem, it shows you the text first and then opens it as a draft on GitHub. You decide whether to post it.</li>
          <li>If you connect an AI agent, what the agent sees of your phone goes to the company behind that agent. You choose the agent and what it may do.</li>
        </ul>
      </section>

      <section>
        <h2>Your rights</h2>
        <p>
          Responsible for this site is Luke Hohlin. The address is in the <a href={imprintUrl}>Impressum</a>. You can ask
          what is stored about you, have it corrected, deleted, restricted or handed over, and object to it. You can also
          complain to a data protection authority.
        </p>
      </section>

      <section id="deutsch" lang="de">
        <h2>Datenschutz auf Deutsch</h2>
        <p>
          <strong>Diese Website:</strong> Beim Aufruf einer Seite verarbeitet der Server IP-Adresse, Zeitpunkt,
          aufgerufene Adresse und Browserkennung, um die Seite auszuliefern und den Betrieb zu sichern (Art. 6 Abs. 1
          lit. f DSGVO). Diese Logs werden nach spätestens 7 Tagen gelöscht. Es gibt keine Cookies, kein Tracking und
          keine Inhalte von Dritten. Wechselst du zwischen hell und dunkel, merkt sich das nur dein Browser.
        </p>
        <p>
          <strong>Die App</strong> läuft auf deinem Computer, ohne Konto, und schickt uns keine Nutzungsdaten. Sie fragt bei
          GitHub nach neuen Versionen (abschaltbar) und lädt adb von Google, wenn du das anklickst. Meldest du ein Problem, siehst du den Text zuerst und entscheidest selbst, ob du ihn auf GitHub veröffentlichst. Verbindest du einen
          KI-Agenten, geht das, was er von deinem Handy sieht, an dessen Anbieter.
        </p>
        <p>
          <strong>Deine Rechte:</strong> Verantwortlich ist Luke Hohlin, die Anschrift steht im{' '}
          <a href={imprintUrl}>Impressum</a>. Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung,
          Datenübertragbarkeit und Widerspruch und kannst dich bei einer Aufsichtsbehörde beschweren.
        </p>
      </section>

      <p className="fine">December 2026</p>
    </div>
  );
}
