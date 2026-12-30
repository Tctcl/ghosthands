import type { PageAsk, PageNode, PageView } from "../../../src/shared/extension-protocol.js";
import { extractPage } from "../../../src/shared/extract/extract.js";
import type { DocLike, ReadWhat } from "../../../src/shared/extract/types.js";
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
      if (what !== undefined && what !== "text" && what !== "product" && what !== "links" && what !== "find") return undefined;
      if (find !== undefined && typeof find !== "string") return undefined;
      return {
        do: "extract",
        ...(what === undefined ? {} : { what: what as ReadWhat }),
        ...(find === undefined ? {} : { find }),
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
  const observer = new MutationObserver((list) => {
    changes += list.length;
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

  const readTextOf = (node: Element | null): string => {
    if (node === null) return "";
    try {
      const value = Reflect.get(node, "innerText") ?? node.textContent;
      return String(value ?? "").replace(/\s+/gu, " ").trim();
    } catch {
      return "";
    }
  };

  /** True as soon as the main content is there, without waiting for slow ads or the end of the response. */
  const mainContentReady = (): boolean => {
    const body = document.body;
    if (body === null) return false;
    const text = readTextOf(body);
    const main = document.querySelector("main, article, [role=main]");
    const mainText = readTextOf(main);
    const loadingLike = /^(?:loading|please wait|just a moment|redirecting|one moment|checking your browser)\b/iu.test(text);
    const mainLoading = /^(?:loading|please wait|just a moment|redirecting|one moment)\b/iu.test(mainText);
    return (
      (main !== null && mainText.length > 0 && !mainLoading) ||
      (text.length >= 15 && !loadingLike) ||
      (document.readyState === "complete" && !loadingLike)
    );
  };

  const waitForMainContent = (timeoutMs: number): Promise<void> =>
    new Promise((resolve) => {
      const end = performance.now() + timeoutMs;
      const tick = (): void => {
        if (mainContentReady() || performance.now() >= end) {
          resolve();
          return;
        }
        setTimeout(tick, 40);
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
        return waitForMainContent(5_000).then(() =>
          extractPage(document as unknown as DocLike, {
            what,
            ...(find === undefined ? {} : { find }),
            address: String(document.location.href),
          }),
        );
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
