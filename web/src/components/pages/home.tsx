import Link from 'next/link';
import { AppData } from '@/components/app-data';
import { CompareAll } from '@/components/compare';
import { DemoVideo, WebcamVideo } from '@/components/demo-video';
import { More } from '@/components/more';
import { PatchDemo } from '@/components/patch-demo';
import { PauseDemo } from '@/components/pause-demo';
import { Placeholder, StatusChip } from '@/components/parts';
import { Shelf } from '@/components/shelf';
import { StatusBoard } from '@/components/status-board';
import type { Status } from '@/data/features';
import { readComparison } from '@/lib/compare';
import { localPath, type Language } from '@/lib/language';
import { repoUrl, tagline } from '@/lib/shared';

const jobs: { href: string; status: Status }[] = [
  { href: '/use/', status: 'tested' },
  { href: '/automate/', status: 'built' },
  { href: '/rescue/', status: 'built' },
];

const texts = {
  en: {
    title: tagline,
    lead: 'Some devices only work when a person holds them. Ghosthands lets you use, automate and fix them from your PC: yourself, with a script, or with an AI agent you can watch.',
    download: 'Download the alpha', github: 'View on GitHub',
    ways: 'One job, three ways to do it', waysLead: 'Tap "Sign in" on a phone. Do it yourself, write it down, or ask for it.',
    hand: 'By hand', handText: 'Click it, like any window on your PC.', handShot: 'Mouse clicking Sign in on the live screen',
    script: 'By script', scriptText: 'Call the local API from TypeScript, Python or plain HTTP.',
    agent: 'By agent', agentText: 'Ask in plain words. These are the tools it calls over MCP.', agentAsk: '"Tap Sign in on my phone."', agentAllow: 'You allow control of the phone',
    jobs: [
      { title: 'Use it', text: 'The live screen in a window, under your mouse and keyboard. Files, extra screens and both cameras next to it.', shot: 'Typing a new contact on the live phone screen, then dragging a picture from the PC onto the phone' },
      { title: 'Automate it', text: 'Record a chore once and replay it. Call it from a script, or run it every morning.', shot: 'A recorded macro replaying step by step' },
      { title: 'Fix it', text: 'Get files off a phone with a dead screen. Guided setup and recovery for more devices is the plan.', shot: 'Files arriving from a phone with a broken screen' },
    ],
    webcam: 'Your phone is a webcam, too', webcamLead: 'Pick the front or back camera and it shows up in OBS on Windows 11. Other programs haven\'t been tried yet. In OBS, each phone screen can be its own source too.', webcamLink: 'What works today',
    sound: 'And a mic, and a speaker', soundLead: 'Plug sound from one side into the other. Try it: pick a port on the phone, then a place on your PC.', soundLink: 'How sound routing works',
    unseen: 'Nothing acts on your device unseen', unseenLead: 'Each agent has its own hand, with its own colour and name. It asks before it touches a device, and one shortcut stops all of them.', agentsLink: 'How agents work', securityLink: 'What is protected, and what isn\'t',
    more: 'There\'s more in the box', moreLead: 'All of this is built. Most of it still needs its test on real hardware.',
    lit: 'Lit means it works', litLead: 'Ghosthands is early. A light goes on here only after we saw the feature run on a real phone or an emulator.', litLink: 'What each one means', testers: 'Become a tester',
    compare: 'How it compares', compareLead: 'Next to scrcpy, Escrcpy, Vysor, Phone Link and others. Where they are better, it says so.', compareLink: 'Compare one by one',
    questions: 'Questions',
    faq: [
      { q: 'Which devices work today?', a: 'Android phones, tested on a Pixel 7 Pro and a Nothing Phone (A059). Most modern Android phones should work, but nobody has checked yours yet.' },
      { q: 'Is it free?', a: 'Yes. It is open source under the MIT licence. There is no account and no cloud service.' },
      { q: 'Does anything leave my PC?', a: 'Only what you allow. Ghosthands runs on your PC and talks to the device directly. It looks for updates on GitHub, and asks once if you want to share how you use the app, never what is on your screens. If you connect an AI agent, what it sees goes to the model behind that agent.' },
      { q: 'Do I need to root the phone?', a: 'No. You turn on USB debugging, a setting in Android\'s developer options.' },
      { q: 'Which PCs does it run on?', a: 'Windows 10, Windows 11 and Linux (x64). There is no macOS build.' },
      { q: 'When do other devices arrive?', a: 'One kind at a time, after Android 1.0. There are no dates. A device lights up on the shelf when it has been tested on real hardware.' },
    ],
  },
  de: {
    title: 'Hände für jedes Gerät.',
    lead: 'Manche Geräte funktionieren nur, wenn jemand sie in der Hand hält. Mit Ghosthands kannst du sie vom PC aus bedienen, automatisieren und reparieren: selbst, per Skript oder mit einem KI-Agenten, dem du zusehen kannst.',
    download: 'Alpha herunterladen', github: 'Auf GitHub ansehen',
    ways: 'Eine Aufgabe, drei Wege', waysLead: 'Auf dem Handy auf „Sign in“ tippen. Mach es selbst, schreib ein Skript oder bitte darum.',
    hand: 'Von Hand', handText: 'Klick drauf, wie in jedem Fenster am PC.', handShot: 'Die Maus klickt auf dem Live-Bildschirm auf Sign in',
    script: 'Per Skript', scriptText: 'Ruf die lokale API aus TypeScript, Python oder direkt über HTTP auf.',
    agent: 'Per Agent', agentText: 'Sag es in normalen Worten. Diese Werkzeuge ruft er über MCP auf.', agentAsk: '„Tippe auf meinem Handy auf Sign in.“', agentAllow: 'Du erlaubst die Steuerung des Handys',
    jobs: [
      { title: 'Bedienen', text: 'Der Live-Bildschirm in einem Fenster, mit deiner Maus und Tastatur. Daneben Dateien, zusätzliche Bildschirme und beide Kameras.', shot: 'Auf dem Live-Bildschirm wird ein neuer Kontakt eingetippt, dann ein Bild vom PC aufs Handy gezogen' },
      { title: 'Automatisieren', text: 'Nimm eine lästige Aufgabe einmal auf und spiel sie wieder ab. Ruf sie aus einem Skript auf oder lass sie jeden Morgen laufen.', shot: 'Ein aufgenommenes Makro läuft Schritt für Schritt ab' },
      { title: 'Reparieren', text: 'Hol Dateien von einem Handy mit totem Display. Geführte Einrichtung und Rettung für weitere Geräte sind geplant.', shot: 'Dateien kommen von einem Handy mit kaputtem Display an' },
    ],
    webcam: 'Dein Handy ist auch eine Webcam', webcamLead: 'Wähle die Front- oder Rückkamera, und sie erscheint in OBS unter Windows 11. Andere Programme hat noch niemand ausprobiert. In OBS kann auch jeder Handy-Bildschirm eine eigene Quelle sein.', webcamLink: 'Was heute läuft',
    sound: 'Und Mikrofon und Lautsprecher', soundLead: 'Verbinde den Ton der einen Seite mit der anderen. Probier es: Wähle einen Anschluss am Handy und dann ein Ziel am PC.', soundLink: 'So funktionieren die Tonverbindungen',
    unseen: 'Nichts passiert heimlich', unseenLead: 'Jeder Agent hat seine eigene Hand, mit eigener Farbe und eigenem Namen. Er fragt, bevor er ein Gerät anfasst, und ein Tastenkürzel stoppt alle.', agentsLink: 'So arbeiten Agenten', securityLink: 'Was geschützt ist und was nicht',
    more: 'Und es steckt noch mehr drin', moreLead: 'All das ist gebaut. Das meiste muss noch auf echten Geräten getestet werden.',
    lit: 'Was leuchtet, läuft', litLead: 'Ghosthands steht noch am Anfang. Ein Licht geht hier erst an, wenn wir die Funktion auf einem echten Handy oder einem Emulator laufen gesehen haben.', litLink: 'Was dahintersteckt', testers: 'Tester werden',
    compare: 'Im Vergleich', compareLead: 'Neben scrcpy, Escrcpy, Vysor, Smartphone-Link (Phone Link) und anderen. Wo sie besser sind, steht es da.', compareLink: 'Einzeln vergleichen',
    questions: 'Fragen',
    faq: [
      { q: 'Welche Geräte laufen heute?', a: 'Android-Handys, getestet auf einem Pixel 7 Pro und einem Nothing Phone (A059). Die meisten neueren Android-Handys sollten funktionieren, aber deins hat noch niemand ausprobiert.' },
      { q: 'Ist es kostenlos?', a: 'Ja. Es ist Open Source unter der MIT-Lizenz. Es gibt kein Konto und keinen Cloud-Dienst.' },
      { q: 'Verlässt etwas meinen PC?', a: 'Nur, was du erlaubst. Ghosthands läuft auf deinem PC und spricht direkt mit dem Gerät. Es sucht auf GitHub nach Updates und fragt einmal, ob du teilen willst, wie du die App nutzt, aber nie, was auf deinen Bildschirmen ist. Verbindest du einen KI-Agenten, geht das, was er sieht, an das Modell dahinter.' },
      { q: 'Muss ich das Handy rooten?', a: 'Nein. Du schaltest nur USB-Debugging ein, eine Einstellung in den Entwickleroptionen von Android.' },
      { q: 'Auf welchen PCs läuft es?', a: 'Windows 10, Windows 11 und Linux (x64). Eine Version für macOS gibt es nicht.' },
      { q: 'Gibt es die App auf Deutsch?', a: 'Noch nicht. Die App ist auf Englisch, diese Website und die Doku gibt es auf Deutsch.' },
      { q: 'Wann kommen andere Geräte?', a: 'Eine Geräteart nach der anderen, nach Android 1.0. Termine gibt es nicht. Ein Gerät leuchtet im Regal auf, wenn es auf echten Geräten getestet ist.' },
    ],
  },
};

