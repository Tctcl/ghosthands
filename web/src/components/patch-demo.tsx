'use client';
import { useState } from 'react';
import type { Language } from '@/lib/language';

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

const texts = {
  en: {
    ports: ports.map(({ name, on }) => ({ name, on })) as { name: string; on: string }[],
    targets: targets.map(({ name, text }) => ({ name, text })) as { name: string; text: string }[],
    phoneSide: 'Phone side', pcSide: 'PC side',
    say: ['Apps on your PC hear the phone mic.', 'Sound from your PC plays on the phone.', 'Apps on your PC hear the headset mic.', 'Sound from your PC plays on the headset.'],
    picked: (name: string) => `${name} picked. Now choose where it goes on the PC.`,
    note: 'Drawing, not the app. Pick a port, then plug it in.',
  },
  de: {
    ports: [{ name: 'Handy-Mikrofon', on: 'Handy' }, { name: 'Handy-Lautsprecher', on: 'Handy' }, { name: 'Headset-Mikrofon', on: 'Über das Handy' }, { name: 'Headset-Ton', on: 'Über das Handy' }],
    targets: [{ name: 'Virtuelles Mikrofon', text: 'Für Anrufe' }, { name: 'Virtueller Lautsprecher', text: 'Für ein Programm' }, { name: 'PC-Lautsprecher', text: 'Kompletter Ton' }],
    phoneSide: 'Handy-Seite', pcSide: 'PC-Seite',
    say: ['Programme am PC hören das Handy-Mikrofon.', 'Der Ton vom PC läuft auf dem Handy.', 'Programme am PC hören das Headset-Mikrofon.', 'Der Ton vom PC läuft auf dem Headset.'],
    picked: (name: string) => `${name} gewählt. Wähle jetzt, wohin es am PC geht.`,
    note: 'Zeichnung, nicht die App. Wähle einen Anschluss und verbinde ihn.',
  },
};

const color = { mic: 'var(--agent-1)', speaker: 'var(--agent-4)' };
const middle = (row: number) => row * 84 + 36;

export function PatchDemo({ language = 'en' }: { language?: Language }) {
  const text = texts[language];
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
        <div className="patch__col" role="group" aria-label={text.phoneSide}>
          {ports.map((item, index) => (
            <button key={item.name} type="button" aria-pressed={picked === index} data-live={index in links} style={{ '--c': color[item.kind] } as React.CSSProperties} onClick={() => setPicked(index)}>
              <strong>{text.ports[index]?.name}</strong>
              <small>{text.ports[index]?.on}</small>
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
        <div className="patch__col" role="group" aria-label={text.pcSide}>
          {targets.map((item, index) => {
            const live = Object.values(links).includes(index);
            return (
              <button key={item.name} type="button" disabled={item.kind !== port.kind} aria-pressed={links[picked] === index} data-live={live} style={{ '--c': color[item.kind] } as React.CSSProperties} onClick={() => connect(index)}>
                <strong>{text.targets[index]?.name}</strong>
                <small>{text.targets[index]?.text}</small>
                <span className="meter" aria-hidden="true"><i /><i /><i /><i /></span>
              </button>
            );
          })}
        </div>
      </div>
      <p className="patch__say" aria-live="polite">
        {picked in links ? text.say[picked] : text.picked(text.ports[picked]?.name ?? '')}
        <span className="fine">{text.note}</span>
      </p>
    </div>
  );
}
