import Link from 'next/link';
import type { Status } from '@/data/features';
import { statusLabelIn, useCasesIn } from '@/data/local';
import { localPath, type Language } from '@/lib/language';
import { discordUrl, imprintUrl, repoUrl } from '@/lib/shared';
import { Hand } from './hand';

export function StatusChip({ status, language = 'en' }: { status: Status; language?: Language }) {
  return <span className="chip" data-status={status}>{statusLabelIn(language)[status]}</span>;
}

/** Holds the place of a real recording. Swap for a video or image once it exists; never for a mockup. */
export function Placeholder({ shot, ratio = 'wide', language = 'en' }: { shot: string; ratio?: 'wide' | 'tall' | 'square'; language?: Language }) {
  return (
    <figure className="placeholder" data-ratio={ratio}>
      <Hand size={40} color="var(--line)" />
      <figcaption>
        <span className="label">{language === 'de' ? 'Platzhalter: Aufnahme folgt' : 'Placeholder: recording to come'}</span>
        {shot}
      </figcaption>
    </figure>
  );
}

const footer = {
  en: {
    about: 'Free and open source under the MIT licence. Built on scrcpy\'s server by Genymobile and Romain Vimont (Apache-2.0).',
    jobs: 'What it does', project: 'Project', devices: 'Devices', status: 'Status', download: 'Download', testers: 'Become a tester', docs: 'Docs', compare: 'Compared with other tools',
    other: 'Diese Website auf Deutsch', elsewhere: 'Elsewhere', help: 'Help on Discord', kofi: 'Support on Ko-fi', privacy: 'Privacy', release: <>A <a href="https://tctcl.dev/">Tctcl Labs</a> release.</>,
  },
  de: {
    about: 'Kostenlos und Open Source unter der MIT-Lizenz. Nutzt den Server von scrcpy von Genymobile und Romain Vimont (Apache-2.0).',
    jobs: 'Was es kann', project: 'Projekt', devices: 'Geräte', status: 'Stand', download: 'Download', testers: 'Tester werden', docs: 'Doku', compare: 'Vergleich mit anderen Programmen',
    other: 'This website in English', elsewhere: 'Mehr', help: 'Hilfe auf Discord', kofi: 'Auf Ko-fi unterstützen', privacy: 'Datenschutz', release: <>Ein Projekt von <a href="https://tctcl.dev/">Tctcl Labs</a>.</>,
  },
};

export function Footer({ language = 'en' }: { language?: Language }) {
  const text = footer[language];
  const to = (path: string) => localPath(language, path);
  return (
    <footer className="foot">
      <div className="wrap foot__grid">
        <div>
          <p className="foot__brand"><Hand size={28} /> Ghosthands</p>
          <p className="fine">{text.about}</p>
          <p className="fine"><Link href={language === 'de' ? '/' : '/de/'} lang={language === 'de' ? 'en' : 'de'}>{text.other}</Link></p>
        </div>
        <nav aria-label={text.jobs}>
          <p className="label">{text.jobs}</p>
          {useCasesIn(language).map((item) => <Link key={item.slug} href={to(`/${item.slug}/`)}>{item.nav}</Link>)}
        </nav>
        <nav aria-label={text.project}>
          <p className="label">{text.project}</p>
          <Link href={to('/devices/')}>{text.devices}</Link>
          <Link href={to('/status/')}>{text.status}</Link>
          <Link href={to('/download/')}>{text.download}</Link>
          <Link href={to('/testers/')}>{text.testers}</Link>
          <Link href={to('/docs/')}>{text.docs}</Link>
          <Link href={to('/compare/')}>{text.compare}</Link>
        </nav>
        <nav aria-label={text.elsewhere}>
          <p className="label">{text.elsewhere}</p>
          <a href={discordUrl}>{text.help}</a>
          <a href={repoUrl}>GitHub</a>
          <a href="https://ko-fi.com/tctcl">{text.kofi}</a>
          <Link href={language === 'de' ? '/privacy/#deutsch' : '/privacy/'}>{text.privacy}</Link>
          <a href={imprintUrl}>Impressum</a>
        </nav>
      </div>
      <p className="wrap fine">© 2026 Luke Hohlin (<a href="https://tctcl.de/">tctcl</a>). {text.release}</p>
    </footer>
  );
}
