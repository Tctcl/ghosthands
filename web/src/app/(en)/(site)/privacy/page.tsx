import type { Metadata } from 'next';
import { imprintUrl } from '@/lib/shared';

export const metadata: Metadata = {
  title: 'Privacy',
  description: 'What this website and the Ghosthands app do with your data. No cookies, no account, and nothing about your use of the app unless you choose to share it.',
  alternates: { canonical: '/privacy/' },
};

export default function PrivacyPage() {
  return (
    <div className="wrap page prose-page">
      <header className="page__head">
        <h1>Privacy</h1>
        <p className="lead">No cookies, no account, and the app shares nothing unless you say so. <a href="#deutsch">Auf Deutsch</a></p>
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
        <p>Ghosthands runs on your computer. It has no account. It goes online for these things:</p>
        <ul>
          <li>It asks GitHub whether there is a new version. You can turn that off in the settings.</li>
          <li>It downloads adb from Google if you click the button for it.</li>
          <li>If you report a problem, it shows you the text first and then opens it as a draft on GitHub. You decide whether to post it.</li>
          <li>If you connect an AI agent, what the agent sees of your phone goes to the company behind that agent. You choose the agent and what it may do.</li>
          <li>If you choose to share how you use the app, it sends that to our server. See below.</li>
        </ul>
        <h3>Sharing how you use the app</h3>
        <p>
          From version 0.1.0-alpha.3 the app asks whether you want to share everything, the basics or nothing. Until you
          choose, nothing is recorded or sent. You can change it at any time under Settings, Sharing (Art. 6(1)(a) GDPR).
        </p>
        <ul>
          <li>
            <strong>The basics:</strong> app version, Windows or Linux, language, roughly how long the app was open, phone
            model and Android version, what worked on the phone, and what failed.
          </li>
          <li>
            <strong>Everything:</strong> also which features you used, which agent programs connected, which kinds of
            action they did, how many taps were made, and which pages and buttons of Ghosthands you used, in order.
          </li>
          <li>
            <strong>Never:</strong> what is on your screens, what you type, where you tap, names, files, apps on your phone
            or serial numbers.
          </li>
        </ul>
        <p>
          Every start of the app gets a new random code, and nothing sent says who you are or which starts belong together. The
          data is on our own server. Single runs are deleted after 90 days, only totals stay. Under Settings, Sharing you
          can see what is sent and delete what you shared. The server uses your IP address to receive the data and does not
          store it with it.
        </p>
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
          <strong>Die App</strong> läuft auf deinem Computer, ohne Konto. Sie fragt bei
          GitHub nach neuen Versionen (abschaltbar) und lädt adb von Google, wenn du das anklickst. Meldest du ein Problem, siehst du den Text zuerst und entscheidest selbst, ob du ihn auf GitHub veröffentlichst. Verbindest du einen
          KI-Agenten, geht das, was er von deinem Handy sieht, an dessen Anbieter.
        </p>
        <p>
          <strong>Nutzung der App teilen:</strong> Ab Version 0.1.0-alpha.3 fragt die App, ob du alles, das Wichtigste oder
          nichts teilen willst. Bevor du wählst, wird nichts aufgezeichnet oder gesendet, und du kannst es jederzeit in den
          Einstellungen unter Sharing ändern (Art. 6 Abs. 1 lit. a DSGVO). Das Wichtigste sind App-Version, Windows oder
          Linux, Sprache, ungefähre Laufzeit, Handymodell und Android-Version, was auf dem Handy funktioniert hat und was
          nicht. Wählst du alles,
          kommt noch dazu: welche Funktionen du genutzt hast, welche Agenten-Programme verbunden waren und welche Art von
          Aktionen sie ausgeführt haben, wie oft getippt wurde und welche Seiten und Knöpfe von Ghosthands du in welcher
          Reihenfolge genutzt hast. Nie gesendet werden Bildschirminhalte, Eingaben,
          Tipp-Positionen, Namen, Dateien, Apps auf dem Handy oder Seriennummern. Jeder Start der App bekommt einen neuen
          zufälligen Code, und nichts Gesendetes sagt, wer du bist oder welche Starts zusammengehören. Die Daten liegen auf
          unserem eigenen Server. Einzelne Läufe werden nach 90 Tagen gelöscht, nur Summen bleiben. In den Einstellungen
          siehst du, was gesendet wird, und kannst es löschen. Deine IP-Adresse braucht der Server zum Empfang, sie wird
          nicht mit den Daten gespeichert.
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