export function HomeContent({ language }: { language: Language }) {
  const text = texts[language];
  const to = (path: string) => localPath(language, path);
  const chip = (status: Status) => <StatusChip status={status} language={language} />;
  return (
    <div>
      <AppData language={language} />
      <section className="hero">
        <div className="wrap hero__text">
          <h1>{text.title}</h1>
          <div>
            <p className="lead">{text.lead}</p>
            <p className="actions">
              <Link className="btn btn--primary" href={to('/download/')}>{text.download}</Link>
              <a className="btn" href={repoUrl}>{text.github}</a>
            </p>
          </div>
        </div>
        <Shelf language={language} />
      </section>

      <section className="wrap band">
        <h2>{text.ways}</h2>
        <p className="lead">{text.waysLead}</p>
        <div className="ways">
          <article>
            <h3>{text.hand}</h3>
            <p>{text.handText}</p>
            <Placeholder shot={text.handShot} ratio="square" language={language} />
            {chip('tested')}
          </article>
          <article>
            <h3>{text.script}</h3>
            <p>{text.scriptText}</p>
            <pre><code>{`const { devices } =
  await gh.listDevices();

await gh.tapElement({
  serial: devices[0].serial,
  text: "Sign in",
});`}</code></pre>
            {chip('built')}
          </article>
          <article>
            <h3>{text.agent}</h3>
            <p>{text.agentText}</p>
            <ol className="calls">
              <li className="calls__ask">{text.agentAsk}</li>
              <li><code>list_devices</code></li>
              <li><code>ui_tree</code></li>
              <li className="calls__you">{text.agentAllow}</li>
              <li><code>tap_element</code> &quot;Sign in&quot;</li>
            </ol>
            {chip('built')}
          </article>
        </div>
      </section>

      <section className="wrap band jobs">
        {jobs.map((job, index) => (
          <article key={job.href}>
            <div>
              <h2><Link href={to(job.href)}>{text.jobs[index]?.title}</Link></h2>
              <p className="lead">{text.jobs[index]?.text}</p>
              {chip(job.status)}
            </div>
            {job.href === '/use/' ? <DemoVideo name="use" label={text.jobs[index]?.shot ?? ''} language={language} /> : <Placeholder shot={text.jobs[index]?.shot ?? ''} language={language} />}
          </article>
        ))}
      </section>

      <section className="wrap band">
        <h2>{text.webcam}</h2>
        <p className="lead">{text.webcamLead}</p>
        <p className="row">{chip('tested')} <Link href={to('/camera/')}>{text.webcamLink}</Link></p>
        <WebcamVideo language={language} />
      </section>

      <section className="wrap band band--tight">
        <h2>{text.sound}</h2>
        <p className="lead">{text.soundLead}</p>
        <PatchDemo language={language} />
        <p className="row">{chip('built')} <Link href={to('/sound/')}>{text.soundLink}</Link></p>
      </section>

      <section className="band band--raised">
        <div className="wrap">
          <h2>{text.unseen}</h2>
          <p className="lead">{text.unseenLead}</p>
          <PauseDemo language={language} />
          <p className="row">{chip('built')} <Link href={to('/agents/')}>{text.agentsLink}</Link> <Link href={to('/docs/security/')}>{text.securityLink}</Link></p>
        </div>
      </section>

      <section className="wrap band">
        <h2>{text.more}</h2>
        <p className="lead">{text.moreLead}</p>
        <More language={language} />
      </section>

      <section className="wrap band band--tight">
        <h2>{text.lit}</h2>
        <p className="lead">{text.litLead}</p>
        <StatusBoard language={language} />
        <p className="actions"><Link className="btn" href={to('/status/')}>{text.litLink}</Link><Link className="btn" href={to('/testers/')}>{text.testers}</Link></p>
      </section>

      <section className="wrap band">
        <h2>{text.compare}</h2>
        <p className="lead">{text.compareLead}</p>
        <CompareAll {...readComparison(language)} language={language} />
        <p><Link className="btn" href={to('/compare/')}>{text.compareLink}</Link></p>
      </section>

      <section className="wrap band">
        <h2>{text.questions}</h2>
        <div className="faq">
          {text.faq.map((item) => (
            <details key={item.q}>
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
