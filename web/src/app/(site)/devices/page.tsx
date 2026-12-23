import type { Metadata } from 'next';
import { Shelf } from '@/components/shelf';
import { devices, phones } from '@/data/features';
import { repoUrl } from '@/lib/shared';

export const metadata: Metadata = {
  title: 'Devices',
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
          <div className="table">
            <table>
              <thead><tr><th>Phone</th><th>Android</th><th>Connection</th><th>What worked</th></tr></thead>
              <tbody>
                {phones.map((phone) => (
                  <tr key={phone.name}><td>{phone.name}</td><td>{phone.android}</td><td>{phone.connection}</td><td>{phone.worked}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>Most modern Android phones should work, but only these two were checked. A phone that fails is as useful to know about as one that works.</p>
          <p><a className="btn btn--primary" href={`${repoUrl}/issues/new?template=device_report.yml`}>Report your phone</a></p>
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
