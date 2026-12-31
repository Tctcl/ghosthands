import type { Metadata } from 'next';
import Link from 'next/link';
import { alternates } from '@/lib/language';

export const metadata: Metadata = {
  title: 'Privacy',
  description: 'What this website and the Ghosthands app do with your data. No cookies, no account, and nothing about your use of the app unless you choose to share it.',
  alternates: alternates('en', '/privacy/'),
};

export default function PrivacyPage() {
  return (
    <div className="wrap page prose-page">
      <header className="page__head">
        <h1>Privacy</h1>
        <p className="lead">No cookies, no account, and the app shares nothing unless you say so.</p>
        {/* Older links point to #deutsch, when both languages were on one page. */}
        <p id="deutsch"><Link href="/de/privacy/" lang="de" hrefLang="de">Auf Deutsch</Link></p>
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
          <li>It downloads files for reading text in pictures and for writing down speech from Hugging Face and GitHub, the first time you or an agent uses that. The reading and writing down then happens on your computer.</li>
          <li>If you connect an AI agent, what you ask it and what it sees goes to the company behind that agent. That can be your phone&apos;s screen, camera pictures and sound, websites and the windows of programs. You choose the agent and what it may do.</li>
          <li>If you let an agent use a browser, that browser opens websites like any other. Those websites see your IP address.</li>
          <li>The browser extension talks only to Ghosthands on your own computer. It works in tabs you hand over or that Ghosthands opens.</li>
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
          Responsible for this site is Luke Hohlin. The address is in the <Link href="/imprint/">imprint</Link>. You can ask
          what is stored about you, have it corrected, deleted, restricted or handed over, and object to it. You can also
          complain to a data protection authority.
        </p>
      </section>

      <p className="fine">December 2026</p>
    </div>
  );
}
