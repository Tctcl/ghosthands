/**
 * A small Markdown parser for agent answers. It covers what answers commonly use and stays linear on
 * long or hostile input. The result is plain data; the view builds React elements from it.
 */

export type MarkdownAlign = "left" | "center" | "right";

export type MarkdownInline =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "code"; readonly text: string }
  | { readonly type: "break" }
  | { readonly type: "strong"; readonly children: readonly MarkdownInline[] }
  | { readonly type: "em"; readonly children: readonly MarkdownInline[] }
  | { readonly type: "link"; readonly url: string; readonly children: readonly MarkdownInline[] };

export interface MarkdownListItem {
  readonly inlines: readonly MarkdownInline[];
  readonly lists: readonly MarkdownList[];
}

export interface MarkdownList {
  readonly type: "list";
  readonly ordered: boolean;
  readonly start: number;
  readonly items: readonly MarkdownListItem[];
}

export interface MarkdownTable {
  readonly type: "table";
  readonly align: readonly (MarkdownAlign | undefined)[];
  readonly header: readonly (readonly MarkdownInline[])[];
  readonly rows: readonly (readonly (readonly MarkdownInline[])[])[];
}

export type MarkdownBlock =
  | { readonly type: "paragraph"; readonly inlines: readonly MarkdownInline[] }
  | { readonly type: "heading"; readonly level: number; readonly inlines: readonly MarkdownInline[] }
  | { readonly type: "code"; readonly text: string }
  | MarkdownList
  | MarkdownTable;

const MAX_INLINE_DEPTH = 16;
const MAX_LIST_DEPTH = 16;
const MAX_URL_LENGTH = 2048;

const ESCAPABLE = new Set("\\`*_{}[]()#+-.!|~<>".split(""));

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9]/.test(ch);
}

/** Returns the trimmed address when it is an http or https URL, otherwise undefined. */
export function safeExternalUrl(raw: string): string | undefined {
  const url = raw.trim();
  if (url === "" || url.length > MAX_URL_LENGTH) return undefined;
  for (let i = 0; i < url.length; i++) {
    const code = url.charCodeAt(i);
    const ch = url[i];
    if (code <= 0x20 || code === 0x7f) return undefined;
    if (ch === "<" || ch === ">" || ch === '"' || ch === "'" || ch === "`") return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
  return url;
}

interface ParsedLink {
  readonly label: string;
  readonly url: string;
  readonly end: number;
}

interface MemoEntry {
  searched: boolean;
  index: number;
}

type InlineMemo = Map<string, MemoEntry>;

/** Finds the next such character while remembering earlier scans, so repeated openers stay linear. */
function nextChar(text: string, char: string, from: number, memo: InlineMemo): number {
  const entry = memo.get(char);
  if (entry !== undefined && entry.searched && (entry.index === -1 || entry.index >= from)) return entry.index;
  const found = text.indexOf(char, from);
  memo.set(char, { searched: true, index: found });
  return found;
}

function matchLink(text: string, start: number, memo: InlineMemo): ParsedLink | undefined {
  const close = nextChar(text, "]", start + 1, memo);
  if (close === -1 || close - start > MAX_URL_LENGTH) return undefined;
  const newline = nextChar(text, "\n", start + 1, memo);
  if (newline !== -1 && newline < close) return undefined;
  if (text[close] !== "]" || text[close + 1] !== "(") return undefined;
  let depth = 1;
  let i = close + 2;
  const limit = Math.min(text.length, close + 2 + MAX_URL_LENGTH);
  while (i < limit) {
    const ch = text[i];
    if (ch === "\n") return undefined;
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) {
        return {
          label: text.slice(start + 1, close),
          url: text.slice(close + 2, i).trim(),
          end: i + 1,
        };
      }
    }
    i++;
  }
  return undefined;
}

