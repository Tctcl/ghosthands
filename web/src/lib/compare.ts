import { readFileSync } from 'node:fs';
import path from 'node:path';

export type Answer = 'Yes' | 'Partial' | 'Paid' | 'No';
export interface Comparison {
  tools: string[];
  rows: { feature: string; cells: { answer: Answer; detail: string }[] }[];
}

const answers: readonly string[] = ['Yes', 'Partial', 'Paid', 'No'];

/** Reads the table in site/docs/compared-with-scrcpy.md, so the site and the docs can't disagree. Runs at build time. */
export function readComparison(): Comparison {
  const text = readFileSync(path.join(process.cwd(), 'content/en/compared-with-scrcpy.md'), 'utf8');
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.startsWith('| Feature | Ghosthands |'));
  const split = (line: string) => line.split('|').slice(1, -1).map((cell) => cell.trim());
  const tools = split(lines[start] ?? '').slice(1);
  const rows: Comparison['rows'] = [];
  for (const line of lines.slice(start + 2)) {
    if (!line.startsWith('|')) break;
    const [feature = '', ...cells] = split(line);
    rows.push({
      feature,
      cells: cells.map((cell) => {
        const [, answer = '', detail = ''] = cell.match(/^(\w+)\.\s*(.*)$/) ?? [];
        if (!answers.includes(answer)) throw new Error(`Comparison table: "${feature}" has a cell without Yes, Partial, Paid or No: ${cell}`);
        return { answer: answer as Answer, detail: detail.replaceAll('`', '') };
      }),
    });
  }
  if (tools.length < 2 || rows.length === 0 || rows.some((row) => row.cells.length !== tools.length)) throw new Error('Comparison table not found or uneven');
  return { tools, rows };
}
