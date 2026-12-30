import type {
  DocElementLike,
  DocLike,
  DocNodeLike,
  ExtractOptions,
  ExtractedLink,
  ExtractedListItem,
  ExtractedPage,
  ExtractedProduct,
  ExtractionCut,
  ReadWhat,
} from "./types.js";

/**
 * The one pure extraction function used in the page's isolated world and by the Firefox page script.
 * It is self-contained on purpose: the code can be serialized with toString() and evaluated with a
 * document. It only reads DOM properties, never cookies, storage, form values or hidden inputs.
 */
export function extractPage(document: DocLike, options: ExtractOptions): ExtractedPage {
  const WANT: ReadWhat =
    options.what === "product" || options.what === "links" || options.what === "list" || options.what === "find" ? options.what : "text";
  const FIND = typeof options.find === "string" ? options.find.trim() : "";
  const SOURCE_ADDRESS = typeof options.address === "string" ? options.address.slice(0, 4_000) : "";
  const HTTP_STATUS = typeof options.status === "number" && Number.isFinite(options.status) ? options.status : undefined;
  const MAX_TEXT = 100_000;
  const MAX_LINKS = 500;
  const MAX_LIST_ITEMS = 40;
  const MAX_LIST_TEXT = 300;
  const MAX_PRODUCTS = 100;
  const MAX_OTHER_PRODUCTS = 5;
  const MAX_MATCHES = 50;
  const MAX_SNIPPET = 500;

  const clean = (value: unknown): string =>
    typeof value === "string" || typeof value === "number" ? String(value).replace(/\s+/gu, " ").trim() : "";
  const cleanLimit = (value: unknown, limit: number): string => clean(value).slice(0, limit);

  const tagCache = new Map<DocElementLike, string>();
  const tagOf = (el: DocElementLike): string => {
    const known = tagCache.get(el);
    if (known !== undefined) return known;
    const tag = String(el.tagName || "").toLowerCase();
    tagCache.set(el, tag);
    return tag;
  };
  const attrCache = new Map<DocElementLike, Map<string, string> | undefined>();
  const attrsOf = (el: DocElementLike): Map<string, string> | undefined => {
    const rawAttrs = (el as unknown as { attributes?: unknown }).attributes;
    if (rawAttrs instanceof Map) return rawAttrs as Map<string, string>;
    if (attrCache.has(el)) return attrCache.get(el);
    let map: Map<string, string> | undefined;
    if (rawAttrs !== undefined && rawAttrs !== null && typeof (rawAttrs as { length?: unknown }).length === "number") {
      const list = rawAttrs as { readonly length: number; readonly [index: number]: { readonly name?: string; readonly value?: string } | undefined };
      map = new Map();
      for (let index = 0; index < list.length; index += 1) {
        const item = list[index];
        if (item?.name !== undefined) map.set(item.name.toLowerCase(), item.value ?? "");
      }
    }
    attrCache.set(el, map);
    return map;
  };
  const attr = (el: DocElementLike, name: string): string | undefined => {
    const map = attrsOf(el);
    if (map !== undefined) return map.has(name.toLowerCase()) ? map.get(name.toLowerCase()) : undefined;
    const value = el.getAttribute(name);
    return value === null || value === undefined ? undefined : String(value);
  };
  const hasAttr = (el: DocElementLike, name: string): boolean => attr(el, name) !== undefined;
  const isElement = (node: DocNodeLike | null | undefined): node is DocElementLike => {
    if (node === null || node === undefined || node.nodeType !== 1) return false;
    const candidate = node as Partial<DocElementLike>;
    return typeof candidate.tagName === "string" && typeof candidate.getAttribute === "function" && candidate.childNodes !== undefined;
  };
  const nodesCache = new Map<DocElementLike, readonly DocNodeLike[]>();
  const childNodes = (el: DocElementLike): readonly DocNodeLike[] => {
    const nodes = el.childNodes;
    if (Array.isArray(nodes)) return nodes;
    const known = nodesCache.get(el);
    if (known !== undefined) return known;
    if (nodes === undefined || nodes === null) {
      nodesCache.set(el, []);
      return [];
    }
    const out: DocNodeLike[] = [];
    for (let index = 0; index < nodes.length; index += 1) {
      const node = nodes[index];
      if (node !== undefined) out.push(node);
    }
    nodesCache.set(el, out);
    return out;
  };
  const childElements = (el: DocElementLike): DocElementLike[] => {
    const out: DocElementLike[] = [];
    for (const node of childNodes(el)) if (isElement(node)) out.push(node);
    return out;
  };

  const allElements = (doc: DocLike): DocElementLike[] => {
    const root = doc.documentElement;
    if (root === null || root === undefined) return [];
    const out: DocElementLike[] = [];
    const stack: DocElementLike[] = [root];
    while (stack.length > 0) {
      const el = stack.pop();
      if (el === undefined) break;
      out.push(el);
      const nodes = childNodes(el);
      for (let index = nodes.length - 1; index >= 0; index -= 1) {
        const child = nodes[index];
        if (child !== undefined && isElement(child)) stack.push(child);
      }
    }
    return out;
  };

  const rawText = (el: DocElementLike): string => {
    let out = "";
    for (const node of childNodes(el)) {
      if (node.nodeType === 3) out += node.textContent ?? "";
      else if (isElement(node)) out += rawText(node);
    }
    return out;
  };

  const normalizeDate = (value: unknown): string | undefined => {
    if (typeof value !== "string" && typeof value !== "number") return undefined;
    const text = String(value).replace(/\s+/gu, " ").trim();
    return text === "" ? undefined : text.slice(0, 100);
  };

  // ---- Addresses: keep useful queries, drop tracking and secret-looking values ----

  const TRACKING = new Set(["fbclid", "gclid", "mc_cid", "mc_eid", "igshid", "yclid", "msclkid"]);
  const SECRET_TOKENS = new Set(["token", "key", "session", "sessionid", "auth", "code", "sig", "signature", "password", "passwd", "secret", "credential", "credentials"]);
  const isSecretName = (name: string): boolean => {
    const spaced = name.replace(/([a-z0-9])([A-Z])/gu, "$1_$2").toLowerCase();
    const tokens = spaced.split(/[^a-z0-9]+/u).filter((token) => token !== "");
    return tokens.some((token) => SECRET_TOKENS.has(token)) || /^(?:sessionid|apikey|accesskey|authkey)$/u.test(spaced.replace(/[^a-z0-9]/gu, ""));
  };
  const looksRandom = (value: string): boolean => {
    if (value.length < 24) return false;
    if (!/^[A-Za-z0-9._~+/-]+=*$/u.test(value)) return false;
    if (/^[0-9a-f]{24,}$/iu.test(value) || /^[0-9a-f]{8}-[0-9a-f-]{27,}$/iu.test(value)) return true;
    const compact = value.replace(/[^A-Za-z0-9]/gu, "");
    return compact.length >= 24 && /[A-Za-z]/u.test(compact) && /\d/u.test(compact);
  };
  const decodePart = (part: string): string => {
    try {
      return decodeURIComponent(part.replace(/\+/gu, " "));
    } catch {
      return part;
    }
  };
  const sanitizeUrl = (url: URL): URL => {
    url.username = "";
    url.password = "";
    url.hash = "";
    const parts = url.search === "" ? [] : url.search.slice(1).split("&");
    const kept: string[] = [];
    for (const part of parts) {
      if (part === "") continue;
      const eq = part.indexOf("=");
      const rawName = eq < 0 ? part : part.slice(0, eq);
      const name = decodePart(rawName);
      const lower = name.toLowerCase();
      if (lower.startsWith("utm_") || TRACKING.has(lower)) continue;
      if (eq < 0) {
        kept.push(rawName);
        continue;
      }
      const rawValue = part.slice(eq + 1);
      const value = decodePart(rawValue);
      if (isSecretName(name) || looksRandom(value)) kept.push(`${rawName}=…`);
      else kept.push(part);
    }
    url.search = kept.length === 0 ? "" : `?${kept.join("&")}`;
    return url;
  };
  const cleanPageAddress = (address: string): string => {
    if (address === "") return "";
    try {
      const url = new URL(address);
      if (url.protocol !== "http:" && url.protocol !== "https:") return address.split("#")[0]?.slice(0, 1_000) ?? "";
      return sanitizeUrl(url).href.replaceAll("%E2%80%A6", "…").slice(0, 1_000);
    } catch {
      return address.split("#")[0]?.slice(0, 1_000) ?? "";
    }
  };
  const resolveUrl = (href: string | undefined, base: string): URL | undefined => {
    if (href === undefined) return undefined;
    const value = href.trim();
    if (value === "" || value.startsWith("#")) return undefined;
    if (/^(?:javascript|data|blob|vbscript|file):/iu.test(value)) return undefined;
    try {
      const url = new URL(value, base);
      if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
      return url;
    } catch {
      return undefined;
    }
  };
  const cleanLink = (href: string | undefined, base: string): string | undefined => {
    const url = resolveUrl(href, base);
    return url === undefined ? undefined : sanitizeUrl(url).href.replaceAll("%E2%80%A6", "…").slice(0, 2_000);
  };
  const siteOf = (address: string): string | undefined => {
    try {
      const url = new URL(address);
      return url.protocol === "http:" || url.protocol === "https:" ? url.host : undefined;
    } catch {
      return undefined;
    }
  };

  let allElementsCache: DocElementLike[] | undefined;
  const all = (): DocElementLike[] => {
    if (allElementsCache === undefined) allElementsCache = allElements(document);
    return allElementsCache;
  };
  const queryAll = (selector: string): DocElementLike[] | undefined => {
    const rawDoc = document as unknown as { querySelectorAll?: (input: string) => ArrayLike<DocElementLike> };
    if (typeof rawDoc.querySelectorAll !== "function") return undefined;
    try {
      const list = rawDoc.querySelectorAll(selector);
      const out: DocElementLike[] = [];
      for (let index = 0; index < list.length; index += 1) {
        const el = list[index];
        if (el !== undefined) out.push(el);
      }
      return out;
    } catch {
      return undefined;
    }
  };
  let base = SOURCE_ADDRESS;
  const baseEl = (queryAll("base") ?? all()).find((el) => tagOf(el) === "base" && attr(el, "href") !== undefined);
  if (baseEl !== undefined) {
    const href = attr(baseEl, "href");
    if (href !== undefined && href !== "") {
      try {
        base = new URL(href, SOURCE_ADDRESS).href;
      } catch {
        // Keep the document's address as the base.
      }
    }
  }
  const displayAddress = cleanPageAddress(SOURCE_ADDRESS);
  const site = siteOf(SOURCE_ADDRESS);
  const title = cleanLimit(document.title, 300);

  // ---- Hidden content and clutter ----

  const SKIP_TAGS = new Set([
    "script", "style", "noscript", "template", "svg", "canvas", "iframe", "frame", "object", "embed",
    "input", "textarea", "select", "option", "optgroup", "datalist",
    "nav", "aside", "menu", "dialog", "head", "meta", "link", "title", "base", "source", "track",
  ]);
  const INLINE_TAGS = new Set([
    "a", "abbr", "b", "bdi", "bdo", "button", "cite", "code", "data", "del", "dfn", "em", "i", "ins", "kbd", "mark",
    "q", "rp", "rt", "ruby", "s", "samp", "small", "span", "strong", "sub", "sup", "time", "u", "var", "wbr",
  ]);
  const BLOCK_TAGS = new Set([
    "address", "article", "aside", "blockquote", "body", "center", "dd", "details", "div", "dl", "dt",
    "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header",
    "hr", "html", "legend", "li", "main", "nav", "ol", "p", "pre", "section", "summary", "table", "tbody", "td",
    "tfoot", "th", "thead", "tr", "ul",
  ]);

  const styleHidden = (style: string | undefined): boolean => {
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

  let hasStylesCache: boolean | undefined;
  const documentHasStyles = (): boolean => {
    if (hasStylesCache !== undefined) return hasStylesCache;
    const found = queryAll("style") ?? all().filter((el) => tagOf(el) === "style");
    if (found.length > 0) {
      hasStylesCache = true;
      return true;
    }
    const links = queryAll("link") ?? all().filter((el) => tagOf(el) === "link");
    for (const link of links) {
      if ((attr(link, "rel") ?? "").toLowerCase().includes("stylesheet")) {
        hasStylesCache = true;
        return true;
      }
    }
    hasStylesCache = false;
    return false;
  };

  const computedHidden = (el: DocElementLike): boolean => {
    let hidden = false;
    try {
      const raw = el as unknown as {
        ownerDocument?: { defaultView?: { getComputedStyle?: (element: unknown) => Record<string, string> } | null } | null;
        getBoundingClientRect?: () => { width: number; height: number; left: number; top: number; right: number; bottom: number };
        checkVisibility?: (options?: Record<string, boolean>) => boolean;
      };
      const globalView = globalThis as unknown as {
        getComputedStyle?: (element: unknown) => Record<string, string>;
        scrollX?: number;
        scrollY?: number;
      };
      const check = raw.checkVisibility;
      if (typeof check === "function") {
        try {
          if (check.call(raw, { checkOpacity: true, checkVisibilityCSS: true }) === false) hidden = true;
        } catch {
          // Older browsers keep the style checks below.
        }
      } else {
        let style: Record<string, string> | undefined;
        try {
          const view = raw.ownerDocument?.defaultView;
          if (view !== undefined && view !== null && typeof view.getComputedStyle === "function") style = view.getComputedStyle(el);
          else if (typeof globalView.getComputedStyle === "function") style = globalView.getComputedStyle(el);
        } catch {
          style = undefined;
        }
        if (style !== undefined) {
          if (style["display"] === "none") hidden = true;
          if (style["visibility"] === "hidden" || style["visibility"] === "collapse") hidden = true;
          if (style["opacity"] !== undefined && Number(style["opacity"]) === 0) hidden = true;
          if ((style["contentVisibility"] ?? style["content-visibility"]) === "hidden") hidden = true;
          const indent = Number.parseFloat(style["textIndent"] ?? style["text-indent"] ?? "0");
          if (Number.isFinite(indent) && indent <= -1_000) hidden = true;
          const clipPath = style["clipPath"] ?? style["clip-path"] ?? "";
          if (/inset\(\s*50%/u.test(clipPath)) hidden = true;
          const fontSize = Number.parseFloat(style["font-size"] ?? "16");
          if (Number.isFinite(fontSize) && fontSize === 0) hidden = true;
          if (style["display"] === "contents") return hidden;
        }
      }
      const hasSelector = hasAttr(el, "id") || hasAttr(el, "class") || hasAttr(el, "style");
      if (!hidden && hasSelector && typeof raw.getBoundingClientRect === "function") {
        const rect = raw.getBoundingClientRect();
        if (rect.width <= 0.5 || rect.height <= 0.5 || (rect.width <= 1 && rect.height <= 1)) hidden = true;
        if (!hidden) {
          const scrollX = globalView.scrollX ?? 0;
          const scrollY = globalView.scrollY ?? 0;
          if (rect.right + scrollX <= 0 || rect.bottom + scrollY <= 0) hidden = true;
        }
      }
    } catch {
      hidden = false;
    }
    return hidden;
  };

  // ---- A dialog that leaves the page behind it aria-hidden or inert ----
  const cssHiddenCache = new Map<DocElementLike, boolean>();
  const cssHidden = (el: DocElementLike): boolean => {
    const cached = cssHiddenCache.get(el);
    if (cached !== undefined) return cached;
    let result = false;
    const attrs = attrsOf(el);
    if (attrs !== undefined) {
      if (attrs.has("hidden")) result = true;
      if (!result) {
        const style = attrs.get("style");
        if (style !== undefined && styleHidden(style)) result = true;
      }
    } else if (hasAttr(el, "hidden") || styleHidden(attr(el, "style"))) {
      result = true;
    }
    if (!result) {
      const pre = el as unknown as { hiddenChecked?: boolean; hiddenByStyle?: boolean };
      if (pre.hiddenChecked === true) {
        result = pre.hiddenByStyle === true;
      } else {
        let directText = false;
        for (const node of childNodes(el)) {
          if (node.nodeType === 3 && (node.textContent ?? "").trim() !== "") {
            directText = true;
            break;
          }
        }
        if (directText && (documentHasStyles() || hasAttr(el, "style"))) result = computedHidden(el);
      }
    }
    cssHiddenCache.set(el, result);
    return result;
  };
  const cssAncestorHidden = (el: DocElementLike): boolean => {
    let current: DocElementLike | null | undefined = el;
    let guard = 0;
    while (current !== null && current !== undefined && guard < 200) {
      if (cssHidden(current)) return true;
      const parentNode: DocNodeLike | null | undefined = current.parentElement;
      current = isElement(parentNode) ? parentNode : undefined;
      guard += 1;
    }
    return false;
  };
  const cssVisibleText = (el: DocElementLike, limit = 100_000, skipDialog: ReadonlySet<DocElementLike> = new Set()): string => {
    let out = "";
    const walk = (node: DocElementLike): void => {
      if (out.length >= limit) return;
      if (skipDialog.has(node) || cssHidden(node)) return;
      const tag = tagOf(node);
      if (SKIP_TAGS.has(tag)) return;
      if (tag === "br") {
        out += " ";
        return;
      }
      for (const child of childNodes(node)) {
        if (out.length >= limit) return;
        if (child.nodeType === 3) out += (child.textContent ?? "").replace(/\s+/gu, " ");
        else if (isElement(child)) walk(child);
      }
    };
    walk(el);
    return out.replace(/\s+/gu, " ").trim().slice(0, limit);
  };
  const hasAncestorIn = (el: DocElementLike, set: ReadonlySet<DocElementLike>): boolean => {
    let current: DocElementLike | null | undefined = el;
    let guard = 0;
    while (current !== null && current !== undefined && guard < 200) {
      if (set.has(current)) return true;
      const parentNode: DocNodeLike | null | undefined = current.parentElement;
      current = isElement(parentNode) ? parentNode : undefined;
      guard += 1;
    }
    return false;
  };
  const findOpenDialog = (): { readonly label: string; readonly roots: ReadonlySet<DocElementLike>; readonly bypass: ReadonlySet<DocElementLike> } | undefined => {
    const ariaRoots: DocElementLike[] = [];
    for (const el of all()) {
      const tag = tagOf(el);
      if (SKIP_TAGS.has(tag) || tag === "html" || tag === "body") continue;
      const ariaHidden = (el.getAttribute("aria-hidden") ?? "").trim().toLowerCase() === "true";
      if (ariaHidden || el.getAttribute("inert") !== null) ariaRoots.push(el);
    }
    if (ariaRoots.length === 0) return undefined;
    const dialogCandidates: { readonly root: DocElementLike; readonly text: string }[] = [];
    for (const el of all()) {
      const tag = tagOf(el);
      if (SKIP_TAGS.has(tag) || tag === "html" || tag === "body") continue;
      const role = (el.getAttribute("role") ?? "").trim().toLowerCase();
      const modal = (el.getAttribute("aria-modal") ?? "").trim().toLowerCase() === "true";
      let dialogLike = role === "dialog" || role === "alertdialog" || modal || (tag === "dialog" && el.getAttribute("open") !== null);
      if (!dialogLike) {
        const hintRaw = `${el.getAttribute("id") ?? ""} ${el.getAttribute("class") ?? ""}`.toLowerCase();
        if (hintRaw !== "" && /(?:cookie|consent|gdpr|datenschutz|privacy|cmp)/u.test(hintRaw)) {
          const tokens = hintRaw.split(/[^a-z0-9]+/u).filter((token) => token !== "");
          dialogLike = tokens.some((token) => /(?:cookie|consent|gdpr|datenschutz|privacy|cmp)/u.test(token));
        }
      }
      if (!dialogLike || cssAncestorHidden(el)) continue;
      const text = cssVisibleText(el, 5_000);
      if (text !== "") dialogCandidates.push({ root: el, text });
    }
    if (dialogCandidates.length === 0) return undefined;
    dialogCandidates.sort((a, b) => b.text.length - a.text.length);
    const chosen = dialogCandidates[0];
    if (chosen === undefined) return undefined;
    const dialogRoots = new Set<DocElementLike>();
    for (const candidate of dialogCandidates) {
      if (!hasAncestorIn(candidate.root, dialogRoots)) dialogRoots.add(candidate.root);
    }
    const body = document.body ?? document.documentElement;
    if (body === null || body === undefined) return undefined;
    const behind = cssVisibleText(body, 500_000, dialogRoots);
    const totalCharsBehind = behind.replace(/\s+/gu, "").length;
    if (totalCharsBehind === 0) return undefined;
    const roots: DocElementLike[] = [];
    for (const root of ariaRoots) {
      if (cssHidden(root) || hasAncestorIn(root, new Set(roots)) || hasAncestorIn(root, dialogRoots)) continue;
      roots.push(root);
    }
    if (roots.length === 0) return undefined;
    let hiddenChars = 0;
    for (const root of roots) {
      hiddenChars += cssVisibleText(root, 500_000, dialogRoots).replace(/\s+/gu, "").length;
    }
    if (hiddenChars * 100 <= totalCharsBehind * 80) return undefined;
    let heading = "";
    const visitHeading = (node: DocElementLike, depth: number): void => {
      if (heading !== "" || depth > 20) return;
      if (/^h[1-6]$/u.test(tagOf(node))) {
        const text = clean(cssVisibleText(node, 300));
        if (text !== "") {
          heading = text.slice(0, 100);
          return;
        }
      }
      for (const child of childElements(node)) visitHeading(child, depth + 1);
    };
    visitHeading(chosen.root, 0);
    const hint = `${attr(chosen.root, "id") ?? ""} ${attr(chosen.root, "class") ?? ""} ${attr(chosen.root, "aria-label") ?? ""} ${chosen.text}`.toLowerCase();
    const cookieLike = /(?:cookie|consent|gdpr|datenschutz|privatsph|zustimmung|tracking)/u.test(hint);
    const label = cookieLike ? "cookies" : heading !== "" ? heading : "dialog";
    return { label, roots: new Set(dialogRoots), bypass: new Set(roots) };
  };
  const openDialog = findOpenDialog();
  const isInOpenDialog = (el: DocElementLike): boolean => openDialog !== undefined && hasAncestorIn(el, openDialog.roots);

  const hiddenCache = new Map<DocElementLike, boolean>();
  const isHidden = (el: DocElementLike): boolean => {
    const cached = hiddenCache.get(el);
    if (cached !== undefined) return cached;
    let result = false;
    const attrs = attrsOf(el);
    const attrValue = (name: string): string | undefined =>
      attrs !== undefined ? (attrs.has(name) ? attrs.get(name) ?? "" : undefined) : (hasAttr(el, name) ? (attr(el, name) ?? "") : undefined);
    if (attrValue("hidden") !== undefined) result = true;
    if (!result) {
      const style = attrValue("style");
      if (style !== undefined && styleHidden(style)) result = true;
    }
    if (!result) {
      const editable = attrValue("contenteditable");
      if (editable !== undefined && editable.trim().toLowerCase() !== "false") result = true;
    }
    if (!result && (attrValue("aria-modal") ?? "").trim().toLowerCase() === "true") result = true;
    if (!result) {
      const ariaHidden = (attrValue("aria-hidden") ?? "").trim().toLowerCase() === "true" || attrValue("inert") !== undefined;
      if (ariaHidden) {
        const bypassed = openDialog !== undefined && openDialog.bypass.has(el) && !isInOpenDialog(el);
        if (!bypassed) result = true;
      }
    }
    if (!result) {
      const prechecked = el as unknown as { hiddenChecked?: boolean; hiddenByStyle?: boolean };
      if (prechecked.hiddenChecked === true) {
        if (prechecked.hiddenByStyle === true) result = true;
      } else {
        const precomputed = (el as unknown as { hiddenByStyle?: unknown }).hiddenByStyle;
        if (precomputed === true) result = true;
        else if (precomputed === false) result = false;
        else {
          let hasText = false;
          for (const node of childNodes(el)) {
            if (node.nodeType === 3 && (node.textContent ?? "").trim() !== "") {
              hasText = true;
              break;
            }
          }
          if (hasText && (documentHasStyles() || hasAttr(el, "style"))) result = computedHidden(el);
        }
      }
    }
    if (!result && isInOpenDialog(el)) result = true;
    hiddenCache.set(el, result);
    return result;
  };

  const visibleText = (el: DocElementLike, limit = 10_000): string => {
    let out = "";
    const walk = (node: DocElementLike): void => {
      if (out.length >= limit) return;
      if (isHidden(node)) return;
      const tag = tagOf(node);
      if (SKIP_TAGS.has(tag)) return;
      if (tag === "br") {
        out += " ";
        return;
      }
      const nodes = childNodes(node);
      for (let index = 0; index < nodes.length; index += 1) {
        if (out.length >= limit) return;
        const child = nodes[index];
        if (child === undefined) continue;
        if (child.nodeType === 3) out += (child.textContent ?? "").replace(/\s+/gu, " ");
        else if (isElement(child)) walk(child);
      }
    };
    walk(el);
    return out.replace(/\s+/gu, " ").trim().slice(0, limit);
  };

  const plainText = (el: DocElementLike): string => {
    let out = "";
    const walk = (node: DocElementLike): void => {
      if (isHidden(node)) return;
      if (SKIP_TAGS.has(tagOf(node))) return;
      const nodes = childNodes(node);
      for (let index = 0; index < nodes.length; index += 1) {
        const child = nodes[index];
        if (child === undefined) continue;
        if (child.nodeType === 3) out += (child.textContent ?? "").replace(/\s+/gu, " ");
        else if (isElement(child)) walk(child);
      }
    };
    walk(el);
    return out.replace(/\s+/gu, " ").trim();
  };

  const CLUTTER_TOKENS = new Set([
    "cookie", "cookies", "cookie-banner", "cookie-consent", "cookie-notice", "cookie-consent-banner", "cookie-popup", "cookie-modal", "cookie-box",
    "consent", "consent-banner", "gdpr", "gdpr-banner", "onetrust",
    "ad", "ads", "advert", "advertisement", "ad-slot", "adslot", "ad-container", "ad-banner", "adsbygoogle",
    "sponsor", "sponsored", "promo", "promotion", "promoted",
    "newsletter", "newsletter-signup", "subscribe", "subscription",
    "sharing", "share", "social", "social-links", "social-share",
    "breadcrumb", "breadcrumbs", "pagination", "pager", "sidebar",
    "modal", "popup", "overlay", "lightbox",
    "mw-editsection", "interlanguage-link", "navbox",
  ]);
  const clutterRoles = new Set(["navigation", "banner", "contentinfo", "complementary", "search", "menu", "menubar", "dialog", "alertdialog", "toolbar"]);
  const tokenCache = new Map<string, { readonly clutter: boolean; readonly ghost: boolean; readonly related: boolean }>();
  const tokenInfo = (hint: string): { readonly clutter: boolean; readonly ghost: boolean; readonly related: boolean } => {
    const cached = tokenCache.get(hint);
    if (cached !== undefined) return cached;
    let clutter = false;
    let ghost = false;
    let related = false;
    const tokens = hint.toLowerCase().split(/\s+/u).filter((token) => token !== "");
    for (const token of tokens) {
      if (token.startsWith("ghosthands")) ghost = true;
      if (CLUTTER_TOKENS.has(token)) clutter = true;
      if (/^(?:related|recommend|similar|also-like|you-may-also-like)/u.test(token)) related = true;
    }
    const info = { clutter, ghost, related };
    tokenCache.set(hint, info);
    return info;
  };

  let totalCharsCache: number | undefined;
  const totalChars = (): number => {
    if (totalCharsCache === undefined) {
      const body = document.body ?? document.documentElement;
      totalCharsCache = body === null ? 0 : visibleText(body, 500_000).replace(/\s+/gu, "").length;
    }
    return totalCharsCache;
  };
  const headingCache = new Map<DocElementLike, boolean>();
  const containsMainHeading = (el: DocElementLike): boolean => {
    const cached = headingCache.get(el);
    if (cached !== undefined) return cached;
    let found = tagOf(el) === "h1";
    if (!found) {
      for (const child of childElements(el)) {
        if (containsMainHeading(child)) {
          found = true;
          break;
        }
      }
    }
    headingCache.set(el, found);
    return found;
  };
  const linkShareCache = new Map<DocElementLike, boolean>();
  const mostlyLinks = (el: DocElementLike): boolean => {
    const cached = linkShareCache.get(el);
    if (cached !== undefined) return cached;
    let total = 0;
    let links = 0;
    const walk = (node: DocElementLike): void => {
      if (isHidden(node)) return;
      const tag = tagOf(node);
      if (SKIP_TAGS.has(tag)) return;
      if (tag === "a") {
        const length = visibleText(node, 100_000).replace(/\s+/gu, "").length;
        total += length;
        links += length;
        return;
      }
      for (const child of childNodes(node)) {
        if (child.nodeType === 3) total += (child.textContent ?? "").replace(/\s+/gu, "").length;
        else if (isElement(child)) walk(child);
      }
    };
    walk(el);
    const result = total > 0 && links / total >= 0.7;
    linkShareCache.set(el, result);
    return result;
  };
  const protectedCache = new Map<DocElementLike, boolean>();
  const isProtected = (el: DocElementLike): boolean => {
    const tag = tagOf(el);
    if (tag === "html" || tag === "body" || tag === "main" || tag === "article") return true;
    const cached = protectedCache.get(el);
    if (cached !== undefined) return cached;
    let result = containsMainHeading(el);
    if (!result) {
      const total = totalChars();
      if (total >= 100) {
        const own = visibleText(el, total).replace(/\s+/gu, "").length;
        result = own * 100 > total * 40;
      }
    }
    protectedCache.set(el, result);
    return result;
  };
  const isClutter = (el: DocElementLike, rootIsBody: boolean): boolean => {
    const tag = tagOf(el);
    if (SKIP_TAGS.has(tag)) return true;
    if (tag === "html" || tag === "body" || tag === "main" || tag === "article") return false;
    const idValue = attr(el, "id");
    const classValue = attr(el, "class");
    const hint = idValue === undefined && classValue === undefined ? "" : `${idValue ?? ""} ${classValue ?? ""}`;
    const info = hint === "" ? undefined : tokenInfo(hint);
    const role = (attr(el, "role") ?? "").trim().toLowerCase();
    const clutter =
      tag === "footer" ||
      (tag === "header" && rootIsBody) ||
      clutterRoles.has(role) ||
      info?.ghost === true ||
      info?.clutter === true ||
      (info?.related === true && mostlyLinks(el));
    if (!clutter) return false;
    return !isProtected(el);
  };

  const pickRoot = (): { readonly root: DocElementLike | null; readonly rootIsBody: boolean } => {
    const body = document.body ?? null;
    if (openDialog !== undefined && body !== null) return { root: body, rootIsBody: true };
    const lengthCache = new Map<DocElementLike, number>();
    const contentLength = (el: DocElementLike): number => {
      const known = lengthCache.get(el);
      if (known !== undefined) return known;
      const length = visibleText(el, 5_000).length;
      lengthCache.set(el, length);
      return length;
    };
    const foundMain = queryAll("main, [role=main]") ?? all().filter((el) => {
      const tag = tagOf(el);
      const role = (attr(el, "role") ?? "").trim().toLowerCase();
      return tag === "main" || role === "main";
    });
    let bestMain: DocElementLike | undefined;
    let bestMainLength = -1;
    for (const candidate of foundMain) {
      if (isHidden(candidate)) continue;
      if (isClutter(candidate, body !== null)) continue;
      const length = contentLength(candidate);
      if (length > bestMainLength) {
        bestMain = candidate;
        bestMainLength = length;
      }
    }
    let bestBlock: DocElementLike | undefined;
    let bestBlockLength = -1;
    const considerBlock = (el: DocElementLike): void => {
      const tag = tagOf(el);
      if (tag === "html" || tag === "body" || SKIP_TAGS.has(tag)) return;
      if (isHidden(el) || isClutter(el, true)) return;
      const length = contentLength(el);
      if (length > bestBlockLength) {
        bestBlock = el;
        bestBlockLength = length;
      }
    };
    const childrenOfBody = body === null ? [] : childElements(body);
    for (const child of childrenOfBody) considerBlock(child);
    if (bestMain !== undefined) {
      if (bestBlock !== undefined && bestBlockLength > bestMainLength * 1.5 && !hasAncestorIn(bestBlock, new Set([bestMain]))) {
        const chosen = bestBlock;
        return { root: chosen, rootIsBody: tagOf(chosen) !== "article" };
      }
      return { root: bestMain, rootIsBody: false };
    }
    if (bestBlock !== undefined && bestBlockLength > 0) {
      const total = body === null ? 0 : visibleText(body, 5_000).length;
      if (body !== null && total > 0 && bestBlockLength * 2 < total) return { root: body, rootIsBody: true };
      const chosen = bestBlock;
      return { root: chosen, rootIsBody: tagOf(chosen) !== "article" };
    }
    if (body !== null) return { root: body, rootIsBody: true };
    return { root: document.documentElement, rootIsBody: false };
  };

  // ---- Metadata and dates ----

  const meta = new Map<string, string>();
  for (const el of queryAll("meta") ?? all()) {
    if (tagOf(el) !== "meta") continue;
    const key = (attr(el, "property") ?? attr(el, "name") ?? attr(el, "itemprop") ?? "").trim().toLowerCase();
    const content = attr(el, "content");
    if (key !== "" && content !== undefined && !meta.has(key)) meta.set(key, content.trim());
  }

  const jsonValues: unknown[] = [];
  for (const el of queryAll("script") ?? all()) {
    if (tagOf(el) !== "script") continue;
    if (!(attr(el, "type") ?? "").toLowerCase().includes("ld+json")) continue;
    let text = rawText(el).trim();
    if (text.startsWith("<!--")) text = text.slice(4).trimStart();
    if (text.endsWith("-->")) text = text.slice(0, -3).trimEnd();
    if (text === "") continue;
    try {
      jsonValues.push(JSON.parse(text) as unknown);
    } catch {
      // Broken JSON-LD is ignored.
    }
  }

  let jsonPublished: string | undefined;
  let jsonChanged: string | undefined;
  const visitJson = (value: unknown, depth: number, seen: Set<object>): void => {
    if (depth > 40 || value === null || typeof value !== "object") return;
    if (seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const item of value) visitJson(item, depth + 1, seen);
      return;
    }
    const record = value as Record<string, unknown>;
    if (jsonPublished === undefined) jsonPublished = normalizeDate(record["datePublished"]) ?? normalizeDate(record["dateCreated"]);
    if (jsonChanged === undefined) jsonChanged = normalizeDate(record["dateModified"]) ?? normalizeDate(record["dateUpdated"]);
    for (const key of Object.keys(record)) visitJson(record[key], depth + 1, seen);
  };
  const jsonSeen = new Set<object>();
  for (const value of jsonValues) visitJson(value, 0, jsonSeen);

  const microDateCandidates = (): DocElementLike[] => queryAll("[itemprop]") ?? all();
  const microDate = (name: string): string | undefined => {
    for (const el of microDateCandidates()) {
      const prop = (attr(el, "itemprop") ?? "").trim().toLowerCase();
      if (prop !== name.toLowerCase()) continue;
      const value = attr(el, "content") ?? attr(el, "datetime") ?? plainText(el);
      const normalized = normalizeDate(value);
      if (normalized !== undefined) return normalized;
    }
    return undefined;
  };

  let published =
    normalizeDate(meta.get("article:published_time")) ??
    normalizeDate(meta.get("og:published_time")) ??
    normalizeDate(meta.get("datepublished")) ??
    normalizeDate(meta.get("date")) ??
    normalizeDate(meta.get("citation_publication_date")) ??
    jsonPublished ??
    microDate("datePublished");
  let changed =
    normalizeDate(meta.get("article:modified_time")) ??
    normalizeDate(meta.get("og:updated_time")) ??
    normalizeDate(meta.get("datemodified")) ??
    normalizeDate(meta.get("last-modified")) ??
    jsonChanged ??
    microDate("dateModified");
  if (published === undefined) {
    for (const el of queryAll("time") ?? all()) {
      if (tagOf(el) !== "time" || !hasAttr(el, "pubdate")) continue;
      published = normalizeDate(attr(el, "datetime") ?? plainText(el));
      if (published !== undefined) break;
    }
  }

  // ---- Main text as Markdown ----

  const renderInlineNode = (el: DocElementLike): string => {
    if (isHidden(el)) return "";
    const tag = tagOf(el);
    if (SKIP_TAGS.has(tag)) return "";
    if (tag === "br") return " ";
    if (tag === "img") return "";
    // Not all clutter names here: a span named "promo" is often the price itself.
    if (/(?:^|\s)mw-editsection(?:\s|$)/u.test(attr(el, "class") ?? "")) return "";
    // Only the words of a link: addresses would take most of the answer, and "links" gives them.
    if (tag === "a") return renderInlineChildren(el);
    if (tag === "strong" || tag === "b") {
      const text = clean(renderInlineChildren(el));
      return text === "" ? "" : `**${text}**`;
    }
    if (tag === "em" || tag === "i") {
      const text = clean(renderInlineChildren(el));
      return text === "" ? "" : `*${text}*`;
    }
    if (tag === "code") {
      const text = clean(renderInlineChildren(el));
      return text === "" ? "" : `\`${text}\``;
    }
    if (BLOCK_TAGS.has(tag)) return ` ${renderInlineChildren(el)} `;
    return renderInlineChildren(el);
  };
  const renderInlineChildren = (el: DocElementLike): string => {
    let out = "";
    const nodes = childNodes(el);
    for (let index = 0; index < nodes.length; index += 1) {
      const child = nodes[index];
      if (child === undefined) continue;
      if (child.nodeType === 3) out += (child.textContent ?? "").replace(/\s+/gu, " ");
      else if (isElement(child)) out += renderInlineNode(child);
    }
    return out;
  };

  const renderList = (listEl: DocElementLike, depth: number): string => {
    const ordered = tagOf(listEl) === "ol";
    let number = 1;
    const start = Number.parseInt(attr(listEl, "start") ?? "", 10);
    if (ordered && Number.isFinite(start)) number = start;
    const lines: string[] = [];
    for (const li of childElements(listEl)) {
      if (tagOf(li) !== "li") continue;
      if (isHidden(li) || isClutter(li, false)) continue;
      let text = "";
      const nested: DocElementLike[] = [];
      for (const child of childNodes(li)) {
        if (child.nodeType === 3) {
          text += (child.textContent ?? "").replace(/\s+/gu, " ");
        } else if (isElement(child)) {
          const childTag = tagOf(child);
          if (childTag === "ul" || childTag === "ol") {
            nested.push(child);
            continue;
          }
          if (isHidden(child) || isClutter(child, false)) continue;
          if (BLOCK_TAGS.has(childTag)) text += ` ${clean(renderInlineChildren(child))} `;
          else text += renderInlineNode(child);
        }
      }
      const cleanText = clean(text);
      const marker = ordered ? `${number}.` : "-";
      number += 1;
      if (cleanText !== "") lines.push(`${"  ".repeat(depth)}${marker} ${cleanText}`);
      for (const sub of nested) {
        const subText = renderList(sub, depth + 1);
        if (subText !== "") lines.push(subText);
      }
    }
    return lines.join("\n");
  };

  const renderTable = (tableEl: DocElementLike): string => {
    const rows: { readonly header: boolean; readonly cells: string[] }[] = [];
    const collect = (parent: DocElementLike, depth: number): void => {
      if (depth > 12) return;
      for (const child of childElements(parent)) {
        const tag = tagOf(child);
        if (isHidden(child) || isClutter(child, false)) continue;
        if (tag === "table" && child !== tableEl) continue;
        if (tag === "tr") {
          const cells: string[] = [];
          let header = true;
          for (const cell of childElements(child)) {
            const cellTag = tagOf(cell);
            if (cellTag !== "th" && cellTag !== "td") continue;
            if (cellTag !== "th") header = false;
            const text = clean(renderInlineChildren(cell)).replace(/\|/gu, "\\|") || " ";
            cells.push(text);
          }
          if (cells.length > 0) rows.push({ header, cells });
        } else if (tag === "thead" || tag === "tbody" || tag === "tfoot") {
          collect(child, depth + 1);
        }
      }
    };
    collect(tableEl, 0);
    if (rows.length === 0) return "";
    const width = Math.max(...rows.map((row) => row.cells.length));
    const pad = (cells: readonly string[]): string[] => {
      const copy = cells.slice();
      while (copy.length < width) copy.push(" ");
      return copy;
    };
    const first = rows[0];
    if (first === undefined) return "";
    const headerCells = pad(first.cells);
    const lines = [`| ${headerCells.join(" | ")} |`, `| ${headerCells.map(() => "---").join(" | ")} |`];
    for (const row of rows.slice(1)) lines.push(`| ${pad(row.cells).join(" | ")} |`);
    return lines.join("\n");
  };

  const renderBlocks = (root: DocElementLike, rootIsBody: boolean): string[] => {
    const blocks: string[] = [];
    let para = "";
    const flush = (): void => {
      if (para === "") return;
      const text = para.replace(/[ \t]+/gu, " ").replace(/\s*\n\s*/gu, " ").trim();
      if (text !== "") blocks.push(text);
      para = "";
    };
    const emit = (text: string): void => {
      flush();
      const trimmed = text.trim();
      if (trimmed !== "") blocks.push(trimmed);
    };
    const walk = (node: DocElementLike): void => {
      if (isHidden(node) || isClutter(node, rootIsBody)) return;
      const tag = tagOf(node);
      if (SKIP_TAGS.has(tag)) return;
      if (tag === "h1" || tag === "h2" || tag === "h3" || tag === "h4" || tag === "h5" || tag === "h6") {
        const level = Number(tag.slice(1));
        const text = clean(renderInlineChildren(node));
        if (text !== "") emit(`${"#".repeat(level)} ${text}`);
        return;
      }
      if (tag === "p") {
        const text = clean(renderInlineChildren(node));
        if (text !== "") emit(text);
        return;
      }
      if (tag === "ul" || tag === "ol") {
        const list = renderList(node, 0);
        if (list !== "") emit(list);
        return;
      }
      if (tag === "table") {
        const table = renderTable(node);
        if (table !== "") emit(table);
        return;
      }
      if (tag === "pre") {
        const text = rawText(node).replace(/\r\n|\r/gu, "\n").trim();
        if (text !== "") emit(`\`\`\`\n${text}\n\`\`\``);
        return;
      }
      if (tag === "hr") {
        emit("---");
        return;
      }
      if (INLINE_TAGS.has(tag)) {
        para += renderInlineNode(node);
        return;
      }
      if (!BLOCK_TAGS.has(tag)) {
        para += renderInlineNode(node);
        return;
      }
      flush();
      const nodes = childNodes(node);
      for (let index = 0; index < nodes.length; index += 1) {
        const child = nodes[index];
        if (child === undefined) continue;
        if (child.nodeType === 3) para += (child.textContent ?? "").replace(/\s+/gu, " ");
        else if (isElement(child)) walk(child);
      }
      flush();
    };
    const rootNodes = childNodes(root);
    for (let index = 0; index < rootNodes.length; index += 1) {
      const child = rootNodes[index];
      if (child === undefined) continue;
      if (child.nodeType === 3) para += (child.textContent ?? "").replace(/\s+/gu, " ");
      else if (isElement(child)) walk(child);
    }
    flush();
    return blocks;
  };

  const { root, rootIsBody } = pickRoot();
  const blocks = root === null ? [] : renderBlocks(root, rootIsBody);
  const textBody = blocks.join("\n\n");
  let products: ExtractedProduct[] = [];
  let productCut: ExtractionCut | undefined;
  let seenPrices: string[] | undefined;
  if (WANT === "product") {
  const headingEl = (queryAll("h1") ?? all()).find((el) => tagOf(el) === "h1" && !isHidden(el));
  const headingText = headingEl === undefined ? "" : plainText(headingEl);

  // ---- Structured products ----

  const stringValue = (value: unknown): string | undefined => {
    if (typeof value === "string" || typeof value === "number") return cleanLimit(value, 200) || undefined;
    if (Array.isArray(value)) {
      for (const item of value) {
        const found = stringValue(item);
        if (found !== undefined) return found;
      }
      return undefined;
    }
    if (value !== null && typeof value === "object") {
      const record = value as Record<string, unknown>;
      return stringValue(record["name"]) ?? stringValue(record["@value"]) ?? stringValue(record["value"]);
    }
    return undefined;
  };

  const conditionName = (value: unknown): string | undefined => {
    const raw = stringValue(value);
    if (raw === undefined) return undefined;
    const tail = raw.split(/[/#]/u).filter((part) => part !== "").pop() ?? raw;
    const lower = tail.replace(/Condition$/iu, "").replace(/[_\s-]+/gu, " ").trim().toLowerCase();
    if (lower === "new") return "new";
    if (lower === "used") return "used";
    if (lower === "refurbished") return "refurbished";
    if (lower === "damaged") return "damaged";
    return cleanLimit(raw, 80) || undefined;
  };

  const stockState = (value: unknown): boolean | undefined => {
    const raw = stringValue(value);
    if (raw === undefined) return undefined;
    const tail = (raw.split(/[/#]/u).filter((part) => part !== "").pop() ?? raw).toLowerCase().replace(/[^a-z]/gu, "");
    if (/^(?:instock|onlineonly|instoreonly|limitedavailability|available)$/u.test(tail)) return true;
    if (/^(?:outofstock|soldout|discontinued|unavailable)$/u.test(tail)) return false;
    return undefined;
  };

  const productRecord = (input: {
    name?: string | undefined;
    brand?: string | undefined;
    price?: string | undefined;
    currency?: string | undefined;
    condition?: string | undefined;
    inStock?: boolean | undefined;
    seller?: string | undefined;
    rating?: string | undefined;
    ratings?: string | undefined;
    other?: boolean | undefined;
  }): ExtractedProduct => ({
    ...(input.name === undefined ? {} : { name: input.name }),
    ...(input.brand === undefined ? {} : { brand: input.brand }),
    ...(input.price === undefined ? {} : { price: input.price }),
    ...(input.currency === undefined ? {} : { currency: input.currency }),
    ...(input.condition === undefined ? {} : { condition: input.condition }),
    ...(input.inStock === undefined ? {} : { inStock: input.inStock }),
    ...(input.seller === undefined ? {} : { seller: input.seller }),
    ...(input.rating === undefined ? {} : { rating: input.rating }),
    ...(input.ratings === undefined ? {} : { ratings: input.ratings }),
    ...(input.other === true ? { other: true } : {}),
  });

  interface ProductGroup {
    readonly name?: string | undefined;
    readonly rows: ExtractedProduct[];
  }

  const jsonGroups: ProductGroup[] = [];
  const productTypesSeen = new Set<object>();
  const addJsonProduct = (product: Record<string, unknown>): void => {
    if (productTypesSeen.has(product)) return;
    productTypesSeen.add(product);
    const name = stringValue(product["name"]);
    const brand = stringValue(product["brand"]);
    const aggregate = product["aggregateRating"] !== null && typeof product["aggregateRating"] === "object" ? product["aggregateRating"] as Record<string, unknown> : undefined;
    const rating = aggregate === undefined ? stringValue(product["ratingValue"]) : stringValue(aggregate["ratingValue"]);
    const ratings = aggregate === undefined
      ? stringValue(product["ratingCount"]) ?? stringValue(product["reviewCount"])
      : stringValue(aggregate["ratingCount"]) ?? stringValue(aggregate["reviewCount"]);
    const globalCondition = conditionName(product["itemCondition"]);
    const offersValue = product["offers"];
    const offerObjects: Record<string, unknown>[] = [];
    const collectOffers = (value: unknown, depth: number): void => {
      if (depth > 8 || value === null || value === undefined) return;
      if (Array.isArray(value)) {
        for (const item of value) collectOffers(item, depth + 1);
        return;
      }
      if (typeof value === "object") {
        const record = value as Record<string, unknown>;
        const type = stringValue(record["@type"])?.toLowerCase() ?? "";
        if (type.includes("aggregateoffer") && record["offers"] !== undefined && record["offers"] !== null) {
          collectOffers(record["offers"], depth + 1);
          if (offerObjects.length === 0) offerObjects.push(record);
          return;
        }
        offerObjects.push(record);
      }
    };
    collectOffers(offersValue, 0);
    if (offerObjects.length === 0) offerObjects.push({});
    const rows: ExtractedProduct[] = [];
    for (const offer of offerObjects) {
      let price = stringValue(offer["price"]);
      if (price === undefined) {
        const spec = offer["priceSpecification"];
        if (spec !== null && typeof spec === "object") {
          const specs = Array.isArray(spec) ? spec : [spec];
          for (const item of specs) {
            if (item !== null && typeof item === "object") {
              const record = item as Record<string, unknown>;
              price = stringValue(record["price"]) ?? stringValue(record["priceValue"]);
              if (price !== undefined) break;
            }
          }
        }
      }
      if (price === undefined) {
        const low = stringValue(offer["lowPrice"]);
        const high = stringValue(offer["highPrice"]);
        if (low !== undefined && high !== undefined && low !== high) price = `${low}-${high}`;
        else price = low ?? high;
      }
      const currency = stringValue(offer["priceCurrency"]) ?? stringValue(product["priceCurrency"]);
      const condition = conditionName(offer["itemCondition"]) ?? globalCondition;
      const inStock = stockState(offer["availability"]) ?? stockState(product["availability"]);
      const seller = stringValue(offer["seller"]) ?? stringValue(offer["offeredBy"]);
      rows.push(productRecord({ name, brand, price, currency, condition, inStock, seller, rating, ratings }));
    }
    jsonGroups.push({ ...(name === undefined ? {} : { name }), rows });
  };
  const findJsonProducts = (value: unknown, depth: number, seen: Set<object>): void => {
    if (depth > 40 || value === null || typeof value !== "object") return;
    if (seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const item of value) findJsonProducts(item, depth + 1, seen);
      return;
    }
    const record = value as Record<string, unknown>;
    const typeValue = record["@type"];
    const types = Array.isArray(typeValue) ? typeValue : [typeValue];
    const isProduct = types.some((type) => {
      if (typeof type !== "string") return false;
      const lower = type.toLowerCase();
      return lower === "product" || /(?:^|[/#:])product$/u.test(lower) || lower === "individualproduct" || lower === "productgroup";
    });
    if (isProduct) addJsonProduct(record);
    for (const key of Object.keys(record)) {
      if (key === "offers" && isProduct) continue;
      findJsonProducts(record[key], depth + 1, seen);
    }
  };
  const productSeen = new Set<object>();
  for (const value of jsonValues) findJsonProducts(value, 0, productSeen);

  const microPropElements = (scope: DocElementLike, wanted: string): DocElementLike[] => {
    const out: DocElementLike[] = [];
    const walk = (parent: DocElementLike, depth: number): void => {
      if (depth > 20) return;
      for (const child of childElements(parent)) {
        if (isHidden(child)) continue;
        const tag = tagOf(child);
        if (["script", "style", "noscript", "template", "svg", "canvas", "iframe", "object", "embed", "textarea", "select", "option", "datalist"].includes(tag)) continue;
        const props = (attr(child, "itemprop") ?? "").split(/\s+/u).filter((part) => part !== "").map((part) => part.toLowerCase());
        if (props.includes(wanted.toLowerCase())) out.push(child);
        if (attr(child, "itemscope") !== undefined) continue;
        walk(child, depth + 1);
      }
    };
    walk(scope, 0);
    return out;
  };
  const microValue = (el: DocElementLike): string | undefined => {
    const content = attr(el, "content");
    if (content !== undefined && content.trim() !== "") return cleanLimit(content, 200);
    const datetime = attr(el, "datetime");
    if (datetime !== undefined && datetime.trim() !== "") return cleanLimit(datetime, 200);
    const tag = tagOf(el);
    if (tag === "meta") {
      const metaContent = attr(el, "content");
      return metaContent === undefined ? undefined : cleanLimit(metaContent, 200);
    }
    if (tag === "link" || tag === "a" || tag === "area") return cleanLimit(attr(el, "href"), 300);
    if (hasAttr(el, "itemscope")) {
      const nestedName = microPropElements(el, "name")[0];
      if (nestedName !== undefined) return microValue(nestedName) ?? cleanLimit(plainText(nestedName), 200);
    }
    return cleanLimit(plainText(el), 200) || undefined;
  };
  const microGroups: ProductGroup[] = [];
  for (const scope of queryAll("[itemscope]") ?? all()) {
    if (hasAttr(scope, "itemscope") === false) continue;
    const types = (attr(scope, "itemtype") ?? "").split(/\s+/u).map((part) => part.toLowerCase());
    if (!types.some((type) => /(?:^|[/#:])product$/u.test(type) || type === "product" || type.endsWith("/product"))) continue;
    const nameEl = microPropElements(scope, "name")[0];
    const name = nameEl === undefined ? undefined : microValue(nameEl);
    const brandEl = microPropElements(scope, "brand")[0];
    const brand = brandEl === undefined ? undefined : (microValue(brandEl) ?? (cleanLimit(plainText(brandEl), 200) || undefined));
    const aggregateEl = microPropElements(scope, "aggregateRating")[0];
    const ratingEl = aggregateEl === undefined ? microPropElements(scope, "ratingValue")[0] : microPropElements(aggregateEl, "ratingValue")[0];
    const ratingsEl = aggregateEl === undefined
      ? microPropElements(scope, "ratingCount")[0] ?? microPropElements(scope, "reviewCount")[0]
      : microPropElements(aggregateEl, "ratingCount")[0] ?? microPropElements(aggregateEl, "reviewCount")[0];
    const rating = ratingEl === undefined ? undefined : microValue(ratingEl);
    const ratings = ratingsEl === undefined ? undefined : microValue(ratingsEl);
    const globalConditionEl = microPropElements(scope, "itemCondition")[0];
    const offerEls = microPropElements(scope, "offers");
    const offers = offerEls.length === 0 ? [undefined] : offerEls;
    const rows: ExtractedProduct[] = [];
    for (const offerEl of offers) {
      if (offerEl === undefined) {
        const priceEl = microPropElements(scope, "price")[0];
        const currencyEl = microPropElements(scope, "priceCurrency")[0];
        const availabilityEl = microPropElements(scope, "availability")[0];
        const sellerEl = microPropElements(scope, "seller")[0] ?? microPropElements(scope, "offeredBy")[0];
        rows.push(productRecord({
          ...(name === undefined ? {} : { name }),
          ...(brand === undefined ? {} : { brand }),
          ...(priceEl === undefined ? {} : { price: microValue(priceEl) }),
          ...(currencyEl === undefined ? {} : { currency: microValue(currencyEl) }),
          ...(conditionName(globalConditionEl === undefined ? undefined : microValue(globalConditionEl)) === undefined ? {} : { condition: conditionName(globalConditionEl === undefined ? undefined : microValue(globalConditionEl)) }),
          ...(availabilityEl === undefined ? {} : { inStock: stockState(microValue(availabilityEl)) }),
          ...(sellerEl === undefined ? {} : { seller: microValue(sellerEl) }),
          ...(rating === undefined ? {} : { rating }),
          ...(ratings === undefined ? {} : { ratings }),
        }));
        continue;
      }
      if (hasAttr(offerEl, "itemscope") === false) {
        const priceEl = microPropElements(scope, "price")[0];
        const currencyEl = microPropElements(scope, "priceCurrency")[0];
        const availabilityEl = microPropElements(scope, "availability")[0];
        const sellerEl = microPropElements(scope, "seller")[0] ?? microPropElements(scope, "offeredBy")[0];
        const conditionEl = microPropElements(scope, "itemCondition")[0];
        rows.push(productRecord({
          ...(name === undefined ? {} : { name }),
          ...(brand === undefined ? {} : { brand }),
          ...(priceEl === undefined ? {} : { price: microValue(priceEl) }),
          ...(currencyEl === undefined ? {} : { currency: microValue(currencyEl) }),
          ...(conditionName(conditionEl === undefined ? undefined : microValue(conditionEl)) === undefined ? {} : { condition: conditionName(conditionEl === undefined ? undefined : microValue(conditionEl)) }),
          ...(availabilityEl === undefined ? {} : { inStock: stockState(microValue(availabilityEl)) }),
          ...(sellerEl === undefined ? {} : { seller: microValue(sellerEl) }),
          ...(rating === undefined ? {} : { rating }),
          ...(ratings === undefined ? {} : { ratings }),
        }));
        continue;
      }
      const priceEl = microPropElements(offerEl, "price")[0];
      let price = priceEl === undefined ? undefined : microValue(priceEl);
      if (price === undefined) {
        const low = microPropElements(offerEl, "lowPrice")[0];
        const high = microPropElements(offerEl, "highPrice")[0];
        const lowValue = low === undefined ? undefined : microValue(low);
        const highValue = high === undefined ? undefined : microValue(high);
        price = lowValue !== undefined && highValue !== undefined && lowValue !== highValue ? `${lowValue}-${highValue}` : lowValue ?? highValue;
      }
      const currencyEl = microPropElements(offerEl, "priceCurrency")[0];
      const availabilityEl = microPropElements(offerEl, "availability")[0];
      const conditionEl = microPropElements(offerEl, "itemCondition")[0] ?? globalConditionEl;
      const sellerEl = microPropElements(offerEl, "seller")[0] ?? microPropElements(offerEl, "offeredBy")[0] ?? microPropElements(scope, "seller")[0];
      rows.push(productRecord({
        ...(name === undefined ? {} : { name }),
        ...(brand === undefined ? {} : { brand }),
        ...(price === undefined ? {} : { price }),
        ...(currencyEl === undefined ? {} : { currency: microValue(currencyEl) }),
        ...(conditionName(conditionEl === undefined ? undefined : microValue(conditionEl)) === undefined ? {} : { condition: conditionName(conditionEl === undefined ? undefined : microValue(conditionEl)) }),
        ...(availabilityEl === undefined ? {} : { inStock: stockState(microValue(availabilityEl)) }),
        ...(sellerEl === undefined ? {} : { seller: microValue(sellerEl) }),
        ...(rating === undefined ? {} : { rating }),
        ...(ratings === undefined ? {} : { ratings }),
      }));
    }
    microGroups.push({ ...(name === undefined ? {} : { name }), rows });
  }

  const ogKey = (name: string): string | undefined => {
    const value = meta.get(name.toLowerCase());
    return value === undefined || value.trim() === "" ? undefined : cleanLimit(value, 200);
  };
  const ogTitle = ogKey("og:title");
  const ogProductKeys = [
    "product:price:amount", "og:price:amount", "product:price:currency", "og:price:currency",
    "product:availability", "og:availability", "product:condition", "product:brand", "og:brand",
    "product:seller", "product:retailer", "product:rating:value", "product:rating:count",
  ];
  const ogHasProduct = ogProductKeys.some((key) => meta.has(key)) || ogKey("og:type")?.toLowerCase() === "product";
  const ogGroups: ProductGroup[] = [];
  if (ogHasProduct) {
    const ogName = ogTitle ?? ogKey("product:name");
    const ogBrand = ogKey("product:brand") ?? ogKey("og:brand");
    const ogPrice = ogKey("product:price:amount") ?? ogKey("og:price:amount");
    const ogCurrency = ogKey("product:price:currency") ?? ogKey("og:price:currency");
    const ogAvailability = ogKey("product:availability") ?? ogKey("og:availability");
    const ogCondition = ogKey("product:condition");
    const ogSeller = ogKey("product:seller") ?? ogKey("product:retailer");
    const ogRating = ogKey("product:rating:value");
    const ogRatings = ogKey("product:rating:count");
    ogGroups.push({
      ...(ogName === undefined ? {} : { name: ogName }),
      rows: [productRecord({
        ...(ogName === undefined ? {} : { name: ogName }),
        ...(ogBrand === undefined ? {} : { brand: ogBrand }),
        ...(ogPrice === undefined ? {} : { price: ogPrice }),
        ...(ogCurrency === undefined ? {} : { currency: ogCurrency }),
        ...(conditionName(ogCondition) === undefined ? {} : { condition: conditionName(ogCondition) }),
        ...(stockState(ogAvailability) === undefined ? {} : { inStock: stockState(ogAvailability) }),
        ...(ogSeller === undefined ? {} : { seller: ogSeller }),
        ...(ogRating === undefined ? {} : { rating: ogRating }),
        ...(ogRatings === undefined ? {} : { ratings: ogRatings }),
      })],
    });
  }

  const normName = (value: string): string => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const titleNorm = normName(title);
  const headingNorm = normName(headingText);
  const matchesMain = (name: string | undefined): boolean => {
    const value = normName(name ?? "");
    if (value === "") return false;
    const matches = (other: string): boolean => other !== "" && (other === value || other.includes(value) || value.includes(other));
    return matches(headingNorm) || matches(titleNorm);
  };
  const sources = [jsonGroups, microGroups, ogGroups].filter((groups) => groups.length > 0);
  const primary = sources[0] ?? [];
  const fallbackRows = sources.slice(1).flatMap((groups) => groups.flatMap((group) => group.rows));
  const primaryMain = primary.filter((group) => matchesMain(group.name));
  let mainGroups = primaryMain;
  if (mainGroups.length === 0 && primary.length === 1) mainGroups = primary;
  const mainRows = mainGroups.flatMap((group) => group.rows);
  const otherRows = primary.filter((group) => !mainGroups.includes(group)).flatMap((group) => group.rows);
  const listedOtherRows = otherRows.slice(0, MAX_OTHER_PRODUCTS).map((row) => productRecord({ ...row, other: true }));
  products = [...mainRows, ...listedOtherRows];
  if (products.length === 0) products = [productRecord({})];
  if (fallbackRows.length > 0 && products.length === 1) {
    const fallback = fallbackRows[0];
    const row = products[0];
    if (fallback !== undefined && row !== undefined) {
      const name = row.name ?? fallback.name;
      const brand = row.brand ?? fallback.brand;
      const price = row.price ?? fallback.price;
      const currency = row.currency ?? fallback.currency;
      const condition = row.condition ?? fallback.condition;
      const inStock = row.inStock ?? fallback.inStock;
      const seller = row.seller ?? fallback.seller;
      const rating = row.rating ?? fallback.rating;
      const ratings = row.ratings ?? fallback.ratings;
      products = [productRecord({
        ...(name === undefined ? {} : { name }),
        ...(brand === undefined ? {} : { brand }),
        ...(price === undefined ? {} : { price }),
        ...(currency === undefined ? {} : { currency }),
        ...(condition === undefined ? {} : { condition }),
        ...(inStock === undefined ? {} : { inStock }),
        ...(seller === undefined ? {} : { seller }),
        ...(rating === undefined ? {} : { rating }),
        ...(ratings === undefined ? {} : { ratings }),
      })];
    }
  }
  productCut = undefined;
  if (products.length > MAX_PRODUCTS) {
    productCut = { count: products.length - MAX_PRODUCTS, unit: "offers" };
    products = products.slice(0, MAX_PRODUCTS);
  }

  const priceLine = (line: string): boolean => {
    if (!/\d/u.test(line)) return false;
    if (/(?:€|\$|£|¥|\b(?:eur|usd|gbp|chf|jpy|cad|aud)\b)/iu.test(line)) return true;
    if (/\b(?:preis|price|prix|precio|cost|kostet)\b/iu.test(line)) return true;
    // Without a currency only a number that stands alone, so "1.25 μm" isn't a price.
    return /^\d{1,3}(?:[.,\s]\d{3})*[.,]\d{2}\s*\*?$/u.test(line);
  };
  seenPrices = undefined;
  if (primary.length === 0) {
    const lines = textBody
      .split(/\r?\n/u)
      .map((line) => line.replace(/^#{1,6}\s+/u, "").replace(/^[-*]\s+/u, "").replace(/^\d+\.\s+/u, "").replace(/\|/gu, " ").replace(/\s+/gu, " ").trim())
      .filter((line) => line !== "");
    const picked: string[] = [];
    const used = new Set<number>();
    for (let index = 0; index < lines.length && picked.length < MAX_OTHER_PRODUCTS; index += 1) {
      const line = lines[index];
      if (line === undefined || !priceLine(line)) continue;
      for (const around of [index - 1, index, index + 1]) {
        if (picked.length >= MAX_OTHER_PRODUCTS) break;
        if (around < 0 || around >= lines.length || used.has(around)) continue;
        const candidate = lines[around];
        if (candidate === undefined || candidate === "") continue;
        used.add(around);
        picked.push(candidate.slice(0, 300));
      }
    }
    if (picked.length > 0) seenPrices = picked;
  }
  }

  // ---- Challenges: only when the page has little content of its own, or a known HTTP status ----

  const mainChars = textBody.replace(/\s+/gu, "").length;
  const thin = mainChars < 250;
  const statusChallenge: { readonly kind: "captcha" | "sign-in" | "blocked"; readonly reason: string } | undefined =
    HTTP_STATUS === 401
      ? { kind: "sign-in", reason: "The site answered 401 and asks you to sign in. It was not worked around." }
      : HTTP_STATUS === 403 || HTTP_STATUS === 429 || HTTP_STATUS === 503
        ? { kind: "blocked", reason: `The site answered ${HTTP_STATUS} and blocked this request. It was not worked around.` }
        : undefined;
  let candidate: { readonly kind: "captcha" | "sign-in" | "blocked"; readonly reason: string } | undefined;
  if (statusChallenge === undefined && thin) {
    const passwordField = (queryAll('input[type="password"]') ?? all()).some((el) => tagOf(el) === "input" && (attr(el, "type") ?? "").toLowerCase() === "password");
    const visibleCaptcha = (queryAll("div, form, section, fieldset, iframe") ?? all()).some((el) => {
      const tag = tagOf(el);
      if (tag !== "div" && tag !== "form" && tag !== "section" && tag !== "fieldset" && tag !== "iframe") return false;
      if (isHidden(el)) return false;
      if (tag === "iframe") {
        const hint = `${attr(el, "src") ?? ""} ${attr(el, "title") ?? ""}`.toLowerCase();
        return /(?:recaptcha|hcaptcha|captcha|turnstile|arkose)/u.test(hint) && !/badge/u.test(hint);
      }
      const hint = `${attr(el, "id") ?? ""} ${attr(el, "class") ?? ""}`.toLowerCase();
      if (/badge|invisible|hidden/u.test(hint) || (attr(el, "data-size") ?? "").toLowerCase() === "invisible") return false;
      const tokens = hint.split(/\s+/u).filter((token) => token !== "");
      return tokens.some((token) => /^(?:g-recaptcha|h-captcha|cf-turnstile|recaptcha|captcha)$/u.test(token));
    });
    const titleLower = title.toLowerCase();
    const bodyLower = textBody.slice(0, 4_000).toLowerCase();
    const captchaWords = /(?:\bcaptcha\b|i am not a robot|i'm not a robot|are you a robot|verify you are human|verify you're human|human verification|complete the captcha|solve the captcha|enter the characters you see|checking your browser|just a moment)/iu;
    const captchaTitle = /(?:\bcaptcha\b|robot check|are you a robot|verify you are human|verify you're human|security check|just a moment)/iu;
    const signInWords = /\b(?:sign in to continue|log in to continue|sign in to view|log in to view|please sign in|please log in|you must be signed in|you must sign in|sign in to your account|log in to your account|login required|authentication required|session (?:has )?expired|access your account)\b/iu;
    const signInTitle = /\b(?:sign in|log in|login|anmelden|sign-in|log-in)\b/iu;
    const blockWords = /\b(?:access denied|403 forbidden|request blocked|you have been blocked|you are blocked|blocked by|too many requests|429 too many|bot detection|ddos-guard|ddos protection|attention required|service unavailable|temporarily unavailable)\b/iu;
    const blockTitle = /\b(?:access denied|403 forbidden|request blocked|too many requests|attention required|service unavailable)\b/iu;
    const captchaText = captchaTitle.test(titleLower) || captchaWords.test(titleLower) || captchaWords.test(bodyLower);
    if (captchaText || (visibleCaptcha && mainChars < 120)) {
      candidate = { kind: "captcha", reason: "The page shows a captcha or bot check. It was not worked around." };
    } else if (signInWords.test(titleLower) || (passwordField && (signInTitle.test(titleLower) || signInWords.test(bodyLower)))) {
      candidate = { kind: "sign-in", reason: "The page asks you to sign in. It was not worked around." };
    } else if (blockTitle.test(titleLower) || blockWords.test(titleLower) || blockWords.test(bodyLower)) {
      candidate = { kind: "blocked", reason: "The site blocked this request. It was not worked around." };
    }
  }
  const challenge = statusChallenge ?? candidate;

  // ---- Links ----

  let links: ExtractedLink[] = [];
  let linksCut: ExtractionCut | undefined;
  if (WANT === "links" && root !== null) {
    const found: ExtractedLink[] = [];
    const seen = new Set<string>();
    const collect = (el: DocElementLike): void => {
      if (isHidden(el) || isClutter(el, rootIsBody)) return;
      const tag = tagOf(el);
      if (SKIP_TAGS.has(tag)) return;
      if (tag === "a" || (attr(el, "role") ?? "").trim().toLowerCase() === "link") {
        const address = cleanLink(attr(el, "href"), base);
        if (address !== undefined) {
          const name = clean(plainText(el)).slice(0, 300) || clean(attr(el, "aria-label") ?? attr(el, "title") ?? "").slice(0, 300);
          if (name !== "" && !seen.has(address)) {
            seen.add(address);
            found.push({ name, address });
          }
        }
      }
      for (const child of childElements(el)) collect(child);
    };
    collect(root);
    if (found.length > MAX_LINKS) {
      linksCut = { count: found.length - MAX_LINKS, unit: "links" };
      links = found.slice(0, MAX_LINKS);
    } else {
      links = found;
    }
  }

  // ---- Find ----

  let matches: string[] = [];
  let findCut: ExtractionCut | undefined;
  let fullText = textBody;
  let textCut: ExtractionCut | undefined;
  if (fullText.length > MAX_TEXT) {
    textCut = { count: fullText.length - MAX_TEXT, unit: "characters" };
    fullText = fullText.slice(0, MAX_TEXT);
  }

  // ---- List rows: search results, offers and used goods ----

  let list: ExtractedListItem[] = [];
  let listCut: ExtractionCut | undefined;
  if (WANT === "list" && root !== null) {
    const AD_TOKENS = new Set([
      "ad", "ads", "advert", "advertisement", "ad-slot", "adslot", "ad-container", "ad-banner", "adsbygoogle",
      "sponsor", "sponsored", "promo", "promotion", "promoted",
    ]);
    const FILTER_TOKEN = /(?:^|[-_])(?:filter|filters|facet|facets|sort|sorting|breadcrumb|breadcrumbs|pagination|pager|menu|sidebar)(?:$|[-_])/u;
    const ROW_TAGS = new Set(["li", "article", "tr", "div", "section", "a", "dt", "dd", "figure"]);
    const rowAllowed = (el: DocElementLike): boolean => {
      if (isHidden(el)) return false;
      const tag = tagOf(el);
      if (SKIP_TAGS.has(tag)) return false;
      if (tag === "header" || tag === "footer" || tag === "nav" || tag === "aside" || tag === "menu") return false;
      if (tag === "tr") {
        const cells = childElements(el);
        if (cells.length > 0 && cells.every((cell) => tagOf(cell) === "th")) return false;
      }
      const role = (attr(el, "role") ?? "").trim().toLowerCase();
      if (clutterRoles.has(role)) return false;
      const hint = `${attr(el, "id") ?? ""} ${attr(el, "class") ?? ""}`.toLowerCase().trim();
      if (hint !== "") {
        for (const token of hint.split(/\s+/u)) {
          if (token === "") continue;
          if (CLUTTER_TOKENS.has(token) && !AD_TOKENS.has(token)) return false;
          if (FILTER_TOKEN.test(token)) return false;
        }
      }
      return true;
    };
    const shapeOf = (el: DocElementLike): Set<string> => {
      const set = new Set<string>();
      set.add(tagOf(el));
      const visit = (node: DocElementLike, depth: number): void => {
        if (depth > 2) return;
        for (const child of childElements(node)) {
          if (isHidden(child)) continue;
          const tag = tagOf(child);
          if (SKIP_TAGS.has(tag) || tag === "img" || tag === "picture") continue;
          set.add(`${depth}:${tag}`);
          visit(child, depth + 1);
        }
      };
      visit(el, 0);
      return set;
    };
    const similarShape = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => {
      if (a.size === 0 || b.size === 0) return false;
      let common = 0;
      for (const item of a) if (b.has(item)) common += 1;
      return (common * 2) / (a.size + b.size) >= 0.4;
    };
    const urlLike = (value: string): boolean => {
      const trimmed = value.trim();
      if (trimmed === "") return true;
      if (/^(?:https?:\/\/|www\.)/iu.test(trimmed)) return true;
      return /^[a-z0-9-]+(?:\.[a-z0-9-]+)+\s*[›>»]/iu.test(trimmed);
    };
    const hasHeadingIn = (el: DocElementLike): boolean => {
      let found = false;
      const visit = (node: DocElementLike, depth: number): void => {
        if (found || depth > 6) return;
        for (const child of childElements(node)) {
          if (isHidden(child) || SKIP_TAGS.has(tagOf(child))) continue;
          if (/^h[1-6]$/u.test(tagOf(child))) {
            found = true;
            return;
          }
          visit(child, depth + 1);
        }
      };
      visit(el, 0);
      return found;
    };
    const candidates: { readonly rows: DocElementLike[]; readonly score: number }[] = [];
    const considerParent = (parent: DocElementLike): void => {
      const direct = childElements(parent).filter((child) => rowAllowed(child));
      const groups = new Map<string, DocElementLike[]>();
      for (const child of direct) {
        const tag = tagOf(child);
        if (!ROW_TAGS.has(tag) && !tag.includes("-")) continue;
        const role = (attr(child, "role") ?? "").trim().toLowerCase();
        const key = `${tag}${role === "listitem" ? "#listitem" : ""}`;
        const current = groups.get(key);
        if (current === undefined) groups.set(key, [child]);
        else current.push(child);
      }
      for (const [key, group] of groups) {
        if (group.length < 3) continue;
        const tag = key.split("#")[0] ?? "";
        const semantic = tag === "li" || tag === "article" || tag === "tr" || key.endsWith("#listitem");
        let linked = 0;
        let textTotal = 0;
        let linkTotal = 0;
        for (const row of group) {
          textTotal += visibleText(row, 5_000).length;
          let rowLinks = 0;
          const countLinks = (node: DocElementLike): void => {
            if (isHidden(node) || SKIP_TAGS.has(tagOf(node))) return;
            if (tagOf(node) === "a" && cleanLink(attr(node, "href"), base) !== undefined) rowLinks += 1;
            for (const child of childElements(node)) countLinks(child);
          };
          countLinks(row);
          if (rowLinks > 0) linked += 1;
          linkTotal += rowLinks;
        }
        if (!semantic && linked < Math.max(1, Math.floor(group.length * 0.6))) continue;
        if (tag === "a" && linked < group.length) continue;
        if (textTotal < group.length * 2) continue;
        if (semantic && linked === 0) {
          if (tag !== "tr") {
            const headingRows = group.filter((row) => hasHeadingIn(row)).length;
            if (headingRows * 2 < group.length) continue;
          }
          if (textTotal < 30) continue;
        }
        const shapes = group.map(shapeOf);
        const seed = shapes[0];
        let sameShape = 0;
        if (seed !== undefined) {
          for (const shape of shapes) if (similarShape(seed, shape)) sameShape += 1;
        }
        if (sameShape < 3) continue;
        candidates.push({ rows: group, score: textTotal + linkTotal * 25 + group.length });
      }
    };
    const walkForLists = (el: DocElementLike, depth: number): void => {
      if (depth > 60 || isHidden(el)) return;
      const tag = tagOf(el);
      if (SKIP_TAGS.has(tag)) return;
      if (el !== root && isClutter(el, rootIsBody)) return;
      considerParent(el);
      for (const child of childElements(el)) walkForLists(child, depth + 1);
    };
    walkForLists(root, 0);
    let bestCandidate: { readonly rows: DocElementLike[]; readonly score: number } | undefined;
    for (const candidate of candidates) {
      if (bestCandidate === undefined || candidate.score > bestCandidate.score) bestCandidate = candidate;
    }
    if (bestCandidate !== undefined) {
      const rowsOut: ExtractedListItem[] = [];
      for (const row of bestCandidate.rows) {
        const full = clean(visibleText(row, 10_000));
        const linksIn: { readonly address: string; readonly label: string; readonly aria: string }[] = [];
        const headings: string[] = [];
        const alts: string[] = [];
        const collect = (node: DocElementLike): void => {
          if (isHidden(node)) return;
          const tag = tagOf(node);
          if (SKIP_TAGS.has(tag)) return;
          if (/^h[1-6]$/u.test(tag)) {
            const text = clean(plainText(node));
            if (text !== "") headings.push(text);
          }
          if (tag === "img") {
            const alt = clean(attr(node, "alt") ?? "");
            if (alt !== "") alts.push(alt);
          }
          const role = (attr(node, "role") ?? "").trim().toLowerCase();
          if (tag === "a" || role === "link") {
            const address = cleanLink(attr(node, "href"), base);
            if (address !== undefined) {
              linksIn.push({
                address,
                label: clean(plainText(node)),
                aria: clean(attr(node, "aria-label") ?? attr(node, "title") ?? ""),
              });
            }
          }
          for (const child of childElements(node)) collect(child);
        };
        collect(row);
        const norm = (value: string): string => value.toLowerCase().replace(/\s+/gu, " ").trim();
        let name = "";
        for (const heading of headings) {
          if (!urlLike(heading)) {
            name = heading;
            break;
          }
        }
        if (name === "") {
          let bestLabel = "";
          for (const link of linksIn) {
            if (!urlLike(link.label) && link.label.length > bestLabel.length) bestLabel = link.label;
          }
          if (bestLabel !== "") name = bestLabel;
        }
        if (name === "") {
          for (const link of linksIn) {
            if (link.aria !== "" && !urlLike(link.aria) && link.aria.length > name.length) name = link.aria;
          }
        }
        if (name === "") {
          if (full !== "") name = full.slice(0, 120);
          else if (alts.length > 0) name = alts[0] ?? "";
        }
        name = cleanLimit(name, 200);
        if (name === "") continue;
        const nameNorm = norm(name);
        let mainLink: { readonly address: string; readonly label: string; readonly aria: string } | undefined;
        for (const link of linksIn) {
          const label = norm(link.label);
          if (label === "" || urlLike(link.label)) continue;
          if (label === nameNorm || label.includes(nameNorm) || nameNorm.includes(label)) {
            if (mainLink === undefined || link.label.length > mainLink.label.length) mainLink = link;
          }
        }
        if (mainLink === undefined) {
          for (const link of linksIn) {
            if (!urlLike(link.label) && (mainLink === undefined || link.label.length > mainLink.label.length)) mainLink = link;
          }
        }
        if (mainLink === undefined && linksIn.length > 0) mainLink = linksIn[0];
        const address = mainLink?.address;
        let rest = full;
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
        rest = rest.replace(new RegExp(escaped, "giu"), " ");
        rest = clean(rest).replace(/^[\s|,;:·•\-–—]+/u, "").replace(/[\s|,;:·•\-–—]+$/u, "");
        rest = cleanLimit(rest, MAX_LIST_TEXT);
        const ad = /(?:^|[^a-zäöüß])(?:sponsored|anzeige|gesponsert|advertisement|promoted|ad)(?:[^a-zäöüß]|$)/iu.test(`${full} ${name}`);
        rowsOut.push({
          name,
          ...(address === undefined ? {} : { address }),
          ...(rest === "" ? {} : { text: rest }),
          ...(ad ? { ad: true } : {}),
        });
      }
      if (rowsOut.length >= 3) {
        if (rowsOut.length > MAX_LIST_ITEMS) {
          listCut = { count: rowsOut.length - MAX_LIST_ITEMS, unit: "rows" };
          list = rowsOut.slice(0, MAX_LIST_ITEMS);
        } else {
          list = rowsOut;
        }
      }
    }
  }

  if (WANT === "find") {
    const terms = FIND.split(/[\s,;]+/u).map((term) => term.toLowerCase()).filter((term) => term !== "");
    if (terms.length > 0 && fullText !== "") {
      const found: string[] = [];
      for (const rawLine of fullText.split(/\r?\n/u)) {
        const line = rawLine.replace(/\s+/gu, " ").trim();
        if (line === "") continue;
        const lower = line.toLowerCase();
        let hit = -1;
        let hitLength = 0;
        for (const term of terms) {
          const at = lower.indexOf(term);
          if (at >= 0 && (hit < 0 || at < hit)) {
            hit = at;
            hitLength = term.length;
          }
        }
        if (hit < 0) continue;
        const start = Math.max(0, hit - 160);
        const end = Math.min(line.length, hit + hitLength + 160);
        let snippet = line.slice(start, end).trim();
        if (start > 0) snippet = `… ${snippet}`;
        if (end < line.length) snippet = `${snippet} …`;
        found.push(snippet.slice(0, MAX_SNIPPET));
        if (found.length >= MAX_MATCHES + 1) break;
      }
      if (found.length > MAX_MATCHES) {
        findCut = { count: found.length - MAX_MATCHES, unit: "matches" };
        matches = found.slice(0, MAX_MATCHES);
      } else {
        matches = found;
      }
    }
  }

  const cut =
    WANT === "links"
      ? linksCut
      : WANT === "find"
        ? findCut
        : WANT === "product"
          ? productCut
          : WANT === "list"
            ? (listCut ?? (list.length === 0 ? textCut : undefined))
            : textCut;
  const baseResult = {
    address: displayAddress,
    title,
    ...(site === undefined ? {} : { site }),
    ...(published === undefined ? {} : { published }),
    ...(changed === undefined ? {} : { changed }),
    ...(challenge === undefined ? {} : { challenge }),
    ...(openDialog === undefined ? {} : { dialog: openDialog.label }),
    ...(cut === undefined ? {} : { cut }),
  };
  if (WANT === "product") {
    return { ...baseResult, products, ...(seenPrices === undefined ? {} : { seenPrices }) };
  }
  if (WANT === "links") return { ...baseResult, links };
  if (WANT === "list") return { ...baseResult, list, ...(list.length === 0 ? { text: fullText } : {}) };
  if (WANT === "find") return { ...baseResult, matches };
  return { ...baseResult, text: fullText };
}
