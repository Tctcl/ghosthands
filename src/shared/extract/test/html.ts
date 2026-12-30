import type { DocElementLike, DocLike, DocNodeLike } from "../types.js";

/** A tiny HTML parser for the extraction tests. It builds the small DOM surface the extractor reads. */

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const RAW = new Set(["script", "style", "textarea", "title", "xmp"]);
const NAMED: Readonly<Record<string, string>> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", copy: "\u00a9", reg: "\u00ae", mdash: "\u2014", ndash: "\u2013", hellip: "\u2026",
};

function decodeEntities(value: string): string {
  return value.replace(/&(?:#x([0-9a-f]+)|#([0-9]+)|([a-z]+));?/giu, (whole, hex: string | undefined, dec: string | undefined, named: string | undefined) => {
    if (hex !== undefined) {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    if (dec !== undefined) {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    if (named !== undefined) return NAMED[named.toLowerCase()] ?? whole;
    return whole;
  });
}

class MiniText implements DocNodeLike {
  readonly nodeType = 3;
  parentElement: DocElementLike | null = null;
  constructor(private readonly value: string) {}
  get textContent(): string {
    return this.value;
  }
}

class MiniElement implements DocElementLike {
  readonly nodeType = 1;
  readonly tagName: string;
  readonly attributes = new Map<string, string>();
  readonly childNodes: (MiniElement | MiniText)[] = [];
  parentElement: MiniElement | null = null;

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name.toLowerCase()) ?? null;
  }

  get textContent(): string {
    let out = "";
    for (const child of this.childNodes) out += child.textContent;
    return out;
  }
}

export class MiniDocument implements DocLike {
  readonly title: string;
  readonly documentElement: DocElementLike;
  readonly body: DocElementLike;

  constructor(title: string, documentElement: DocElementLike, body: DocElementLike) {
    this.title = title;
    this.documentElement = documentElement;
    this.body = body;
  }
}

function findFirst(root: MiniElement, tag: string): MiniElement | undefined {
  const wanted = tag.toLowerCase();
  const stack: MiniElement[] = [root];
  while (stack.length > 0) {
    const el = stack.pop();
    if (el === undefined) break;
    if (el.tagName.toLowerCase() === wanted) return el;
    for (let index = el.childNodes.length - 1; index >= 0; index -= 1) {
      const child = el.childNodes[index];
      if (child instanceof MiniElement) stack.push(child);
    }
  }
  return undefined;
}

function findDirect(root: MiniElement, tag: string): MiniElement | undefined {
  const wanted = tag.toLowerCase();
  return root.childNodes.find((child): child is MiniElement => child instanceof MiniElement && child.tagName.toLowerCase() === wanted);
}

