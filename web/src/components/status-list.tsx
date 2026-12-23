'use client';
import { useState } from 'react';
import { areas, features, type Status } from '@/data/features';

const filters: { value: Status | 'all'; label: string }[] = [
  { value: 'all', label: 'Everything' },
  { value: 'tested', label: 'Works' },
  { value: 'built', label: 'Needs testing' },
  { value: 'planned', label: 'Planned' },
];

const note: Record<Status, string> = {
  tested: 'Tested on',
  built: 'Built, not yet tested on hardware',
  planned: 'Planned, not built',
};

export function StatusList() {
  const [filter, setFilter] = useState<Status | 'all'>('all');
  const shown = features.filter((feature) => filter === 'all' || feature.status === filter);

  return (
    <div>
      <div className="filters" role="group" aria-label="Show">
        {filters.map((item) => (
          <button key={item.value} type="button" data-status={item.value} aria-pressed={filter === item.value} onClick={() => setFilter(item.value)}>
            {item.label} <b>{features.filter((feature) => item.value === 'all' || feature.status === item.value).length}</b>
          </button>
        ))}
      </div>
      <div className="areas">
        {areas.map((area) => {
          const items = shown.filter((feature) => feature.area === area);
          if (items.length === 0) return null;
          return (
            <section key={area}>
              <h2>{area}</h2>
              <ul>
                {items.map((feature) => (
                  <li key={feature.name} data-status={feature.status}>
                    <strong>{feature.name}</strong>
                    <span>{note[feature.status]}{feature.on && ` ${feature.on}`}</span>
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
