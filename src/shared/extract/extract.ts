import type {
  DocElementLike,
  DocLike,
  DocNodeLike,
  ExtractOptions,
  ExtractedLink,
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
  const WANT: ReadWhat = options.what === "product" || options.what === "links" || options.what === "find" ? options.what : "text";
  const FIND = typeof options.find === "string" ? options.find.trim() : "";
  const SOURCE_ADDRESS = typeof options.address === "string" ? options.address.slice(0, 4_000) : "";
  const MAX_TEXT = 100_000;
  const MAX_LINKS = 500;
  const MAX_PRODUCTS = 100;
  const MAX_MATCHES = 50;
  const MAX_SNIPPET = 500;

  const clean = (value: unknown): string =>
    typeof value === "string" || typeof value === "number" ? String(value).replace(/\s+/gu, " ").trim() : "";
  const cleanLimit = (value: unknown, limit: number): string => clean(value).slice(0, limit);

  const tagOf = (el: DocElementLike): string => String(el.tagName || "").toLowerCase();
  const attr = (el: DocElementLike, name: string): string | undefined => {
    const value = el.getAttribute(name);
    return value === null || value === undefined ? undefined : String(value);
  };
  const hasAttr = (el: DocElementLike, name: string): boolean => attr(el, name) !== undefined;
  const isElement = (node: DocNodeLike | null | undefined): node is DocElementLike => {
    if (node === null || node === undefined || node.nodeType !== 1) return false;
    const candidate = node as Partial<DocElementLike>;
    return typeof candidate.tagName === "string" && typeof candidate.getAttribute === "function" && candidate.childNodes !== undefined;
  };
  const childNodes = (el: DocElementLike): readonly DocNodeLike[] => {
    const nodes = el.childNodes;
    if (nodes === undefined || nodes === null) return [];
    const out: DocNodeLike[] = [];
    for (let index = 0; index < nodes.length; index += 1) {
      const node = nodes[index];
      if (node !== undefined) out.push(node);
    }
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
      const children = childElements(el);
      for (let index = children.length - 1; index >= 0; index -= 1) {
        const child = children[index];
        if (child !== undefined) stack.push(child);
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

  const cleanPageAddress = (address: string): string => {
    if (address === "") return "";
    try {
      const url = new URL(address);
      if (url.protocol !== "http:" && url.protocol !== "https:") return address.split("#")[0]?.slice(0, 500) ?? "";
      return `${url.protocol}//${url.host}${url.pathname}`.slice(0, 500);
    } catch {
      return address.split("#")[0]?.slice(0, 500) ?? "";
    }
  };

  const TRACKING = new Set(["fbclid", "gclid", "mc_cid", "mc_eid", "igshid", "yclid", "msclkid"]);
  const cleanLink = (href: string | undefined, base: string): string | undefined => {
    const url = resolveUrl(href, base);
    if (url === undefined) return undefined;
    url.username = "";
    url.password = "";
    url.hash = "";
    const names: string[] = [];
    url.searchParams.forEach((_value, name) => names.push(name));
    for (const name of names) if (name.toLowerCase().startsWith("utm_") || TRACKING.has(name.toLowerCase())) url.searchParams.delete(name);
    return url.href.slice(0, 2_000);
  };

  const siteOf = (address: string): string | undefined => {
    try {
      const url = new URL(address);
      return url.protocol === "http:" || url.protocol === "https:" ? url.host : undefined;
    } catch {
      return undefined;
    }
  };

  const elements = allElements(document);
  let base = SOURCE_ADDRESS;
  const baseEl = elements.find((el) => tagOf(el) === "base" && attr(el, "href") !== undefined);
  if (baseEl !== undefined) {
    const href = cleanLink(attr(baseEl, "href"), SOURCE_ADDRESS) ?? attr(baseEl, "href");
    if (href !== undefined && href !== "") {
      try {
        new URL(href, SOURCE_ADDRESS);
        base = new URL(href, SOURCE_ADDRESS).href;
      } catch {
        // Keep the document's address as the base.
      }
    }
  }
  const displayAddress = cleanPageAddress(SOURCE_ADDRESS);
  const site = siteOf(SOURCE_ADDRESS);
  const title = cleanLimit(document.title, 300);

  // ---- Clutter, hidden content and main content ----

  const SKIP_TAGS = new Set([
    "script", "style", "noscript", "template", "svg", "canvas", "iframe", "frame", "object", "embed",
    "input", "textarea", "select", "option", "optgroup", "button", "form", "fieldset", "legend",
    "nav", "aside", "menu", "dialog", "head", "meta", "link", "title", "base", "source", "track",
  ]);
  const INLINE_TAGS = new Set([
    "a", "abbr", "b", "bdi", "bdo", "cite", "code", "data", "del", "dfn", "em", "i", "ins", "kbd", "mark",
    "q", "rp", "rt", "ruby", "s", "samp", "small", "span", "strong", "sub", "sup", "time", "u", "var", "wbr",
  ]);
  const BLOCK_TAGS = new Set([
    "address", "article", "aside", "blockquote", "body", "center", "dd", "details", "div", "dl", "dt",
    "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header",
    "hr", "html", "li", "main", "nav", "ol", "p", "pre", "section", "summary", "table", "tbody", "td",
    "tfoot", "th", "thead", "tr", "ul",
  ]);

  const styleHidden = (style: string | undefined): boolean => {
    if (style === undefined) return false;
    const flat = style.toLowerCase();
    return /(?:^|;)\s*display\s*:\s*none\b/u.test(flat) ||
      /(?:^|;)\s*visibility\s*:\s*(?:hidden|collapse)\b/u.test(flat) ||
      /(?:^|;)\s*opacity\s*:\s*0(?:\.0+)?\s*(?:!important\s*)?(?:;|$)/u.test(flat);
  };

  const isHidden = (el: DocElementLike): boolean => {
    if (hasAttr(el, "hidden")) return true;
    if (hasAttr(el, "inert")) return true;
    if ((attr(el, "aria-hidden") ?? "").trim().toLowerCase() === "true") return true;
    if ((attr(el, "aria-modal") ?? "").trim().toLowerCase() === "true") return true;
    if (styleHidden(attr(el, "style"))) return true;
    const editable = attr(el, "contenteditable");
    if (editable !== undefined && editable.trim().toLowerCase() !== "false") return true;
    return false;
  };

  const clutterPattern = /(?:^|[-_\s])(?:advert|advertisement|advertising|adslot|ad-slot|ads?|sponsor|sponsored|promo|promoted)(?:[-_\s]|$)|cookie|consent|gdpr|onetrust|newsletter|subscribe|social|sharing|breadcrumb|pagination|pager|sidebar|related|recommend|modal|popup|overlay|lightbox|ghosthands/iu;
  const clutterRoles = new Set(["navigation", "banner", "contentinfo", "complementary", "search", "menu", "menubar", "dialog", "alertdialog", "toolbar"]);

  const isClutter = (el: DocElementLike, rootIsBody: boolean): boolean => {
    const tag = tagOf(el);
    if (SKIP_TAGS.has(tag)) return true;
    if (tag === "footer") return true;
    if (tag === "header" && rootIsBody) return true;
    const role = (attr(el, "role") ?? "").trim().toLowerCase();
    if (clutterRoles.has(role)) return true;
    const hint = `${attr(el, "id") ?? ""} ${attr(el, "class") ?? ""}`;
    if (hint.trim() !== "" && clutterPattern.test(hint)) return true;
    return false;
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
      for (const child of childNodes(node)) {
        if (out.length >= limit) return;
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
      const tag = tagOf(node);
      if (SKIP_TAGS.has(tag)) return;
      for (const child of childNodes(node)) {
        if (child.nodeType === 3) out += (child.textContent ?? "").replace(/\s+/gu, " ");
        else if (isElement(child)) walk(child);
      }
    };
    walk(el);
    return out.replace(/\s+/gu, " ").trim();
  };

  const pickRoot = (): { readonly root: DocElementLike | null; readonly rootIsBody: boolean } => {
    const body = document.body ?? null;
    const candidates = elements.filter((el) => {
      const tag = tagOf(el);
      const role = (attr(el, "role") ?? "").trim().toLowerCase();
      return tag === "main" || tag === "article" || role === "main";
    });
    let best: DocElementLike | undefined;
    let bestLength = -1;
    for (const candidate of candidates) {
      if (isHidden(candidate)) continue;
      const length = visibleText(candidate, 5_000).length;
      if (length > bestLength) {
        best = candidate;
        bestLength = length;
      }
    }
    if (best !== undefined && (bestLength > 0 || body === null)) return { root: best, rootIsBody: false };
    if (body !== null) return { root: body, rootIsBody: true };
    return { root: document.documentElement, rootIsBody: false };
  };

  // ---- Dates ----

  const meta = new Map<string, string>();
  for (const el of elements) {
    if (tagOf(el) !== "meta") continue;
    const key = (attr(el, "property") ?? attr(el, "name") ?? attr(el, "itemprop") ?? "").trim().toLowerCase();
    const content = attr(el, "content");
    if (key !== "" && content !== undefined && !meta.has(key)) meta.set(key, content.trim());
  }

  const jsonValues: unknown[] = [];
  for (const el of elements) {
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

  const microDate = (name: string): string | undefined => {
    for (const el of elements) {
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
    for (const el of elements) {
      if (tagOf(el) !== "time" || !hasAttr(el, "pubdate")) continue;
      published = normalizeDate(attr(el, "datetime") ?? plainText(el));
      if (published !== undefined) break;
    }
  }

  // ---- Challenges: name them, never work around them ----

  const bodyEl = document.body ?? document.documentElement;
  const bodyText = bodyEl === null ? "" : visibleText(bodyEl, 30_000);
  const shortBody = bodyText.slice(0, 3_000);
  const titleLower = title.toLowerCase();
  const bodyLower = shortBody.toLowerCase();
  const attrHints = elements.map((el) => {
    const hint = `${attr(el, "id") ?? ""} ${attr(el, "class") ?? ""} ${attr(el, "name") ?? ""} ${attr(el, "src") ?? ""} ${attr(el, "action") ?? ""}`;
    return hint.toLowerCase();
  });
  const passwordField = elements.some((el) => tagOf(el) === "input" && (attr(el, "type") ?? "").toLowerCase() === "password");
  let challenge: { readonly kind: "captcha" | "sign-in" | "blocked"; readonly reason: string } | undefined;
  const captchaMark = attrHints.some((hint) => /g-recaptcha|h-captcha|cf-turnstile|recaptcha|geetest|funcaptcha|arkoselabs|captcha/iu.test(hint));
  const captchaWords = /captcha|are you a robot|i am not a robot|i'm not a robot|verify you are (?:a )?human|complete the security check|security check|just a moment|checking your browser/iu;
  if (captchaMark || captchaWords.test(titleLower) || (shortBody.length < 2_500 && captchaWords.test(bodyLower))) {
    challenge = {
      kind: "captcha",
      reason: "The page shows a captcha or bot check. It was not worked around.",
    };
  }
  if (challenge === undefined) {
    const signInTitle = /\b(?:sign in|log in|login|anmelden|sign-in|log-in)\b/iu.test(titleLower);
    const signInWords = /\b(?:sign in to continue|log in to continue|sign in to view|log in to view|please sign in|please log in|you must be signed in|you must sign in|sign in to your account|log in to your account|session (?:has )?expired)\b/iu;
    if (signInWords.test(titleLower) || signInWords.test(bodyLower) || (passwordField && shortBody.length < 1_500 && (signInTitle || /\b(?:sign in|log in|login|password)\b/iu.test(bodyLower)))) {
      challenge = {
        kind: "sign-in",
        reason: "The page asks you to sign in. It was not worked around.",
      };
    }
  }
  if (challenge === undefined) {
    const blockWords = /\b(?:access denied|403 forbidden|request blocked|you have been blocked|you are blocked|blocked by|too many requests|429 too many|bot detection|ddos-guard|ddos protection|attention required|service unavailable|temporarily unavailable)\b/iu;
    if (blockWords.test(titleLower) || (shortBody.length < 2_000 && blockWords.test(bodyLower))) {
      challenge = {
        kind: "blocked",
        reason: "The site blocked this request. It was not worked around.",
      };
    }
  }
  if (challenge !== undefined) {
    return {
      address: displayAddress,
      title,
      ...(site === undefined ? {} : { site }),
      ...(published === undefined ? {} : { published }),
      ...(changed === undefined ? {} : { changed }),
      challenge,
    };
  }

  // ---- Structured product data ----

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
  });

  const jsonProducts: ExtractedProduct[] = [];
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
      jsonProducts.push(productRecord({ name, brand, price, currency, condition, inStock, seller, rating, ratings }));
    }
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

  // Microdata
  const microPropElements = (scope: DocElementLike, wanted: string): DocElementLike[] => {
    const out: DocElementLike[] = [];
    const walk = (parent: DocElementLike, depth: number): void => {
      if (depth > 20) return;
      for (const child of childElements(parent)) {
        if (isHidden(child)) continue;
        const tag = tagOf(child);
        if (["script", "style", "noscript", "template", "svg", "canvas", "iframe", "object", "embed", "textarea", "select", "option", "button", "form"].includes(tag)) continue;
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
  const microProducts: ExtractedProduct[] = [];
  for (const scope of elements) {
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
    const globalCondition = globalConditionEl === undefined ? undefined : conditionName(globalConditionEl === undefined ? undefined : microValue(globalConditionEl));
    const offerEls = microPropElements(scope, "offers");
    const offers = offerEls.length === 0 ? [undefined] : offerEls;
    for (const offerEl of offers) {
      if (offerEl === undefined) {
        const priceEl = microPropElements(scope, "price")[0];
        const currencyEl = microPropElements(scope, "priceCurrency")[0];
        const availabilityEl = microPropElements(scope, "availability")[0];
        const sellerEl = microPropElements(scope, "seller")[0] ?? microPropElements(scope, "offeredBy")[0];
        microProducts.push(productRecord({
          ...(name === undefined ? {} : { name }),
          ...(brand === undefined ? {} : { brand }),
          ...(priceEl === undefined ? {} : { price: microValue(priceEl) }),
          ...(currencyEl === undefined ? {} : { currency: microValue(currencyEl) }),
          ...(globalCondition === undefined ? {} : { condition: globalCondition }),
          ...(availabilityEl === undefined ? {} : { inStock: stockState(microValue(availabilityEl)) }),
          ...(sellerEl === undefined ? {} : { seller: microValue(sellerEl) }),
          ...(rating === undefined ? {} : { rating }),
          ...(ratings === undefined ? {} : { ratings }),
        }));
        continue;
      }
      if (hasAttr(offerEl, "itemscope") === false) {
        // The property might be a plain meta or link. Treat the product scope as the offer.
        const priceEl = microPropElements(scope, "price")[0];
        const currencyEl = microPropElements(scope, "priceCurrency")[0];
        const availabilityEl = microPropElements(scope, "availability")[0];
        const sellerEl = microPropElements(scope, "seller")[0] ?? microPropElements(scope, "offeredBy")[0];
        const conditionEl = microPropElements(scope, "itemCondition")[0];
        microProducts.push(productRecord({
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
      microProducts.push(productRecord({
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
  }

  // Open Graph product tags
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
  const ogProducts: ExtractedProduct[] = [];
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
    ogProducts.push(productRecord({
      ...(ogName === undefined ? {} : { name: ogName }),
      ...(ogBrand === undefined ? {} : { brand: ogBrand }),
      ...(ogPrice === undefined ? {} : { price: ogPrice }),
      ...(ogCurrency === undefined ? {} : { currency: ogCurrency }),
      ...(conditionName(ogCondition) === undefined ? {} : { condition: conditionName(ogCondition) }),
      ...(stockState(ogAvailability) === undefined ? {} : { inStock: stockState(ogAvailability) }),
      ...(ogSeller === undefined ? {} : { seller: ogSeller }),
      ...(ogRating === undefined ? {} : { rating: ogRating }),
      ...(ogRatings === undefined ? {} : { ratings: ogRatings }),
    }));
  }

  const summaries: ExtractedProduct[][] = [];
  if (jsonProducts.length > 0) summaries.push(jsonProducts);
  if (microProducts.length > 0) summaries.push(microProducts);
  if (ogProducts.length > 0) summaries.push(ogProducts);
  let products: ExtractedProduct[] = summaries[0]?.slice() ?? [productRecord({})];
  if (summaries.length > 1) {
    const fallback = summaries.slice(1).flat();
    const fill = (row: ExtractedProduct, key: keyof ExtractedProduct): string | boolean | undefined => {
      const own = row[key];
      if (own !== undefined) return own;
      if (summaries[0]?.length === 1) {
        for (const other of fallback) if (other[key] !== undefined) return other[key];
      }
      return undefined;
    };
    products = products.map((row) => productRecord({
      ...(fill(row, "name") === undefined ? {} : { name: String(fill(row, "name")) }),
      ...(fill(row, "brand") === undefined ? {} : { brand: String(fill(row, "brand")) }),
      ...(fill(row, "price") === undefined ? {} : { price: String(fill(row, "price")) }),
      ...(fill(row, "currency") === undefined ? {} : { currency: String(fill(row, "currency")) }),
      ...(fill(row, "condition") === undefined ? {} : { condition: String(fill(row, "condition")) }),
      ...(typeof fill(row, "inStock") === "boolean" ? { inStock: fill(row, "inStock") === true } : {}),
      ...(fill(row, "seller") === undefined ? {} : { seller: String(fill(row, "seller")) }),
      ...(fill(row, "rating") === undefined ? {} : { rating: String(fill(row, "rating")) }),
      ...(fill(row, "ratings") === undefined ? {} : { ratings: String(fill(row, "ratings")) }),
    }));
  }

  // ---- Main text as Markdown ----

  const escapeLinkText = (text: string): string => text.replaceAll("[", "\\[").replaceAll("]", "\\]");
  const renderInlineNode = (el: DocElementLike): string => {
    if (isHidden(el)) return "";
    const tag = tagOf(el);
    if (SKIP_TAGS.has(tag)) return "";
    if (tag === "br") return " ";
    if (tag === "img") return "";
    if (tag === "a") {
      const inner = renderInlineChildren(el);
      const text = clean(inner);
      const href = cleanLink(attr(el, "href"), base);
      if (text !== "" && href !== undefined) return `[${escapeLinkText(text)}](${href})`;
      return inner;
    }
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
    for (const child of childNodes(el)) {
      if (child.nodeType === 3) {
        const text = child.textContent ?? "";
        out += text.replace(/\s+/gu, " ");
      } else if (isElement(child)) {
        out += renderInlineNode(child);
      }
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
          if (BLOCK_TAGS.has(childTag) && childTag !== "p") text += ` ${clean(renderInlineChildren(child))} `;
          else if (childTag === "p") text += ` ${clean(renderInlineChildren(child))} `;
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
        // Unknown custom elements are treated as inline containers.
        para += renderInlineNode(node);
        return;
      }
      flush();
      for (const child of childNodes(node)) {
        if (child.nodeType === 3) para += (child.textContent ?? "").replace(/\s+/gu, " ");
        else if (isElement(child)) walk(child);
      }
      flush();
    };
    flush();
    for (const child of childNodes(root)) {
      if (child.nodeType === 3) para += (child.textContent ?? "").replace(/\s+/gu, " ");
      else if (isElement(child)) walk(child);
    }
    flush();
    return blocks;
  };

  let textBody = "";
  let links: ExtractedLink[] = [];
  let matches: string[] = [];
  let cut: ExtractionCut | undefined;

  if (WANT === "product") {
    const limited = products.slice(0, MAX_PRODUCTS);
    if (products.length > MAX_PRODUCTS) cut = { count: products.length - MAX_PRODUCTS, unit: "offers" };
    products = limited;
  } else if (WANT === "links") {
    const { root, rootIsBody } = pickRoot();
    if (root !== null) {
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
        cut = { count: found.length - MAX_LINKS, unit: "links" };
        links = found.slice(0, MAX_LINKS);
      } else {
        links = found;
      }
    }
  } else {
    const { root, rootIsBody } = pickRoot();
    const blocks = root === null ? [] : renderBlocks(root, rootIsBody);
    textBody = blocks.join("\n\n");
    if (textBody.length > MAX_TEXT) {
      cut = { count: textBody.length - MAX_TEXT, unit: "characters" };
      textBody = textBody.slice(0, MAX_TEXT);
    }
    if (WANT === "find") {
      const terms = FIND.split(/[\s,;]+/u).map((term) => term.toLowerCase()).filter((term) => term !== "");
      if (terms.length > 0 && textBody !== "") {
        const found: string[] = [];
        for (const rawLine of textBody.split(/\r?\n/u)) {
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
          cut = { count: found.length - MAX_MATCHES, unit: "matches" };
          matches = found.slice(0, MAX_MATCHES);
        } else {
          matches = found;
        }
      }
    }
  }

  const baseResult = {
    address: displayAddress,
    title,
    ...(site === undefined ? {} : { site }),
    ...(published === undefined ? {} : { published }),
    ...(changed === undefined ? {} : { changed }),
    ...(cut === undefined ? {} : { cut }),
  };
  if (WANT === "product") return { ...baseResult, products };
  if (WANT === "links") return { ...baseResult, links };
  if (WANT === "find") return { ...baseResult, matches };
  return { ...baseResult, text: textBody };
}
