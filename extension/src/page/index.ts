import type { PageAsk, PageNode, PageView } from "../../../src/shared/extension-protocol.js";
import { extractPage } from "../../../src/shared/extract/extract.js";
import type { DocElementLike, DocLike, DocNodeLike, ReadWhat } from "../../../src/shared/extract/types.js";
import { FIELDS } from "../../../src/main/drivers/browser/snapshot.js";
import { clickElement, fillElement, locate, PageError, pressKeyText, scrollBy, selectOption } from "./actions.js";
import { KeyBook, readNode, scanPage } from "./look.js";

interface RuntimeLike {
  readonly onMessage?: {
    readonly addListener?: (
      listener: (message: unknown, sender: unknown, sendResponse: (answer: unknown) => void) => boolean | undefined,
    ) => void;
  };
}

interface BrowserLike {
  readonly runtime?: RuntimeLike;
}

interface Scope {
  readonly browser?: BrowserLike;
  readonly chrome?: BrowserLike;
  readonly ghosthandsPageInstalled?: boolean;
}

type Answer =
  | { readonly ok: true; readonly result: unknown }
  | { readonly ok: false; readonly stale?: true; readonly message: string };

declare const browser: BrowserLike | undefined;
declare const chrome: BrowserLike | undefined;

let installed = false;

/** How old a look may be whose words are used again for the check right after it. */
const RECENT_MS = 500;
/** How long a page may take to become interactive before the read goes on with what is there. */
const LOAD_MS = 10_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const parseAsk = (raw: unknown): PageAsk | undefined => {
  if (!isRecord(raw)) return undefined;
  const doName = raw["do"];
  if (typeof doName !== "string") return undefined;
  switch (doName) {
    case "look":
    case "state":
      return { do: doName };
    case "extract": {
      const what = raw["what"];
      const find = raw["find"];
      const quick = raw["quick"];
      if (what !== undefined && what !== "text" && what !== "product" && what !== "links" && what !== "list" && what !== "find") return undefined;
      if (find !== undefined && typeof find !== "string") return undefined;
      if (quick !== undefined && typeof quick !== "boolean") return undefined;
      return {
        do: "extract",
        ...(what === undefined ? {} : { what: what as ReadWhat }),
        ...(find === undefined ? {} : { find }),
        ...(quick === undefined ? {} : { quick }),
      };
    }
    case "check":
    case "click":
    case "fill":
    case "select": {
      const documentId = raw["document"];
      const key = raw["key"];
      const role = raw["role"];
      const name = raw["name"];
      if (typeof documentId !== "string" || typeof key !== "number" || !Number.isInteger(key)) return undefined;
      if (doName === "check") return { do: "check", document: documentId, key };
      if (typeof role !== "string" || typeof name !== "string") return undefined;
      if (doName === "click") return { do: "click", document: documentId, key, role, name };
      if (doName === "fill") {
        const text = raw["text"];
        if (typeof text !== "string") return undefined;
        return { do: "fill", document: documentId, key, role, name, text };
      }
      const option = raw["option"];
      if (typeof option !== "string") return undefined;
      return { do: "select", document: documentId, key, role, name, option };
    }
    case "press": {
      const documentId = raw["document"];
      const key = raw["key"];
      const shift = raw["shift"];
      if (typeof documentId !== "string" || typeof key !== "string" || typeof shift !== "boolean") return undefined;
      return { do: "press", document: documentId, key, shift };
    }
    case "scroll": {
      const documentId = raw["document"];
      const key = raw["key"];
      const x = raw["x"];
      const y = raw["y"];
      if (typeof documentId !== "string" || typeof x !== "number" || typeof y !== "number") return undefined;
      if (key !== undefined && (typeof key !== "number" || !Number.isInteger(key))) return undefined;
      return { do: "scroll", document: documentId, ...(key === undefined ? {} : { key }), x, y };
    }
    default:
      return undefined;
  }
};

const newDocumentId = (): string => {
  try {
    if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }
};

const elementOfNode = (node: Node): Element | undefined => {
  if (node.nodeType === 1) return node as Element;
  if (node.nodeType === 3) {
    const parent = (node as Text).parentElement;
    return parent ?? undefined;
  }
  return undefined;
};

