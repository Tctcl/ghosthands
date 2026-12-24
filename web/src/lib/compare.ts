import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Language } from './language';

export type Answer = 'Yes' | 'Partial' | 'Paid' | 'No';
export interface Comparison {
  tools: string[];
  rows: { feature: string; cells: { answer: Answer; detail: string }[] }[];
}

const answers: Record<Language, Record<string, Answer>> = {
  en: { Yes: 'Yes', Partial: 'Partial', Paid: 'Paid', No: 'No' },
  de: { Ja: 'Yes', Teilweise: 'Partial', Bezahlt: 'Paid', Nein: 'No' },
};
const head: Record<Language, string> = { en: '| Feature | Ghosthands |', de: '| Funktion | Ghosthands |' };

/** Reads the table in site/docs/compared-with-scrcpy.md, so the site and the docs can't disagree. Runs at build time. */
export function readComparison(language: Language = 'en'): Comparison {
  const text = readFileSync(path.join(process.cwd(), `content/${language}/compared-with-scrcpy.md`), 'utf8');
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.startsWith(head[language]));
  const split = (line: string) => line.split('|').slice(1, -1).map((cell) => cell.trim());
  const tools = split(lines[start] ?? '').slice(1);
  const rows: Comparison['rows'] = [];
  for (const line of lines.slice(start + 2)) {
    if (!line.startsWith('|')) break;
    const [feature = '', ...cells] = split(line);
    rows.push({
      feature,
      cells: cells.map((cell) => {
        const [, first = '', detail = ''] = cell.match(/^(\w+)\.\s*(.*)$/) ?? [];
        const answer = answers[language][first];
        if (!answer) throw new Error(`Comparison table: "${feature}" has a cell without Yes, Partial, Paid or No: ${cell}`);
        return { answer, detail: detail.replaceAll('`', '') };
      }),
    });
  }
  if (tools.length < 2 || rows.length === 0 || rows.some((row) => row.cells.length !== tools.length)) throw new Error('Comparison table not found or uneven');
  return { tools, rows };
}
