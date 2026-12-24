import type { Status } from '@/data/features';
import { featuresIn } from '@/data/local';
import type { Language } from '@/lib/language';

const order: Status[] = ['tested', 'built', 'planned'];
const legends: Record<Language, Record<Status, string>> = {
  en: { tested: 'Works, seen running', built: 'Built, not yet tested on hardware', planned: 'Planned' },
  de: { tested: 'Läuft, wir haben es gesehen', built: 'Gebaut, noch nicht auf echten Geräten getestet', planned: 'Geplant' },
};

/** Every feature as a light: on, waiting for its test, or not built. */
export function StatusBoard({ language = 'en' }: { language?: Language }) {
  const legend = legends[language];
  return (
    <div className="board">
      <ul className="board__lights">
        {order.flatMap((status) => featuresIn(language).filter((feature) => feature.status === status)).map((feature) => (
          <li key={feature.name} data-status={feature.status}>
            {feature.short}
            <span className="sr-only">: {legend[feature.status]}</span>
          </li>
        ))}
      </ul>
      <p className="board__legend" aria-hidden="true">
        {order.map((status) => <span className="chip" key={status} data-status={status}>{legend[status]}</span>)}
      </p>
    </div>
  );
}
