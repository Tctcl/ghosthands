/** Line diff for config previews, shared by main and the window. */

export type DiffKind = "context" | "added" | "removed" | "gap";

export interface DiffRow {
  readonly kind: DiffKind;
  readonly text: string;
  readonly oldLine?: number;
  readonly newLine?: number;
}

interface RawLine {
  readonly kind: "context" | "added" | "removed";
  readonly text: string;
}

function splitLines(text: string | undefined): string[] {
  if (text === undefined || text === "") return [];
  const normalized = text.replaceAll("\r\n", "\n").replace(/\r/g, "\n");
  const lines = normalized.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function lcsDiff(before: readonly string[], after: readonly string[]): RawLine[] {
  const rows = before.length;
  const cols = after.length;
  // Limit the table for very large files: fall back to whole-file replacement.
  if (rows > 600 || cols > 600 || rows * cols > 120_000) {
    return [
      ...before.map((text): RawLine => ({ kind: "removed", text })),
      ...after.map((text): RawLine => ({ kind: "added", text })),
    ];
  }
  const table: number[][] = Array.from({ length: rows + 1 }, () => Array.from({ length: cols + 1 }, () => 0));
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = cols - 1; j >= 0; j--) {
      const row = table[i];
      const below = table[i + 1];
      if (row === undefined || below === undefined) continue;
      if (before[i] === after[j]) row[j] = (below[j + 1] ?? 0) + 1;
      else row[j] = Math.max(below[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const result: RawLine[] = [];
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (before[i] === after[j]) {
      result.push({ kind: "context", text: before[i] ?? "" });
      i++;
      j++;
    } else if ((table[i + 1]?.[j] ?? 0) >= (table[i]?.[j + 1] ?? 0)) {
      result.push({ kind: "removed", text: before[i] ?? "" });
      i++;
    } else {
      result.push({ kind: "added", text: after[j] ?? "" });
      j++;
    }
  }
  while (i < rows) {
    result.push({ kind: "removed", text: before[i] ?? "" });
    i++;
  }
  while (j < cols) {
    result.push({ kind: "added", text: after[j] ?? "" });
    j++;
  }
  return result;
}

/**
 * Returns a compact diff: unchanged lines within `context` of a change, with a gap row
 * where unchanged lines were omitted. Added and removed lines always show.
 */
export function diffConfig(before: string | undefined, after: string | undefined, context = 3): DiffRow[] {
  const raw = lcsDiff(splitLines(before), splitLines(after));
  const changed = raw.map((line) => line.kind !== "context");
  const keep = Array.from({ length: raw.length }, () => false);
  for (let index = 0; index < raw.length; index++) {
    if (!changed[index]) continue;
    const start = Math.max(0, index - context);
    const end = Math.min(raw.length - 1, index + context);
    for (let cursor = start; cursor <= end; cursor++) keep[cursor] = true;
  }

  const rows: DiffRow[] = [];
  let oldLine = 1;
  let newLine = 1;
  let gap = false;
  for (let index = 0; index < raw.length; index++) {
    const line = raw[index];
    if (line === undefined) continue;
    if (keep[index] !== true) {
      if (line.kind === "context") {
        oldLine++;
        newLine++;
      }
      if (!gap && rows.length > 0) {
        rows.push({ kind: "gap", text: "" });
        gap = true;
      }
      continue;
    }
    gap = false;
    if (line.kind === "added") {
      rows.push({ kind: "added", text: line.text, newLine });
      newLine++;
    } else if (line.kind === "removed") {
      rows.push({ kind: "removed", text: line.text, oldLine });
      oldLine++;
    } else {
      rows.push({ kind: "context", text: line.text, oldLine, newLine });
      oldLine++;
      newLine++;
    }
  }
  return rows;
}

/** True when a diff has at least one added or removed line. */
export function diffHasChanges(rows: readonly DiffRow[]): boolean {
  return rows.some((row) => row.kind === "added" || row.kind === "removed");
}
