'use client';
import { useEffect, useState } from 'react';
import type { Language } from '@/lib/language';
import { Hand } from './hand';

const agents = [
  { name: 'claude-code', color: 'var(--agent-1)' },
  { name: 'codex', color: 'var(--agent-2)' },
  { name: 'opencode', color: 'var(--agent-4)' },
];

const texts = {
  en: { resume: 'Resume agents', pause: 'Pause all agents', ctrl: 'Ctrl', paused: 'Paused. Nothing moves.', working: 'Three agents working', note: 'Drawing, not the app. The shortcut works here too.' },
  de: { resume: 'Agenten weitermachen lassen', pause: 'Alle Agenten pausieren', ctrl: 'Strg', paused: 'Pausiert. Nichts bewegt sich.', working: 'Drei Agenten arbeiten', note: 'Zeichnung, nicht die App. Das Tastenkürzel klappt auch hier.' },
};

export function PauseDemo({ language = 'en' }: { language?: Language }) {
  const text = texts[language];
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.altKey && event.code === 'KeyP') {
        event.preventDefault();
        setPaused((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="pause" data-paused={paused}>
      <div className="pause__stage" aria-hidden="true">
        {agents.map((agent, index) => (
          <div className="pause__phone" key={agent.name}>
            <i /><i /><i /><i />
            <span className={`pause__cursor pause__cursor--${index + 1}`}>
              <Hand size={44} color={agent.color} />
              <b style={{ background: agent.color }}>{agent.name}</b>
            </span>
          </div>
        ))}
      </div>
      <div className="pause__bar">
        <button type="button" className="btn btn--primary" aria-pressed={paused} onClick={() => setPaused(!paused)}>
          {paused ? text.resume : text.pause}
        </button>
        <span><kbd>{text.ctrl}</kbd> <kbd>Alt</kbd> <kbd>P</kbd></span>
        <span className="pause__state" aria-live="polite">{paused ? text.paused : text.working}</span>
        <span className="fine">{text.note}</span>
      </div>
    </div>
  );
}