function matchBareUrl(text: string, start: number): { readonly url: string; readonly end: number } | undefined {
  let marker: string | undefined;
  if (text.slice(start, start + 8).toLowerCase().startsWith("https://")) marker = "https://";
  else if (text.slice(start, start + 7).toLowerCase().startsWith("http://")) marker = "http://";
  if (marker === undefined) return undefined;
  let end = start + marker.length;
  const limit = Math.min(text.length, start + MAX_URL_LENGTH);
  while (end < limit) {
    const ch = text[end];
    if (ch === undefined || ch === " " || ch === "\t" || ch === "\n" || ch === "<" || ch === ">" || ch === '"' || ch === "'") {
      break;
    }
    end++;
  }
  let raw = text.slice(start, end);
  while (raw.length > 0) {
    const last = raw[raw.length - 1];
    if (last !== undefined && ".,;:!?".includes(last)) {
      raw = raw.slice(0, -1);
      continue;
    }
    if (last === ")") {
      let opens = 0;
      let closes = 0;
      for (const ch of raw) {
        if (ch === "(") opens++;
        else if (ch === ")") closes++;
      }
      if (closes > opens) {
        raw = raw.slice(0, -1);
        continue;
      }
    }
    break;
  }
  if (raw.length <= marker.length) return undefined;
  return { url: raw, end: start + raw.length };
}

function findClosing(text: string, delimiter: string, from: number, underscore: boolean): number {
  let at = from;
  while (at < text.length) {
    const close = text.indexOf(delimiter, at);
    if (close === -1) return -1;
    if (underscore && isWordChar(text[close + delimiter.length])) {
      at = close + delimiter.length;
      continue;
    }
    return close;
  }
  return -1;
}

function findSingleDelimiter(text: string, char: string, from: number, underscore: boolean): number {
  let at = from;
  while (at < text.length) {
    const close = text.indexOf(char, at);
    if (close === -1) return -1;
    if (text[close - 1] === char || text[close + 1] === char) {
      at = close + 1;
      continue;
    }
    if (underscore && isWordChar(text[close + 1])) {
      at = close + 1;
      continue;
    }
    return close;
  }
  return -1;
}

function isUrlBoundary(ch: string | undefined): boolean {
  return ch === undefined || ch === " " || ch === "\t" || ch === "\n" || "([{<\"'".includes(ch);
}

