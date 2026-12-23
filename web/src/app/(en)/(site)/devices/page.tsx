import type { Metadata } from 'next';
import { Shelf } from '@/components/shelf';
import { devices, phones } from '@/data/features';
import { repoUrl } from '@/lib/shared';

export const metadata: Metadata = {
  title: 'Supported phones and devices',
  description: 'Which devices Ghosthands works with today, which phones were tested, and what comes later.',
  alternates: { canonical: '/devices/' },
};

export default function DevicesPage() {
  return (
    <div>
      <header className="wrap page page__head">
        <h1>What&apos;s on the shelf</h1>
        <p className="lead">A device lights up when Ghosthands has been tested with a real one. Today that is Android phones.</p>
      </header>
      <Shelf />
      <div className="wrap page">
        <section>
          <h2>Tested phones</h2>
          <ul className="phones">
            {phones.map((phone) => (
              <li key={phone.name}>
                <h3>{phone.name}</h3>
                <p>Android {phone.android}, over {phone.connection}</p>
                <ul>{phone.worked.map((item) => <li key={item}>{item}</li>)}</ul>
              </li>
            ))}
            <li className="phones__yours">
              <h3>Yours?</h3>
              <p>Try it and tell us what worked and what broke.</p>
              <a className="btn btn--primary" href={`${repoUrl}/issues/new?template=device_report.yml`}>Report your phone</a>
            </li>
          </ul>
          <p>Most modern Android phones should work, but only these two were checked. A phone that fails is as useful to know about as one that works.</p>
        </section>
        <section className="points">
          {devices.map((device) => (
            <div key={device.kind}>
              <h2>{device.name}</h2>
              <p><span className="chip" data-status={device.works ? 'tested' : 'planned'}>{device.state}</span></p>
              <p>{device.text}</p>
            </div>
          ))}
        </section>
        <p className="fine">iPhones are not supported. Ghosthands has no tools for pirated games, and won&apos;t get any.</p>
      </div>
    </div>
  );
}
