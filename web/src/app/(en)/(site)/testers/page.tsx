import type { Metadata } from 'next';
import Link from 'next/link';
import { alternates } from '@/lib/language';
import { discordUrl, repoUrl } from '@/lib/shared';

export const metadata: Metadata = {
  title: 'Testers wanted for the alpha',
  description: 'Ghosthands has been tested on two Android phones. Try it on yours and tell us what works and what breaks. No code needed.',
  alternates: alternates('en', '/testers/'),
};

const deviceReport = `${repoUrl}/issues/new?template=device_report.yml`;
const bugReport = `${repoUrl}/issues/new?template=bug_report.yml`;

const wanted = [
  { title: 'Any phone that isn\'t ours', text: 'We have a Pixel 7 Pro and a Nothing Phone (A059). Samsung, Xiaomi, OnePlus, Motorola and everything else is unknown. Connect it, click around, copy a file.' },
  { title: 'The webcam outside OBS', text: 'It works in OBS on Windows 11. Try it in Discord, Teams, Zoom or a browser, and tell us which one you used.' },
  { title: 'Windows 10', text: 'Nobody has installed it there yet. Whether the installer runs at all is already worth a report.' },
  { title: 'Linux', text: 'The AppImage, deb and rpm have never been opened outside our build. Tell us your distribution too.' },
  { title: 'Sound', text: 'Phone as a microphone, or PC sound on the phone. The microphone needs VB-Cable on Windows, which you install yourself.' },
  { title: 'The agent sidebar', text: 'Pick OpenCode, Claude Code, Gemini or Codex in the settings, press Agent and ask for something harmless. Does an answer arrive?' },
  { title: 'Games', text: 'Map keys or a gamepad to an offline game. Online games may ban you for this, so please don\'t test there.' },
  { title: 'Your own shortcuts', text: 'Add one that runs a macro or types a text, under Settings, Shortcuts.' },
];

export default function TestersPage() {
  return (
    <div className="wrap page">
      <header className="page__head">
        <h1>Testers wanted</h1>
        <p className="lead">
          Ghosthands has run on two phones so far. Yours would be the third. Pick one thing from the list, try it, and
          tell us how it went. You don&apos;t need to write code.{' '}
          <Link href="/de/testers/" lang="de">Auf Deutsch</Link>
        </p>
        <p className="actions">
          <Link className="btn btn--primary" href="/download/">Get the alpha</Link>
          <a className="btn" href={discordUrl}>Ask on Discord</a>
        </p>
      </header>
      <section>
        <h2>What we know least about</h2>
        <div className="split">
          {wanted.map((item) => <div className="card" key={item.title}><h3>{item.title}</h3><p>{item.text}</p></div>)}
        </div>
      </section>
      <section className="split">
        <div>
          <h2>How to report</h2>
          <ul className="limits">
            <li><a href={discordUrl}>Discord</a>: the easiest way. Ask when you&apos;re stuck, or just write which phone you have and how it went.</li>
            <li><a href={deviceReport}>Phone report</a>: for &quot;it works on my phone&quot; and &quot;it doesn&apos;t&quot;. Both help the same.</li>
            <li><a href={bugReport}>Bug report</a>: when one thing is broken and you can say how to repeat it.</li>
            <li>The two reports are forms on GitHub and need a free account there. Others can read them, and Discord too, so leave out anything private.</li>
          </ul>
        </div>
        <div>
          <h2>Before you start</h2>
          <ul className="limits">
            <li>It is an alpha. Use a phone you can live without for an evening, not the one with your only copy of something.</li>
            <li>You turn on USB debugging for this. Turn it off again when you&apos;re done.</li>
            <li>If you connect an AI agent, what it sees goes to the model behind it. Use an account with nothing private in it.</li>
          </ul>
        </div>
      </section>
      <p>Good reports end up in the <a href={`${repoUrl}/blob/main/docs/device-support.md`}>list of tested phones</a>.</p>
    </div>
  );
}