const reachableFor = (key: number, element: Element): ReturnType<typeof locate> => {
  const placed = locate(element, true);
  if (placed === undefined) {
    throw new PageError(`Number ${key} is stale: it isn't visible. Look at the new state.`, true);
  }
  if (!placed.reachable) {
    throw new PageError(`Number ${key} is stale: something covers it. Look at the new state.`, true);
  }
  return placed;
};

interface PlainElement extends DocElementLike {
  readonly attributes: Map<string, string>;
  readonly childNodes: PlainNode[];
  readonly parentElement: PlainElement | null;
  readonly hiddenByStyle?: boolean;
}
interface PlainText extends DocNodeLike {
  readonly nodeType: 3;
  readonly textContent: string;
  readonly parentElement: PlainElement | null;
}
type PlainNode = PlainElement | PlainText;

const EMPTY_ATTRIBUTES = new Map<string, string>();

const plainElementProto = {
  getAttribute(this: PlainElement, name: string): string | null {
    const value = this.attributes.get(name.toLowerCase());
    return value === undefined ? null : value;
  },
};

/** A plain tree of the page, so the extractor reads each DOM property once instead of crossing Firefox's wrapper boundary many times. */
function snapshotDocument(): DocLike {
  let hasStyles = false;
  try {
    for (const el of document.querySelectorAll("style, link")) {
      const tag = el.tagName.toLowerCase();
      if (tag === "style" || (el.getAttribute("rel") ?? "").toLowerCase().includes("stylesheet")) {
        hasStyles = true;
        break;
      }
    }
  } catch {
    hasStyles = false;
  }
  const hiddenByStyle = (el: Element, attrs: Map<string, string>, checkGeometry: boolean): boolean => {
    const check = (el as unknown as { checkVisibility?: (options?: Record<string, boolean>) => boolean }).checkVisibility;
    if (typeof check === "function") {
      try {
        if (check.call(el, { checkOpacity: true, checkVisibilityCSS: true }) === false) return true;
      } catch {
        // Fall through to geometry.
      }
    } else if (hasStyles) {
      let style: CSSStyleDeclaration | undefined;
      try {
        style = window.getComputedStyle(el);
      } catch {
        style = undefined;
      }
      if (style !== undefined) {
        if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse" || Number(style.opacity) === 0 || style.contentVisibility === "hidden") return true;
        if (Number.parseFloat(style.textIndent || "0") <= -1_000) return true;
        if (/inset\(\s*50%/u.test(style.clipPath || "")) return true;
        if ((style.fontSize || "") === "0px") return true;
        if (style.display === "contents") return false;
      }
    }
    if (checkGeometry && (attrs.has("id") || attrs.has("class") || attrs.has("style"))) {
      try {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0.5 || rect.height <= 0.5 || (rect.width <= 1 && rect.height <= 1)) return true;
        if (rect.right + window.scrollX <= 0 || rect.bottom + window.scrollY <= 0) return true;
      } catch {
        // Keep it.
      }
    }
    return false;
  };
  const plainElements: PlainElement[] = [];
  const styleHides = (style: string | undefined): boolean => {
    if (style === undefined) return false;
    const flat = style.toLowerCase();
    return /(?:^|;)\s*display\s*:\s*none\b/u.test(flat) ||
      /(?:^|;)\s*visibility\s*:\s*(?:hidden|collapse)\b/u.test(flat) ||
      /(?:^|;)\s*opacity\s*:\s*0(?:\.0+)?\s*(?:!important\s*)?(?:;|$)/u.test(flat) ||
      /(?:^|;)\s*(?:left|top)\s*:\s*-\d{3,}px\b/u.test(flat) ||
      /(?:^|;)\s*text-indent\s*:\s*-\d{3,}px\b/u.test(flat) ||
      /(?:^|;)\s*(?:width|height)\s*:\s*0(?:px)?\s*(?:!important\s*)?(?:;|$)/u.test(flat) ||
      /(?:^|;)\s*font-size\s*:\s*0(?:px)?\s*(?:!important\s*)?(?:;|$)/u.test(flat) ||
      /(?:^|;)\s*clip-path\s*:\s*inset\(\s*50%/u.test(flat);
  };
  const makeElement = (el: Element, parent: PlainElement | null): PlainElement => {
    const list = el.attributes;
    const attrs = list.length === 0 ? EMPTY_ATTRIBUTES : new Map<string, string>();
    for (let index = 0; index < list.length; index += 1) {
      const item = list[index];
      if (item !== undefined) attrs.set(item.name.toLowerCase(), item.value);
    }
    const plain = Object.create(plainElementProto) as PlainElement;
    const writable = plain as unknown as {
      nodeType: number;
      tagName: string;
      attributes: Map<string, string>;
      childNodes: PlainNode[];
      parentElement: PlainElement | null;
      textContent: string | null;
      hiddenByStyle?: boolean;
      hiddenChecked?: boolean;
    };
    writable.nodeType = 1;
    writable.tagName = el.tagName;
    writable.attributes = attrs;
    writable.childNodes = [];
    writable.parentElement = parent;
    writable.textContent = null;
    writable.hiddenByStyle = false;
    writable.hiddenChecked = true;
    plainElements.push(plain);
    let directText = false;
    const children = el.childNodes;
    for (let index = 0; index < children.length; index += 1) {
      const child = children[index];
      if (child === undefined) continue;
      if (child.nodeType === 3) {
        const value = child.textContent ?? "";
        if (value.trim() !== "") directText = true;
        writable.childNodes.push({ nodeType: 3, textContent: value, parentElement: plain });
      } else if (child.nodeType === 1) {
        writable.childNodes.push(makeElement(child as Element, plain));
      }
    }
    // Only CSS and layout hide here. aria-hidden, inert and editable are left for the extractor,
    // so it can still read the page behind an open dialog.
    const tag = writable.tagName.toLowerCase();
    const picture = tag === "img" || tag === "svg" || (attrs.get("role") ?? "").trim().toLowerCase() === "img";
    let hidden = attrs.has("hidden") || styleHides(attrs.get("style"));
    if (!hidden && (hasStyles || attrs.has("style")) && (directText || picture)) {
      hidden = hiddenByStyle(el, attrs, directText);
    }
    writable.hiddenByStyle = hidden;
    return plain;
  };
  const rootElement = document.documentElement;
  if (rootElement === null) return { title: document.title, documentElement: null, body: null };
  const documentElement = makeElement(rootElement, null);
  let body: PlainElement | null = null;
  for (const el of plainElements) {
    if (el.tagName.toLowerCase() === "body") {
      body = el;
      break;
    }
  }
  const queryCache = new Map<string, PlainElement[]>();
  const plainDoc = {
    title: document.title,
    documentElement,
    body,
    querySelectorAll(selector: string): PlainElement[] {
      const cached = queryCache.get(selector);
      if (cached !== undefined) return cached;
      const parts = selector.split(",").map((part) => part.trim()).filter((part) => part !== "");
      const parsed = parts.map((part) => {
        const match = /^([a-z0-9*]*)((?:\[[^\]]+\])*)/iu.exec(part);
        const tag = (match?.[1] ?? "").toLowerCase();
        const attrs: { readonly name: string; readonly value?: string }[] = [];
        const attrPattern = /\[([^\]=]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/gu;
        let found = attrPattern.exec(match?.[2] ?? "");
        while (found !== null) {
          const value = found[2] ?? found[3] ?? found[4];
          attrs.push({ name: (found[1] ?? "").trim().toLowerCase(), ...(value === undefined ? {} : { value }) });
          found = attrPattern.exec(match?.[2] ?? "");
        }
        return { tag, attrs };
      });
      const out: PlainElement[] = [];
      for (const el of plainElements) {
        const tag = el.tagName.toLowerCase();
        for (const part of parsed) {
          if (part.tag !== "" && part.tag !== "*" && part.tag !== tag) continue;
          let ok = true;
          for (const attr of part.attrs) {
            if (!el.attributes.has(attr.name)) {
              ok = false;
              break;
            }
            if (attr.value !== undefined && (el.attributes.get(attr.name) ?? "").toLowerCase() !== attr.value.toLowerCase()) {
              ok = false;
              break;
            }
          }
          if (ok) {
            out.push(el);
            break;
          }
        }
      }
      queryCache.set(selector, out);
      return out;
    },
  };
  return plainDoc;
}

export function installPage(): void {
  const scope = globalThis as unknown as Scope;
  if (installed || scope.ghosthandsPageInstalled === true) return;
  installed = true;
  try {
    Object.defineProperty(globalThis, "ghosthandsPageInstalled", { value: true, configurable: true });
  } catch {
    // A frozen global is still guarded by `installed`.
  }

  const runtime =
    (typeof browser !== "undefined" ? browser : undefined) ??
    (typeof chrome !== "undefined" ? chrome : undefined) ??
    scope.browser ??
    scope.chrome;
  const keys = new KeyBook();
  const documentId = newDocumentId();
  let changes = 0;
  let lastMainChange = performance.now();
  const observer = new MutationObserver((list) => {
    changes += list.length;
    const main = document.querySelector("main, article, [role=main]");
    if (main === null) return;
    for (const record of list) {
      const target = record.target;
      const el = target.nodeType === 1 ? (target as Element) : target.parentElement;
      if (el !== null && (main === el || main.contains(el) || el.contains(main))) {
        lastMainChange = performance.now();
        return;
      }
    }
  });
  try {
    observer.observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        "disabled", "hidden", "open", "href", "src", "value", "aria-hidden", "aria-disabled", "aria-expanded", "aria-label", "aria-busy",
      ],
    });
  } catch {
    // A document without an element root.
  }
  const currentChanges = (): number => {
    const records = observer.takeRecords();
    changes += records.length;
    return changes;
  };
  // A click may lead to a download, which doesn't leave, so each action starts anew.
  let leaving = false;
  globalThis.addEventListener("beforeunload", () => {
    leaving = true;
  });
  const state = (): { readonly document: string; readonly address: string; readonly changes: number; readonly loading: boolean; readonly leaving: boolean } => ({
    document: documentId,
    address: String(document.location.href).slice(0, 4_000),
    changes: currentChanges(),
    loading: document.readyState === "loading",
    leaving,
  });

  const ensureDocument = (wanted: string): void => {
    if (wanted !== documentId) {
      throw new PageError("The page changed, so this is stale. Look at the new state.", true);
    }
  };

  const freshNode = (key: number): { readonly page: PageNode; readonly node: Node; readonly element: Element } => {
    const raw = keys.nodeOf(key);
    if (raw === undefined) {
      throw new PageError(`Number ${key} is stale: it changed or is gone. Look at the new state.`, true);
    }
    const page = readNode(keys, raw);
    if (page === undefined) {
      throw new PageError(`Number ${key} is stale: it changed or is gone. Look at the new state.`, true);
    }
    const element = elementOfNode(raw);
    if (element === undefined) {
      throw new PageError(`Number ${key} is stale: it changed or is gone. Look at the new state.`, true);
    }
    return { page, node: raw, element };
  };

  const checkSame = (key: number, role: string, name: string): ReturnType<typeof freshNode> => {
    const fresh = freshNode(key);
    if (fresh.page.role.toLowerCase() !== role.toLowerCase() || fresh.page.name !== name) {
      throw new PageError(`Number ${key} is stale: it changed or is gone. Look at the new state.`, true);
    }
    return fresh;
  };

  const reachable = reachableFor;

  let lastScan: { readonly nodes: PageNode[]; readonly at: number } | undefined;
  const scan = (): PageNode[] => {
    const nodes = scanPage(keys);
    lastScan = { nodes, at: performance.now() };
    return nodes;
  };

  const skipRead = new Set(["script", "style", "noscript", "template", "input", "textarea", "select", "option", "header", "footer", "nav", "aside"]);

  const readNodeText = (node: Node, shell: boolean): string => {
    try {
      if (node.nodeType === 3) return node.textContent ?? "";
      if (node.nodeType !== 1) return "";
      const element = node as Element;
      const tag = element.tagName.toLowerCase();
      if (skipRead.has(tag)) {
        const always = tag === "script" || tag === "style" || tag === "noscript" || tag === "template" || tag === "input" || tag === "textarea" || tag === "select" || tag === "option";
        if (!shell || always) return "";
      }
      if (element.getAttribute("hidden") !== null || (element.getAttribute("aria-hidden") ?? "").toLowerCase() === "true") return "";
      let out = "";
      for (const child of element.childNodes) out += readNodeText(child, shell);
      return out;
    } catch {
      return "";
    }
  };

  const productDataThere = (): boolean => {
    try {
      for (const script of document.querySelectorAll("script")) {
        const type = (script.getAttribute("type") ?? "").toLowerCase();
        if (!type.includes("ld+json")) continue;
        const content = script.textContent ?? "";
        if (/"@type"\s*:\s*(?:\[[^\]]*)?["']?(?:[^"']*[/:#])?(?:Product|ProductGroup|IndividualProduct)["']?/iu.test(content)) return true;
      }
      return document.querySelector('[itemtype*="Product" i]') !== null ||
        document.querySelector('meta[property="product:price:amount"]') !== null ||
        document.querySelector('meta[property="og:type"][content="product" i]') !== null;
    } catch {
      return false;
    }
  };

  const readyCount = (what: ReadWhat): number => {
    if (what !== "list" && what !== "links" && what !== "product") return 0;
    try {
      const root = document.body;
      if (root === null) return 0;
      const links = root.querySelectorAll("a[href]").length;
      if (what === "links") return links;
      const items = root.querySelectorAll("li, article, [role=listitem], tr, [itemprop=price], [itemprop=offers], [itemtype*='Product' i]").length;
      return links + items;
    } catch {
      return 0;
    }
  };

  const readyInfo = (
    what: ReadWhat,
  ): { readonly state: string; readonly amount: number; readonly loadingLike: boolean; readonly product: boolean; readonly quiet: number; readonly count: number } => {
    const body = document.body;
    const main = document.querySelector("main, article, [role=main]");
    let text = "";
    if (main !== null) {
      const raw = main.textContent ?? "";
      text = raw.length < 400 ? raw.replace(/\s+/gu, " ").trim() : raw;
    } else if (body !== null) {
      text = readNodeText(body, true).replace(/\s+/gu, " ").trim();
    }
    return {
      state: document.readyState,
      amount: text.length,
      loadingLike: text.length < 80 && /^(?:loading|please wait|just a moment|redirecting|one moment|checking your browser)\b/iu.test(text),
      product: what === "product" && productDataThere(),
      quiet: main === null ? -1 : performance.now() - lastMainChange,
      count: readyCount(what),
    };
  };

  const waitForMainContent = (what: ReadWhat, timeoutMs: number): Promise<void> =>
    new Promise((resolve) => {
      const start = performance.now();
      const slow = what === "list" || what === "links" || what === "product";
      let interactiveAt: number | undefined;
      let lastAmount: number | undefined;
      let stableSince = 0;
      let lastCount: number | undefined;
      let countSince = 0;
      const tick = (): void => {
        const now = performance.now();
        const info = readyInfo(what);
        if (info.product) {
          resolve();
          return;
        }
        if (info.state === "interactive" || info.state === "complete") {
          interactiveAt ??= now;
          if (info.amount > 0 && !info.loadingLike) {
            if (slow) {
              if (lastCount === undefined || info.count !== lastCount) {
                lastCount = info.count;
                countSince = now;
              } else if (now - countSince >= 500) {
                resolve();
                return;
              }
            } else if (info.quiet >= 150) {
              resolve();
              return;
            } else if (lastAmount === undefined || info.amount !== lastAmount) {
              lastAmount = info.amount;
              stableSince = now;
            } else if (now - stableSince >= 150) {
              resolve();
              return;
            }
          } else {
            lastAmount = undefined;
            stableSince = 0;
            lastCount = undefined;
          }
          if (now - interactiveAt >= 3_000) {
            resolve();
            return;
          }
        }
        if (now - start >= timeoutMs) {
          resolve();
          return;
        }
        setTimeout(tick, 25);
      };
      tick();
    });

  const handle = (ask: PageAsk): unknown => {
    if (ask.do !== "look" && ask.do !== "state" && ask.do !== "check") leaving = false;
    switch (ask.do) {
      case "look": {
        const nodes = scan().slice(0, 20_000);
        const view: PageView = {
          ...state(),
          title: String(document.title ?? "").slice(0, 500),
          nodes,
        };
        return view;
      }
      case "extract": {
        const what = ask.what ?? "text";
        const find = ask.find;
        const finish = () => {
          const snapshot = snapshotDocument();
          return extractPage(snapshot, {
            what,
            ...(find === undefined ? {} : { find }),
            address: String(document.location.href),
          });
        };
        if (ask.quick === true) return finish();
        return waitForMainContent(what, LOAD_MS).then(finish);
      }
      case "state":
        return state();
      case "check": {
        ensureDocument(ask.document);
        const fresh = freshNode(ask.key);
        const placed = locate(fresh.element, true);
        if (placed === undefined) {
          throw new PageError(`Number ${ask.key} is stale: it isn't visible. Look at the new state.`, true);
        }
        // The element itself was just read again. The words around it may come from the look a moment ago.
        const recent = lastScan !== undefined && performance.now() - lastScan.at < RECENT_MS ? lastScan.nodes : undefined;
        const all = recent?.some((node) => node.key === ask.key) === true ? recent : scan();
        const at = all.findIndex((node) => node.key === ask.key);
        const around: string[] = [];
        if (at >= 0) {
          const from = Math.max(0, at - 10);
          const to = Math.min(all.length, at + 11);
          for (let index = from; index < to; index += 1) {
            const node = all[index];
            if (node !== undefined && node.key !== ask.key && node.name !== "") around.push(node.name);
          }
        }
        return {
          node: fresh.page,
          x: placed.x,
          y: placed.y,
          reachable: placed.reachable,
          around,
          scrolled: placed.scrolled,
        };
      }
      case "click": {
        ensureDocument(ask.document);
        const fresh = checkSame(ask.key, ask.role, ask.name);
        const placed = reachable(ask.key, fresh.element);
        if (placed === undefined || fresh.page.states.includes("disabled")) {
          if (fresh.page.states.includes("disabled")) throw new PageError("This is disabled right now.");
          throw new PageError(`Number ${ask.key} is stale: it isn't visible. Look at the new state.`, true);
        }
        clickElement(fresh.element, { localX: placed.localX, localY: placed.localY });
        return {};
      }
      case "fill": {
        ensureDocument(ask.document);
        const fresh = checkSame(ask.key, ask.role, ask.name);
        const placed = reachable(ask.key, fresh.element);
        if (placed === undefined) throw new PageError(`Number ${ask.key} is stale: it isn't visible. Look at the new state.`, true);
        if (fresh.page.states.includes("disabled")) throw new PageError("This is disabled right now.");
        if (!FIELDS.has(fresh.page.role) || fresh.page.states.includes("readonly")) {
          throw new PageError("Nothing can be typed here.");
        }
        fillElement(fresh.element, ask.text);
        return {};
      }
      case "select": {
        ensureDocument(ask.document);
        const fresh = checkSame(ask.key, ask.role, ask.name);
        const placed = reachable(ask.key, fresh.element);
        if (placed === undefined) throw new PageError(`Number ${ask.key} is stale: it isn't visible. Look at the new state.`, true);
        if (fresh.page.states.includes("disabled")) throw new PageError("This is disabled right now.");
        selectOption(fresh.element, ask.option);
        return {};
      }
      case "press": {
        ensureDocument(ask.document);
        pressKeyText(ask.key, ask.shift, document);
        return {};
      }
      case "scroll": {
        ensureDocument(ask.document);
        let element: Element | undefined;
        if (ask.key !== undefined) {
          const raw = keys.nodeOf(ask.key);
          if (raw === undefined) {
            throw new PageError(`Number ${ask.key} is stale: it changed or is gone. Look at the new state.`, true);
          }
          element = elementOfNode(raw);
          if (element === undefined) {
            throw new PageError(`Number ${ask.key} is stale: it changed or is gone. Look at the new state.`, true);
          }
        }
        scrollBy(document, element, ask.x, ask.y);
        return {};
      }
    }
  };

  const listener = (
    message: unknown,
    _sender: unknown,
    sendResponse: (answer: Answer) => void,
  ): boolean | undefined => {
    if (!isRecord(message) || !("ghosthands" in message)) return undefined;
    const ask = parseAsk(message["ghosthands"]);
    const respond = (answer: Answer): void => {
      try {
        sendResponse(answer);
      } catch {
        // The other end went away.
      }
    };
    if (ask === undefined) {
      respond({ ok: false, message: "That page request isn't valid." });
      return true;
    }
    Promise.resolve()
      .then(() => handle(ask))
      .then(
        (result) => respond({ ok: true, result }),
        (error: unknown) => {
          if (error instanceof PageError) {
            respond({ ok: false, ...(error.stale ? { stale: true } : {}), message: error.message.slice(0, 1000) });
            return;
          }
          const messageText = error instanceof Error ? error.message.slice(0, 1000) : "The page couldn't do that.";
          respond({ ok: false, message: messageText });
        },
      );
    return true;
  };

  runtime?.runtime?.onMessage?.addListener?.(listener);
}
