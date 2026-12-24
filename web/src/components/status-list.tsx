'use client';
import { useState } from 'react';
import type { Status } from '@/data/features';
import { areasIn, featuresIn } from '@/data/local';
import type { Language } from '@/lib/language';

const filters: (Status | 'all')[] = ['all', 'tested', 'built', 'planned'];
const texts = {
  en: {
    show: 'Show',
    filter: { all: 'Everything', tested: 'Works', built: 'Needs testing', planned: 'Planned' },
    note: { tested: 'Tested on', built: 'Built, not yet tested on hardware', planned: 'Planned, not built' },
  },
  de: {
    show: 'Anzeigen',
    filter: { all: 'Alles', tested: 'Läuft', built: 'Muss getestet werden', planned: 'Geplant' },
    note: { tested: 'Getestet mit', built: 'Gebaut, noch nicht auf echten Geräten getestet', planned: 'Geplant, noch nicht gebaut' },
  },
};

export function StatusList({ language = 'en' }: { language?: Language }) {
  const text = texts[language];
  const features = featuresIn(language);
  const [filter, setFilter] = useState<Status | 'all'>('all');
  const shown = features.filter((feature) => filter === 'all' || feature.status === filter);

  return (
    <div>
      <div className="filters" role="group" aria-label={text.show}>
        {filters.map((item) => (
          <button key={item} type="button" data-status={item} aria-pressed={filter === item} onClick={() => setFilter(item)}>
            {text.filter[item]} <b>{features.filter((feature) => item === 'all' || feature.status === item).length}</b>
          </button>
        ))}
      </div>
      <div className="areas">
        {areasIn(language).map(({ area, label }) => {
          const items = shown.filter((feature) => feature.area === area);
          if (items.length === 0) return null;
          return (
            <section key={area}>
              <h2>{label}</h2>
              <ul>
                {items.map((feature) => (
                  <li key={feature.name} data-status={feature.status}>
                    <strong>{feature.name}</strong>
                    <span>{text.note[feature.status]}{feature.on && ` ${feature.on}`}</span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
