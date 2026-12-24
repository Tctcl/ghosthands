import type { Metadata } from 'next';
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
import { repoUrl, tagline } from '@/lib/shared';

export const metadata: Metadata = { alternates: { canonical: '/' } };

const jobs = [
  { href: '/use/', title: 'Use it', status: 'tested', text: 'The live screen in a window, under your mouse and keyboard. Files, extra screens and both cameras next to it.', shot: 'Typing a new contact on the live phone screen, then dragging a picture from the PC onto the phone' },
  { href: '/automate/', title: 'Automate it', status: 'built', text: 'Record a chore once and replay it. Call it from a script, or run it every morning.', shot: 'A recorded macro replaying step by step' },
  { href: '/rescue/', title: 'Fix it', status: 'built', text: 'Get files off a phone with a dead screen. Guided setup and recovery for more devices is the plan.', shot: 'Files arriving from a phone with a broken screen' },
] satisfies { href: string; title: string; status: Status; text: string; shot: string }[];

const faq = [
  { q: 'Which devices work today?', a: 'Android phones, tested on a Pixel 7 Pro and a Nothing Phone (A059). Most modern Android phones should work, but nobody has checked yours yet.' },
  { q: 'Is it free?', a: 'Yes. It is open source under the MIT licence. There is no account and no cloud service.' },
  { q: 'Does anything leave my PC?', a: 'Only what you allow. Ghosthands runs on your PC and talks to the device directly. It looks for updates on GitHub, and asks once if you want to share how you use the app, never what is on your screens. If you connect an AI agent, what it sees goes to the model behind that agent.' },
  { q: 'Do I need to root the phone?', a: 'No. You turn on USB debugging, a setting in Android\'s developer options.' },
  { q: 'Which PCs does it run on?', a: 'Windows 10, Windows 11 and Linux (x64). There is no macOS build.' },
  { q: 'When do other devices arrive?', a: 'One kind at a time, after Android 1.0. There are no dates. A device lights up on the shelf when it has been tested on real hardware.' },
];

export default function HomePage() {
  return (
    <div>
      <AppData />
      <section className="hero">
        <div className="wrap hero__text">
          <h1>{tagline}</h1>
          <div>
            <p className="lead">
              Some devices only work when a person holds them. Ghosthands lets you use, automate and fix them from your
              PC: yourself, with a script, or with an AI agent you can watch.
            </p>
            <p className="actions">
              <Link className="btn btn--primary" href="/download/">Download the alpha</Link>
              <a className="btn" href={repoUrl}>View on GitHub</a>
            </p>
          </div>
        </div>
        <Shelf />
      </section>

      <section className="wrap band">
        <h2>One job, three ways to do it</h2>
        <p className="lead">Tap &quot;Sign in&quot; on a phone. Do it yourself, write it down, or ask for it.</p>
        <div className="ways">
          <article>
            <h3>By hand</h3>
            <p>Click it, like any window on your PC.</p>
            <Placeholder shot="Mouse clicking Sign in on the live screen" ratio="square" />
            <StatusChip status="tested" />
          </article>
          <article>
            <h3>By script</h3>
            <p>Call the local API from TypeScript, Python or plain HTTP.</p>
            <pre><code>{`const { devices } =
  await gh.listDevices();

await gh.tapElement({
  serial: devices[0].serial,
  text: "Sign in",
});`}</code></pre>
            <StatusChip status="built" />
          </article>
          <article>
            <h3>By agent</h3>
            <p>Ask in plain words. These are the tools it calls over MCP.</p>
            <ol className="calls">
              <li className="calls__ask">&quot;Tap Sign in on my phone.&quot;</li>
              <li><code>list_devices</code></li>
              <li><code>ui_tree</code></li>
              <li className="calls__you">You allow control of the phone</li>
              <li><code>tap_element</code> &quot;Sign in&quot;</li>
            </ol>
            <StatusChip status="built" />
          </article>
        </div>
      </section>

      <section className="wrap band jobs">
        {jobs.map((job) => (
          <article key={job.href}>
            <div>
              <h2><Link href={job.href}>{job.title}</Link></h2>
              <p className="lead">{job.text}</p>
              <StatusChip status={job.status} />
            </div>
            {job.href === '/use/' ? <DemoVideo name="use" label={job.shot} /> : <Placeholder shot={job.shot} />}
          </article>
        ))}
      </section>

      <section className="wrap band">
        <h2>Your phone is a webcam, too</h2>
        <p className="lead">Pick the front or back camera and it shows up in OBS on Windows 11. Other programs haven&apos;t been tried yet, and the phone&apos;s screen as a camera is planned.</p>
        <p className="row"><StatusChip status="tested" /> <Link href="/camera/">What works today</Link></p>
        <WebcamVideo />
      </section>

      <section className="wrap band band--tight">
        <h2>And a mic, and a speaker</h2>
        <p className="lead">Plug sound from one side into the other. Try it: pick a port on the phone, then a place on your PC.</p>
        <PatchDemo />
        <p className="row"><StatusChip status="built" /> <Link href="/sound/">How sound routing works</Link></p>
      </section>

      <section className="band band--raised">
        <div className="wrap">
          <h2>Nothing acts on your device unseen</h2>
          <p className="lead">
            Each agent has its own hand, with its own colour and name. It asks before it touches a device, and one
            shortcut stops all of them.
          </p>
          <PauseDemo />
          <p className="row"><StatusChip status="built" /> <Link href="/agents/">How agents work</Link> <Link href="/docs/security/">What is protected, and what isn&apos;t</Link></p>
        </div>
      </section>

      <section className="wrap band">
        <h2>There&apos;s more in the box</h2>
        <p className="lead">All of this is built. Most of it still needs its test on real hardware.</p>
        <More />
      </section>

      <section className="wrap band band--tight">
        <h2>Lit means it works</h2>
        <p className="lead">Ghosthands is early. A light goes on here only after we saw the feature run on a real phone or an emulator.</p>
        <StatusBoard />
        <p className="actions"><Link className="btn" href="/status/">What each one means</Link><Link className="btn" href="/testers/">Become a tester</Link></p>
      </section>

      <section className="wrap band">
        <h2>How it compares</h2>
        <p className="lead">Next to scrcpy, Escrcpy, Vysor, Phone Link and others. Where they are better, it says so.</p>
        <CompareAll {...readComparison()} />
        <p><Link className="btn" href="/compare/">Compare one by one</Link></p>
      </section>

      <section className="wrap band">
        <h2>Questions</h2>
        <div className="faq">
          {faq.map((item) => (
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