export function parseHtml(html: string, titleOverride?: string): MiniDocument {
  const root = new MiniElement("#document");
  const stack: MiniElement[] = [root];
  const append = (child: MiniElement | MiniText): void => {
    const parent = stack.at(-1) ?? root;
    parent.childNodes.push(child);
    child.parentElement = parent;
  };
  const appendText = (raw: string, decode: boolean): void => {
    if (raw === "") return;
    append(new MiniText(decode ? decodeEntities(raw) : raw));
  };
  const parseAttributes = (start: number): { readonly attrs: Readonly<Record<string, string>>; readonly selfClosing: boolean; readonly end: number } => {
    const attrs: Record<string, string> = {};
    let at = start;
    while (at < html.length) {
      while (at < html.length && /\s/u.test(html[at] ?? "")) at += 1;
      if (at >= html.length) break;
      const char = html[at] ?? "";
      if (char === ">") return { attrs, selfClosing: false, end: at + 1 };
      if (char === "/" && html[at + 1] === ">") return { attrs, selfClosing: true, end: at + 2 };
      let name = "";
      while (at < html.length && !/[\s=/>]/u.test(html[at] ?? "")) {
        name += html[at] ?? "";
        at += 1;
      }
      if (name === "") {
        at += 1;
        continue;
      }
      while (at < html.length && /\s/u.test(html[at] ?? "")) at += 1;
      let value = "";
      if (html[at] === "=") {
        at += 1;
        while (at < html.length && /\s/u.test(html[at] ?? "")) at += 1;
        const quote = html[at];
        if (quote === '"' || quote === "'") {
          at += 1;
          const close = html.indexOf(quote, at);
          const end = close < 0 ? html.length : close;
          value = html.slice(at, end);
          at = close < 0 ? html.length : close + 1;
        } else {
          const begin = at;
          while (at < html.length && !/[\s>]/u.test(html[at] ?? "")) at += 1;
          value = html.slice(begin, at);
        }
      }
      const key = name.toLowerCase();
      if (!(key in attrs)) attrs[key] = decodeEntities(value);
    }
    return { attrs, selfClosing: false, end: html.length };
  };

  let pos = 0;
  while (pos < html.length) {
    const lt = html.indexOf("<", pos);
    if (lt < 0) {
      appendText(html.slice(pos), true);
      break;
    }
    if (lt > pos) appendText(html.slice(pos, lt), true);
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      pos = end < 0 ? html.length : end + 3;
      continue;
    }
    if (html.startsWith("<!", lt) || html.startsWith("<?", lt)) {
      const end = html.indexOf(">", lt + 2);
      pos = end < 0 ? html.length : end + 1;
      continue;
    }
    if (html.startsWith("</", lt)) {
      const match = /^<\/\s*([a-z0-9:_-]+)/iu.exec(html.slice(lt));
      if (match?.[1] === undefined) {
        pos = lt + 2;
        continue;
      }
      const closing = match[1].toLowerCase();
      const end = html.indexOf(">", lt + match[0].length);
      pos = end < 0 ? html.length : end + 1;
      for (let index = stack.length - 1; index >= 1; index -= 1) {
        const open = stack[index];
        if (open?.tagName.toLowerCase() === closing) {
          stack.length = index;
          break;
        }
      }
      continue;
    }
    const open = /^<([a-z][a-z0-9:_-]*)/iu.exec(html.slice(lt));
    if (open?.[1] === undefined) {
      appendText("<", true);
      pos = lt + 1;
      continue;
    }
    const tag = open[1].toLowerCase();
    const { attrs, selfClosing, end } = parseAttributes(lt + open[0].length);
    const element = new MiniElement(tag);
    for (const [name, value] of Object.entries(attrs)) element.attributes.set(name, value);
    append(element);
    pos = end;
    if (selfClosing || VOID.has(tag)) continue;
    if (RAW.has(tag)) {
      const closePattern = new RegExp(`</\\s*${tag}\\s*>`, "iu");
      const rest = html.slice(pos);
      const found = closePattern.exec(rest);
      const rawContent = found === null ? rest : rest.slice(0, found.index);
      if (rawContent !== "") append(new MiniText(tag === "script" || tag === "style" ? rawContent : decodeEntities(rawContent)));
      // The text belongs to this raw element, not to its parent.
      const last = stack.at(-1)?.childNodes.at(-1);
      if (last instanceof MiniText && element.parentElement !== null) {
        const parentChildren = element.parentElement.childNodes;
        const at = parentChildren.indexOf(last);
        if (at >= 0) parentChildren.splice(at, 1);
        element.childNodes.push(last);
        last.parentElement = element;
      }
      pos = found === null ? html.length : pos + found.index + found[0].length;
      continue;
    }
    stack.push(element);
  }

  let htmlEl = findDirect(root, "html") ?? findFirst(root, "html");
  if (htmlEl === undefined || htmlEl.parentElement?.tagName !== "#DOCUMENT") {
    const wrapped = new MiniElement("html");
    const topChildren = [...root.childNodes];
    root.childNodes.length = 0;
    wrapped.childNodes.push(...topChildren);
    for (const child of wrapped.childNodes) child.parentElement = wrapped;
    root.childNodes.push(wrapped);
    wrapped.parentElement = root;
    htmlEl = wrapped;
  }
  let body = findFirst(htmlEl, "body");
  const head = findDirect(htmlEl, "head") ?? findFirst(htmlEl, "head");
  if (body === undefined) {
    body = new MiniElement("body");
    const keep: (MiniElement | MiniText)[] = [];
    for (const child of htmlEl.childNodes) {
      if (child === head) keep.push(child);
      else {
        body.childNodes.push(child);
        child.parentElement = body;
      }
    }
    body.parentElement = htmlEl;
    htmlEl.childNodes.length = 0;
    htmlEl.childNodes.push(...keep, body);
  }
  const titleEl = findFirst(htmlEl, "title");
  const title = titleOverride ?? (titleEl?.textContent ?? "").replace(/\s+/gu, " ").trim();
  return new MiniDocument(title, htmlEl, body);
}
