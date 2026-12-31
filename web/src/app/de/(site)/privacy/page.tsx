import type { Metadata } from 'next';
import Link from 'next/link';
import { alternates } from '@/lib/language';

export const metadata: Metadata = {
  title: 'Datenschutz',
  description: 'Was diese Website und die Ghosthands-App mit deinen Daten machen. Keine Cookies, kein Konto, und nichts über deine Nutzung, außer du teilst es.',
  alternates: alternates('de', '/privacy/'),
};

export default function DatenschutzPage() {
  return (
    <div className="wrap page prose-page">
      <header className="page__head">
        <h1>Datenschutz</h1>
        <p className="lead">Keine Cookies, kein Konto, und die App teilt nichts, solange du nicht ja sagst.</p>
      </header>

      <section>
        <h2>Diese Website</h2>
        <p>
          Beim Aufruf einer Seite sieht der Server deine IP-Adresse, den Zeitpunkt, die Adresse der Seite und die Kennung
          deines Browsers. Er braucht das, um dir die Seite zu schicken und den Betrieb zu sichern (Art. 6 Abs. 1 lit. f
          DSGVO). Diese Logs werden nach spätestens 7 Tagen gelöscht.
        </p>
        <p>
          Schriften und Suche kommen von dieser Website, nicht von anderen Firmen. Wechselst du zwischen hell und dunkel,
          merkt sich das dein Browser. Das verlässt dein Gerät nicht.
        </p>
      </section>

      <section>
        <h2>Die App</h2>
        <p>Ghosthands läuft auf deinem Computer und hat kein Konto. Dafür geht es ins Internet:</p>
        <ul>
          <li>Es fragt bei GitHub, ob es eine neue Version gibt. Das kannst du in den Einstellungen abschalten.</li>
          <li>Es lädt adb von Google, wenn du auf den Knopf dafür klickst.</li>
          <li>Meldest du ein Problem, siehst du zuerst den Text. Dann öffnet er sich als Entwurf auf GitHub, und du entscheidest, ob du ihn veröffentlichst.</li>
          <li>Sie lädt Dateien zum Lesen von Text in Bildern und zum Mitschreiben von Sprache von Hugging Face und GitHub, sobald du oder ein Agent das zum ersten Mal nutzt. Gelesen und mitgeschrieben wird dann auf deinem Computer.</li>
          <li>Verbindest du einen KI-Agenten, geht das, was du ihn fragst und was er sieht, an die Firma hinter dem Agenten. Das können der Bildschirm deines Handys, Kamerabilder und Ton, Websites und Fenster von Programmen sein. Du wählst den Agenten und was er darf.</li>
          <li>Lässt du einen Agenten einen Browser nutzen, öffnet der Websites wie jeder andere Browser. Diese Websites sehen deine IP-Adresse.</li>
          <li>Die Browser-Erweiterung spricht nur mit Ghosthands auf deinem eigenen Computer. Sie arbeitet in Tabs, die du übergibst oder die Ghosthands öffnet.</li>
          <li>Willst du teilen, wie du die App nutzt, schickt sie das an unseren Server. Mehr dazu unten.</li>
        </ul>
        <h3>Teilen, wie du die App nutzt</h3>
        <p>
          Ab Version 0.1.0-alpha.3 fragt die App, ob du alles, das Wichtigste oder nichts teilen willst. Bevor du wählst,
          wird nichts aufgezeichnet oder gesendet. Du kannst es jederzeit unter Settings, Sharing ändern (Art. 6 Abs. 1
          lit. a DSGVO).
        </p>
        <ul>
          <li>
            <strong>Das Wichtigste:</strong> App-Version, Windows oder Linux, Sprache, ungefähre Laufzeit, Handymodell und
            Android-Version, was auf dem Handy funktioniert hat und was nicht.
          </li>
          <li>
            <strong>Alles:</strong> dazu noch, welche Funktionen du genutzt hast, welche Agenten-Programme verbunden waren,
            welche Art von Aktionen sie ausgeführt haben, wie oft getippt wurde und welche Seiten und Knöpfe von Ghosthands
            du in welcher Reihenfolge genutzt hast.
          </li>
          <li>
            <strong>Nie:</strong> was auf deinen Bildschirmen ist, was du tippst, wohin du tippst, Namen, Dateien, Apps auf
            deinem Handy oder Seriennummern.
          </li>
        </ul>
        <p>
          Jeder Start der App bekommt einen neuen zufälligen Code, und nichts Gesendetes sagt, wer du bist oder welche
          Starts zusammengehören. Die Daten liegen auf unserem eigenen Server. Einzelne Läufe werden nach 90 Tagen
          gelöscht, nur Summen bleiben. Unter Settings, Sharing siehst du, was gesendet wird, und kannst löschen, was du
          geteilt hast. Der Server braucht deine IP-Adresse zum Empfang und speichert sie nicht mit den Daten.
        </p>
      </section>

      <section>
        <h2>Deine Rechte</h2>
        <p>
          Verantwortlich für diese Website ist Luke Hohlin. Die Anschrift steht im <Link href="/de/imprint/">Impressum</Link>.
          Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit und Widerspruch und
          kannst dich bei einer Datenschutzbehörde beschweren.
        </p>
      </section>

      <p className="fine">Dezember 2026</p>
    </div>
  );
}
