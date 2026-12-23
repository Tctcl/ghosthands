'use client';
import { useState } from 'react';

// Same rules as the app: a microphone goes to a virtual mic, a speaker takes sound from a PC output,
// and one of each runs at a time.
const ports = [
  { name: 'Phone mic', on: 'Phone', kind: 'mic' },
  { name: 'Phone speaker', on: 'Phone', kind: 'speaker' },
  { name: 'Headset mic', on: 'Via phone', kind: 'mic' },
  { name: 'Headset sound', on: 'Via phone', kind: 'speaker' },
] as const;

const targets = [
  { name: 'Virtual mic', text: 'For calls', kind: 'mic' },
  { name: 'Virtual speaker', text: 'For one app', kind: 'speaker' },
  { name: 'PC speakers', text: 'Copy it all', kind: 'speaker' },
] as const;

const color = { mic: 'var(--agent-1)', speaker: 'var(--agent-4)' };
const middle = (row: number) => row * 84 + 36;

export function PatchDemo() {
  const [links, setLinks] = useState<Record<number, number>>({ 0: 0, 1: 2 });
  const [picked, setPicked] = useState(0);
  const port = ports[picked] ?? ports[0];

  const connect = (target: number) => {
    const next: Record<number, number> = {};
    for (const [from, to] of Object.entries(links)) {
      if (ports[Number(from)]?.kind !== port.kind) next[Number(from)] = to;
    }
    if (links[picked] !== target) next[picked] = target;
    setLinks(next);
  };

  return (
    <div className="patch">
      <div className="patch__board">
        <div className="patch__col" role="group" aria-label="Phone side">
          {ports.map((item, index) => (
            <button key={item.name} type="button" aria-pressed={picked === index} data-live={index in links} style={{ '--c': color[item.kind] } as React.CSSProperties} onClick={() => setPicked(index)}>
              <strong>{item.name}</strong>
              <small>{item.on}</small>
            </button>
          ))}
        </div>
        <svg viewBox="0 0 100 324" preserveAspectRatio="none" aria-hidden="true">
          {Object.entries(links).map(([from, to]) => {
            const kind = ports[Number(from)]?.kind ?? 'mic';
            const a = middle(Number(from));
            const b = middle(to);
            return <path key={from} d={`M0 ${a}C55 ${a} 45 ${b} 100 ${b}`} stroke={color[kind]} data-kind={kind} />;
          })}
        </svg>
        <div className="patch__col" role="group" aria-label="PC side">
          {targets.map((item, index) => {
            const live = Object.values(links).includes(index);
            return (
              <button key={item.name} type="button" disabled={item.kind !== port.kind} aria-pressed={links[picked] === index} data-live={live} style={{ '--c': color[item.kind] } as React.CSSProperties} onClick={() => connect(index)}>
                <strong>{item.name}</strong>
                <small>{item.text}</small>
                <span className="meter" aria-hidden="true"><i /><i /><i /><i /></span>
              </button>
            );
          })}
        </div>
      </div>
      <p className="patch__say" aria-live="polite">
        {picked in links
          ? port.kind === 'mic'
            ? `Apps on your PC hear the ${port.name.toLowerCase()}.`
            : `Sound from your PC plays on the ${port.on === 'Phone' ? 'phone' : 'headset'}.`
          : `${port.name} picked. Now choose where it goes on the PC.`}
        <span className="fine">Drawing, not the app. Pick a port, then plug it in.</span>
      </p>
    </div>
  );
}