function parseInline(text: string, depth = 0, inLink = false): MarkdownInline[] {
  if (text === "") return [];
  if (depth >= MAX_INLINE_DEPTH) return [{ type: "text", text }];
  const nodes: MarkdownInline[] = [];
  const memo: InlineMemo = new Map();
  // Once a closing mark is missing from here on, it is missing for every later opener too.
  const unclosed = new Set<string>();
  const closing = (mark: string, find: () => number): number => {
    if (unclosed.has(mark)) return -1;
    const at = find();
    if (at === -1) unclosed.add(mark);
    return at;
  };
  let plain = "";
  const flush = (): void => {
    if (plain !== "") {
      nodes.push({ type: "text", text: plain });
      plain = "";
    }
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === undefined) break;
    if (ch === "\n") {
      flush();
      nodes.push({ type: "break" });
      i++;
      continue;
    }
    if (ch === "\\") {
      const next = text[i + 1];
      if (next !== undefined && ESCAPABLE.has(next)) {
        plain += next;
        i += 2;
      } else {
        plain += ch;
        i++;
      }
      continue;
    }
    if (ch === "!" && text[i + 1] === "[") {
      const image = matchLink(text, i + 1, memo);
      if (image !== undefined) {
        plain += text.slice(i, image.end);
        i = image.end;
        continue;
      }
    }
    if (ch === "`") {
      let run = 1;
      while (text[i + run] === "`") run++;
      const fence = "`".repeat(run);
      const close = closing(fence, () => text.indexOf(fence, i + run));
      if (close !== -1) {
        flush();
        nodes.push({ type: "code", text: text.slice(i + run, close) });
        i = close + run;
      } else {
        plain += fence;
        i += run;
      }
      continue;
    }
    if (ch === "[") {
      const link = matchLink(text, i, memo);
      if (link !== undefined) {
        flush();
        const safe = safeExternalUrl(link.url);
        if (safe !== undefined) {
          const label = link.label === "" ? safe : link.label;
          nodes.push({ type: "link", url: safe, children: parseInline(label, depth + 1, true) });
        } else {
          plain += text.slice(i, link.end);
        }
        i = link.end;
        continue;
      }
      plain += ch;
      i++;
      continue;
    }
    if (ch === "<") {
      const close = nextChar(text, ">", i + 1, memo);
      if (close !== -1 && close - i <= MAX_URL_LENGTH) {
        const inner = text.slice(i + 1, close);
        const safe = safeExternalUrl(inner);
        if (safe !== undefined) {
          flush();
          nodes.push({
            type: "link",
            url: safe,
            children: [{ type: "text", text: inner }],
          });
          i = close + 1;
          continue;
        }
      }
      plain += ch;
      i++;
      continue;
    }
    if (ch === "*" || ch === "_") {
      let run = 1;
      while (text[i + run] === ch) run++;
      const inWord = ch === "_" && isWordChar(text[i - 1]);
      if (run >= 4) {
        plain += text.slice(i, i + run);
        i += run;
        continue;
      }
      if (run === 3) {
        const close = inWord ? -1 : closing(ch + ch + ch, () => findClosing(text, ch + ch + ch, i + 3, ch === "_"));
        if (close > i + 3) {
          flush();
          const inner = parseInline(text.slice(i + 3, close), depth + 1, inLink);
          nodes.push({ type: "strong", children: [{ type: "em", children: inner }] });
          i = close + 3;
          continue;
        }
        plain += ch + ch + ch;
        i += 3;
        continue;
      }
      if (run === 2) {
        const close = inWord ? -1 : closing(ch + ch, () => findClosing(text, ch + ch, i + 2, ch === "_"));
        if (close > i + 2) {
          flush();
          nodes.push({ type: "strong", children: parseInline(text.slice(i + 2, close), depth + 1, inLink) });
          i = close + 2;
          continue;
        }
        plain += ch + ch;
        i += 2;
        continue;
      }
      if (!inWord) {
        const close = closing(ch, () => findSingleDelimiter(text, ch, i + 1, ch === "_"));
        if (close > i + 1) {
          flush();
          nodes.push({ type: "em", children: parseInline(text.slice(i + 1, close), depth + 1, inLink) });
          i = close + 1;
          continue;
        }
      }
      plain += ch;
      i++;
      continue;
    }
    if ((ch === "h" || ch === "H") && !inLink && isUrlBoundary(text[i - 1])) {
      const bare = matchBareUrl(text, i);
      if (bare !== undefined) {
        const safe = safeExternalUrl(bare.url);
        if (safe !== undefined) {
          flush();
          nodes.push({ type: "link", url: safe, children: [{ type: "text", text: bare.url }] });
          i = bare.end;
          continue;
        }
      }
    }
    plain += ch;
    i++;
  }
  flush();
  return nodes;
}

function isBlank(line: string): boolean {
  return line.trim() === "";
}

function leadingIndent(line: string): number {
  let indent = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === " ") indent++;
    else if (ch === "\t") indent += 4;
    else break;
  }
  return indent;
}

interface Fence {
  readonly char: string;
  readonly length: number;
  readonly info: string;
}

function fenceStart(line: string): Fence | undefined {
  let p = 0;
  while (p < line.length && line[p] === " " && p < 3) p++;
  const char = line[p];
  if (char !== "`" && char !== "~") return undefined;
  let length = 0;
  while (line[p + length] === char) length++;
  if (length < 3) return undefined;
  const info = line.slice(p + length).trim();
  if (char === "`" && info.includes("`")) return undefined;
  return { char, length, info };
}

function isFenceClose(line: string, fence: Fence): boolean {
  let p = 0;
  while (p < line.length && line[p] === " " && p < 3) p++;
  let length = 0;
  while (line[p + length] === fence.char) length++;
  if (length < fence.length) return false;
  return line.slice(p + length).trim() === "";
}

function headingLine(line: string): { readonly level: number; readonly text: string } | undefined {
  let p = 0;
  while (p < line.length && line[p] === " " && p < 3) p++;
  let level = 0;
  while (line[p + level] === "#") level++;
  if (level < 1 || level > 6) return undefined;
  const after = line[p + level];
  if (after !== undefined && after !== " " && after !== "\t") return undefined;
  let content = line.slice(p + level).trim();
  let end = content.length;
  while (end > 0 && (content[end - 1] === " " || content[end - 1] === "\t")) end--;
  let hashes = end;
  while (hashes > 0 && content[hashes - 1] === "#") hashes--;
  if (hashes < end && (hashes === 0 || content[hashes - 1] === " " || content[hashes - 1] === "\t")) {
    content = content.slice(0, hashes).trimEnd();
  }
  return { level, text: content };
}

