import { Shelf } from '@/components/shelf';
import { devicesIn, phonesIn } from '@/data/local';
import type { Language } from '@/lib/language';
import { repoUrl } from '@/lib/shared';

const texts = {
  en: {
    title: 'What\'s on the shelf', lead: 'A device lights up when Ghosthands has been tested with a real one. Today that is Android phones.',
    tested: 'Tested phones', over: (version: string, connection: string) => `Android ${version}, over ${connection}`,
    yours: 'Yours?', ask: 'Try it and tell us what worked and what broke.', report: 'Report your phone', form: 'device_report.yml',
    note: 'Most modern Android phones should work, but only these two were checked. A phone that fails is as useful to know about as one that works.',
    end: 'iPhones are not supported. Ghosthands has no tools for pirated games, and won\'t get any.',
  },
  de: {
    title: 'Was im Regal steht', lead: 'Ein Gerät leuchtet, sobald Ghosthands mit einem echten getestet wurde. Heute sind das Android-Handys.',
    tested: 'Getestete Handys', over: (version: string, connection: string) => `Android ${version}, per ${connection}`,
    yours: 'Und deins?', ask: 'Probier es aus und sag uns, was klappt und was nicht.', report: 'Handy-Bericht ausfüllen', form: 'device_report_de.yml',
    note: 'Die meisten neueren Android-Handys sollten funktionieren, geprüft sind aber nur diese beiden. Ein Handy, auf dem es nicht klappt, hilft uns genauso weiter.',
    end: 'iPhones werden nicht unterstützt. Ghosthands hat keine Werkzeuge für raubkopierte Spiele und bekommt auch keine.',
  },
};

export function DevicesContent({ language }: { language: Language }) {
  const text = texts[language];
  return (
    <div>
      <header className="wrap page page__head">
        <h1>{text.title}</h1>
        <p className="lead">{text.lead}</p>
      </header>
      <Shelf language={language} />
      <div className="wrap page">
        <section>
          <h2>{text.tested}</h2>
          <ul className="phones">
            {phonesIn(language).map((phone) => (
              <li key={phone.name}>
                <h3>{phone.name}</h3>
                <p>{text.over(phone.android, phone.connection)}</p>
                <ul>{phone.worked.map((item) => <li key={item}>{item}</li>)}</ul>
              </li>
            ))}
            <li className="phones__yours">
              <h3>{text.yours}</h3>
              <p>{text.ask}</p>
              <a className="btn btn--primary" href={`${repoUrl}/issues/new?template=${text.form}`}>{text.report}</a>
            </li>
          </ul>
          <p>{text.note}</p>
        </section>
        <section className="points">
          {devicesIn(language).map((device) => (
            <div key={device.kind}>
              <h2>{device.name}</h2>
              <p><span className="chip" data-status={device.works ? 'tested' : 'planned'}>{device.state}</span></p>
              <p>{device.text}</p>
            </div>
          ))}
        </section>
        <p className="fine">{text.end}</p>
      </div>
    </div>
  );
}
