import Link from 'next/link';
import type { Language } from '@/lib/language';

// The address is private data and this repository is public. It is only given to the build, see ../../../README.md.
const { IMPRINT_STREET: street, IMPRINT_CITY: city, IMPRINT_EMAIL: email } = process.env;

const words = {
  en: {
    title: 'Imprint', lead: 'Who is behind ghosthands.top and how to reach us.',
    provider: 'Provider of the website ghosthands.top under § 5 of the German Digital Services Act (DDG):', country: 'Germany',
    contact: 'Contact', mail: 'Email', help: 'For help with the app, GitHub is faster. It is linked below.',
    responsible: 'Responsible for the content under § 18 (2) MStV',
    rights: 'Copyright', rightsText: 'Ghosthands is open source under the MIT licence. Its source code and the licences of the parts it uses are on GitHub.',
    links: 'Links', linksText: 'This website links to websites of other providers. They are responsible for their content. No legal violations were apparent when the links were set.',
    end: 'December 2026.', binding: 'The German version is binding.', missing: 'The address was not given to this build. It is on',
  },
  de: {
    title: 'Impressum', lead: 'Wer hinter ghosthands.top steht und wie du uns erreichst.',
    provider: 'Anbieter der Website ghosthands.top nach § 5 Digitale-Dienste-Gesetz (DDG):', country: 'Deutschland',
    contact: 'Kontakt', mail: 'E-Mail', help: 'Hilfe zur App bekommst du schneller auf GitHub, unten verlinkt.',
    responsible: 'Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV',
    rights: 'Urheberrecht', rightsText: 'Ghosthands ist Open Source unter der MIT-Lizenz. Der Quellcode und die Lizenzen der verwendeten Teile liegen auf GitHub.',
    links: 'Links', linksText: 'Diese Website verlinkt Websites anderer Anbieter. Für deren Inhalte sind diese Anbieter verantwortlich. Beim Verlinken waren keine Rechtsverstöße erkennbar.',
    end: 'Dezember 2026', binding: '', missing: 'Dieser Version der Website wurde keine Anschrift mitgegeben. Sie steht auf',
  },
};

export function ImprintPage({ language }: { language: Language }) {
  const t = words[language];
  return (
    <div className="wrap page prose-page">
      <header className="page__head">
        <h1>{t.title}</h1>
        <p className="lead">{t.lead}</p>
      </header>
      {street && city && email ? (
        <>
          <section>
            <p>{t.provider}</p>
            <p>Luke Hohlin<br />{street}<br />{city}<br />{t.country}</p>
          </section>
          <section>
            <h2>{t.contact}</h2>
            <p>{t.mail}: <a href={`mailto:${email}`}>{email}</a></p>
            <p>{t.help}</p>
          </section>
          <section>
            <h2>{t.responsible}</h2>
            <p>Luke Hohlin, {street}, {city}, {t.country}</p>
          </section>
        </>
      ) : <p>{t.missing} <a href="https://tctcl.dev/de/imprint">tctcl.dev</a>.</p>}
      <section>
        <h2>{t.rights}</h2>
        <p>{t.rightsText}</p>
      </section>
      <section>
        <h2>{t.links}</h2>
        <p>{t.linksText}</p>
      </section>
      <p className="fine">{t.end} {t.binding && <Link href="/de/imprint/">{t.binding}</Link>}</p>
    </div>
  );
}