interface ListMarker {
  readonly indent: number;
  readonly ordered: boolean;
  readonly start: number;
  readonly content: string;
}

function matchListMarker(line: string): ListMarker | undefined {
  const indent = leadingIndent(line);
  let p = 0;
  while (p < line.length && (line[p] === " " || line[p] === "\t")) p++;
  const ch = line[p];
  if (ch === undefined) return undefined;
  if (ch === "-" || ch === "*" || ch === "+") {
    const after = line[p + 1];
    if (after !== undefined && after !== " " && after !== "\t") return undefined;
    return { indent, ordered: false, start: 1, content: line.slice(p + 1).trim() };
  }
  if (ch >= "0" && ch <= "9") {
    let digitsEnd = p;
    while (digitsEnd < line.length && line[digitsEnd] !== undefined && /[0-9]/.test(line[digitsEnd] ?? "")) digitsEnd++;
    if (digitsEnd - p > 9) return undefined;
    const separator = line[digitsEnd];
    if (separator !== "." && separator !== ")") return undefined;
    const after = line[digitsEnd + 1];
    if (after !== undefined && after !== " " && after !== "\t") return undefined;
    const start = Number.parseInt(line.slice(p, digitsEnd), 10);
    return {
      indent,
      ordered: true,
      start: Number.isFinite(start) ? start : 1,
      content: line.slice(digitsEnd + 1).trim(),
    };
  }
  return undefined;
}

function splitTableRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|")) row = row.slice(0, -1);
  const cells: string[] = [];
  let cell = "";
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (ch === "\\" && row[i + 1] === "|") {
      cell += "|";
      i++;
      continue;
    }
    if (ch === "|") {
      cells.push(cell.trim());
      cell = "";
      continue;
    }
    cell += ch ?? "";
  }
  cells.push(cell.trim());
  return cells;
}

function parseAlignCell(cell: string): { readonly ok: boolean; readonly align?: MarkdownAlign } {
  const value = cell.trim();
  if (value === "") return { ok: false };
  const left = value.startsWith(":");
  const right = value.endsWith(":");
  const inner = value.slice(left ? 1 : 0, right ? value.length - 1 : value.length);
  if (inner === "") return { ok: false };
  for (const ch of inner) if (ch !== "-") return { ok: false };
  if (left && right) return { ok: true, align: "center" };
  if (right) return { ok: true, align: "right" };
  if (left) return { ok: true, align: "left" };
  return { ok: true };
}

function parseTableDelimiter(line: string): readonly (MarkdownAlign | undefined)[] | undefined {
  if (!line.includes("|")) return undefined;
  const cells = splitTableRow(line);
  if (cells.length === 0) return undefined;
  const align: (MarkdownAlign | undefined)[] = [];
  for (const cell of cells) {
    const parsed = parseAlignCell(cell);
    if (!parsed.ok) return undefined;
    align.push(parsed.align);
  }
  return align;
}

function isTableStart(lines: readonly string[], at: number): boolean {
  const headerLine = lines[at];
  const delimiterLine = lines[at + 1];
  if (headerLine === undefined || delimiterLine === undefined) return false;
  if (!headerLine.includes("|") && !delimiterLine.includes("|")) return false;
  if (isBlank(headerLine) || isBlank(delimiterLine)) return false;
  const align = parseTableDelimiter(delimiterLine);
  if (align === undefined) return false;
  return splitTableRow(headerLine).length === align.length;
}

function parseTable(
  lines: readonly string[],
  start: number,
): { readonly block: MarkdownTable; readonly next: number } {
  const headerLine = lines[start] ?? "";
  const delimiterLine = lines[start + 1] ?? "";
  const align = parseTableDelimiter(delimiterLine) ?? [];
  const headerCells = splitTableRow(headerLine);
  const header = align.map((_item, index) => parseInline(headerCells[index] ?? ""));
  const rows: MarkdownInline[][][] = [];
  let i = start + 2;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (isBlank(line) || !line.includes("|")) break;
    if (fenceStart(line) !== undefined || headingLine(line) !== undefined) break;
    const cells = splitTableRow(line);
    if (cells.length === 0) break;
    const row: MarkdownInline[][] = [];
    for (let column = 0; column < align.length; column++) row.push(parseInline(cells[column] ?? ""));
    rows.push(row);
    i++;
  }
  return { block: { type: "table", align, header, rows }, next: i };
}

