'use client';
import { useState } from 'react';
import type { Comparison } from '@/lib/compare';
import type { Language } from '@/lib/language';

const texts = {
  en: { pick: 'Compare Ghosthands with', feature: 'Feature', all: 'All tools at a glance', answers: { Yes: 'Yes', Partial: 'Partial', Paid: 'Paid', No: 'No' } },
  de: { pick: 'Ghosthands vergleichen mit', feature: 'Funktion', all: 'Alle Programme auf einen Blick', answers: { Yes: 'Ja', Partial: 'Teilweise', Paid: 'Bezahlt', No: 'Nein' } },
};

/** Ghosthands next to one other tool, with the reason for every answer. */
export function CompareOne({ tools, rows, language = 'en' }: Comparison & { language?: Language }) {
  const text = texts[language];
  const [other, setOther] = useState(1);
  return (
    <div className="versus">
      <div className="versus__pick" role="group" aria-label={text.pick}>
        {tools.slice(1).map((tool, index) => (
          <button type="button" key={tool} aria-pressed={other === index + 1} onClick={() => setOther(index + 1)}>{tool}</button>
        ))}
      </div>
      <table className="versus__table">
        <thead><tr><th scope="col">{text.feature}</th><th scope="col">Ghosthands</th><th scope="col">{tools[other]}</th></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.feature}>
              <th scope="row">{row.feature}</th>
              {[0, other].map((column) => {
                const cell = row.cells[column];
                return <td key={column} data-tool={tools[column]}><span className="answer" data-answer={cell?.answer}>{cell && text.answers[cell.answer]}</span> {cell?.detail}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Every tool at once, answers only. */
export function CompareAll({ tools, rows, language = 'en' }: Comparison & { language?: Language }) {
  const text = texts[language];
  return (
    <div className="matrix" role="region" aria-label={text.all} tabIndex={0}>
      <table>
        <thead><tr><th scope="col">{text.feature}</th>{tools.map((tool) => <th scope="col" key={tool}>{tool}</th>)}</tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.feature}>
              <th scope="row">{row.feature}</th>
              {row.cells.map((cell, index) => <td key={tools[index]}><span className="answer" data-answer={cell.answer}>{text.answers[cell.answer]}</span></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