interface MutableListItem {
  readonly texts: string[];
  readonly lists: MarkdownList[];
}

function parseListAt(
  lines: readonly string[],
  start: number,
  baseIndent: number,
  depth: number,
): { readonly block: MarkdownList; readonly next: number } | undefined {
  const first = matchListMarker(lines[start] ?? "");
  if (first === undefined || first.indent !== baseIndent) return undefined;
  const ordered = first.ordered;
  const startNumber = ordered ? first.start : 1;
  const items: MutableListItem[] = [];
  let current: MutableListItem | undefined;
  let i = start;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (isBlank(line)) {
      let j = i + 1;
      while (j < lines.length && isBlank(lines[j] ?? "")) j++;
      const nextLine = lines[j];
      if (nextLine === undefined) {
        i = j;
        break;
      }
      const nextMarker = matchListMarker(nextLine);
      if (nextMarker !== undefined && nextMarker.indent >= baseIndent) {
        i = j;
        continue;
      }
      break;
    }
    const marker = matchListMarker(line);
    if (marker !== undefined) {
      if (marker.indent < baseIndent) break;
      if (marker.indent === baseIndent) {
        if (marker.ordered !== ordered) break;
        current = { texts: [marker.content], lists: [] };
        items.push(current);
        i++;
        continue;
      }
      if (current === undefined) break;
      if (depth >= MAX_LIST_DEPTH) {
        current.texts.push(line.trim());
        i++;
        continue;
      }
      const child = parseListAt(lines, i, marker.indent, depth + 1);
      if (child === undefined) {
        current.texts.push(line.trim());
        i++;
        continue;
      }
      current.lists.push(child.block);
      i = child.next;
      continue;
    }
    if (leadingIndent(line) <= baseIndent) {
      if (fenceStart(line) !== undefined || headingLine(line) !== undefined || isTableStart(lines, i)) break;
    }
    if (current === undefined) break;
    current.texts.push(line.trim());
    i++;
  }
  if (items.length === 0) return undefined;
  return {
    block: {
      type: "list",
      ordered,
      start: startNumber,
      items: items.map((item) => ({
        inlines: parseInline(item.texts.join("\n")),
        lists: item.lists,
      })),
    },
    next: i,
  };
}

function parseBlocks(lines: readonly string[]): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (isBlank(line)) {
      i++;
      continue;
    }
    const fence = fenceStart(line);
    if (fence !== undefined) {
      const codeLines: string[] = [];
      let j = i + 1;
      while (j < lines.length) {
        const next = lines[j] ?? "";
        if (isFenceClose(next, fence)) {
          j++;
          break;
        }
        codeLines.push(next);
        j++;
      }
      blocks.push({ type: "code", text: codeLines.join("\n") });
      i = j;
      continue;
    }
    const heading = headingLine(line);
    if (heading !== undefined) {
      blocks.push({ type: "heading", level: heading.level, inlines: parseInline(heading.text) });
      i++;
      continue;
    }
    if (isTableStart(lines, i)) {
      const table = parseTable(lines, i);
      blocks.push(table.block);
      i = table.next;
      continue;
    }
    const marker = matchListMarker(line);
    if (marker !== undefined) {
      const list = parseListAt(lines, i, marker.indent, 0);
      if (list !== undefined) {
        blocks.push(list.block);
        i = list.next;
        continue;
      }
    }
    const paragraph: string[] = [line];
    i++;
    while (i < lines.length) {
      const next = lines[i] ?? "";
      if (isBlank(next)) break;
      if (fenceStart(next) !== undefined || headingLine(next) !== undefined) break;
      if (matchListMarker(next) !== undefined || isTableStart(lines, i)) break;
      paragraph.push(next);
      i++;
    }
    blocks.push({ type: "paragraph", inlines: parseInline(paragraph.join("\n")) });
  }
  return blocks;
}

/** Parses Markdown into blocks of inline nodes. Unfinished syntax stays as plain text. */
export function parseMarkdown(source: string): MarkdownBlock[] {
  const text = source.replace(/\r\n?/g, "\n");
  return parseBlocks(text.split("\n"));
}
