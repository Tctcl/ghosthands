import { z } from "zod";
import { extractPage } from "../../../shared/extract/extract.js";
import type { ExtractOptions, ExtractedPage, ReadPage, ReadWhat } from "../../../shared/extract/types.js";

export const extractionResultSchema = z.object({
  address: z.string(),
  title: z.string(),
  site: z.string().optional(),
  published: z.string().optional(),
  changed: z.string().optional(),
  challenge: z.object({ kind: z.enum(["captcha", "sign-in", "blocked"]), reason: z.string() }).optional(),
  text: z.string().optional(),
  products: z
    .array(
      z.object({
        name: z.string().optional(),
        brand: z.string().optional(),
        price: z.string().optional(),
        currency: z.string().optional(),
        condition: z.string().optional(),
        inStock: z.boolean().optional(),
        seller: z.string().optional(),
        rating: z.string().optional(),
        ratings: z.string().optional(),
        other: z.boolean().optional(),
      }),
    )
    .optional(),
  dialog: z.string().optional(),
  seenPrices: z.array(z.string()).optional(),
  links: z.array(z.object({ name: z.string(), address: z.string() })).optional(),
  list: z
    .array(
      z.object({
        name: z.string(),
        address: z.string().optional(),
        text: z.string().optional(),
        ad: z.boolean().optional(),
      }),
    )
    .optional(),
  matches: z.array(z.string()).optional(),
  cut: z
    .object({
      count: z.number().int().nonnegative(),
      unit: z.enum(["characters", "links", "rows", "offers", "matches"]),
    })
    .optional(),
});

/**
 * Builds the expression evaluated in the page's isolated world. The tiny __name shim keeps a
 * function serialized from a bundled build working even when the bundler added name helpers.
 */
export function extractionExpressionFor(source: string, options: ExtractOptions): string {
  const safe: ExtractOptions = {
    what: options.what ?? "text",
    address: options.address,
    ...(options.find === undefined ? {} : { find: options.find }),
    ...(options.status === undefined ? {} : { status: options.status }),
  };
  return `(() => {
    const __name = (target) => target;
    const __ghosthandsExtract = (${source});
    return __ghosthandsExtract(document, ${JSON.stringify(safe)});
  })()`;
}

/** The function is self-contained, so its source can run in the page's isolated world. */
export function extractionExpression(options: ExtractOptions): string {
  return extractionExpressionFor(extractPage.toString(), options);
}

export function parseExtracted(value: unknown): ExtractedPage {
  return extractionResultSchema.parse(value);
}

/** What the page says about its own readiness and main text, without waiting for ads or pictures. */
export function readyExpression(what: ReadWhat | undefined): string {
  const wantProduct = what === "product";
  const wantCount = what === "list" || what === "links" || what === "product";
  const countLinksOnly = what === "links";
  return `(() => {
    const skip = new Set(["script", "style", "noscript", "template", "header", "footer", "nav", "aside"]);
    const readNode = (node, shell) => {
      try {
        if (node.nodeType === 3) return node.textContent || "";
        if (node.nodeType !== 1) return "";
        const tag = (node.tagName || "").toLowerCase();
        if (skip.has(tag) && (shell || tag === "script" || tag === "style" || tag === "noscript" || tag === "template")) return "";
        if (tag === "input" || tag === "textarea" || tag === "select" || tag === "option") return "";
        if (node.getAttribute && (node.getAttribute("hidden") !== null || (node.getAttribute("aria-hidden") || "").toLowerCase() === "true")) return "";
        let out = "";
        for (const child of node.childNodes || []) out += readNode(child, shell);
        return out;
      } catch {
        return "";
      }
    };
    const body = document.body;
    const main = document.querySelector("main, article, [role=main]");
    let text;
    if (main !== null) {
      const rawMain = String(main.textContent || "");
      text = rawMain.length < 400 ? rawMain.replace(/\\s+/g, " ").trim() : rawMain;
    } else {
      const raw = body ? readNode(body, true) : "";
      text = raw.replace(/\\s+/g, " ").trim();
    }
    const loadingLike = text.length < 80 && /^(?:loading|please wait|just a moment|redirecting|one moment|checking your browser)\\b/i.test(text);
    const quiet = main !== null && typeof globalThis.ghosthandsChangedAt === "number" ? performance.now() - globalThis.ghosthandsChangedAt : -1;
    let count = 0;
    if (${wantCount ? "true" : "false"}) {
      try {
        const root = document.body || document.documentElement;
        if (root !== null && root !== undefined) {
          const links = root.querySelectorAll("a[href]").length;
          if (${countLinksOnly ? "true" : "false"}) count = links;
          else {
            const items = root.querySelectorAll("li, article, [role=listitem], tr, [itemprop=price], [itemprop=offers], [itemtype*='Product' i]").length;
            count = links + items;
          }
        }
      } catch {
        count = 0;
      }
    }
    let product = false;
    if (${wantProduct ? "true" : "false"}) {
      try {
        for (const script of document.querySelectorAll("script")) {
          const type = (script.getAttribute("type") || "").toLowerCase();
          if (!type.includes("ld+json")) continue;
          const content = script.textContent || "";
          if (/"@type"\\s*:\\s*(?:\\[[^\\]]*)?["']?(?:[^"']*[\\/:#])?(?:Product|ProductGroup|IndividualProduct)["']?/i.test(content)) {
            product = true;
            break;
          }
        }
        if (!product && (document.querySelector('[itemtype*="Product" i]') || document.querySelector('meta[property="product:price:amount"]') || document.querySelector('meta[property="og:type"][content="product" i]'))) product = true;
      } catch {
        product = false;
      }
    }
    return {
      state: document.readyState,
      amount: text.length,
      loadingLike,
      product,
      quiet,
      count,
      address: String(document.location.href),
      title: String(document.title || ""),
    };
  })()`;
}

export const readyStateSchema = z.object({
  state: z.string(),
  amount: z.number().nonnegative(),
  loadingLike: z.boolean(),
  product: z.boolean(),
  quiet: z.number(),
  count: z.number().nonnegative(),
  address: z.string(),
  title: z.string(),
});
export type ReadyState = z.infer<typeof readyStateSchema>;

/** A page that is ready but has no readable text, list or product data yet may still be forwarding. */
export function readNeedsRetry(extracted: ExtractedPage, what: ReadWhat | undefined): boolean {
  if (extracted.challenge !== undefined) return false;
  const wanted = what ?? "text";
  if (wanted === "list") return (extracted.list?.length ?? 0) === 0;
  if (wanted === "links") return (extracted.links?.length ?? 0) === 0;
  if (wanted === "product") {
    const hasFields = (extracted.products ?? []).some((row) =>
      Object.entries(row).some(([key, value]) => key !== "other" && value !== undefined && value !== ""),
    );
    return !hasFields && (extracted.seenPrices?.length ?? 0) === 0;
  }
  // No match is an answer. Only a page without a title is likely to still forward.
  if (wanted === "find") return (extracted.matches?.length ?? 0) === 0 && (extracted.title ?? "").trim() === "";
  return (extracted.text ?? "").trim() === "";
}

/** Makes a ReadPage from an extraction result, or a failed page from an error. */
export function pageFromExtraction(extracted: ExtractedPage, what: ExtractOptions["what"], readAt: string, requested?: string): ReadPage {
  return {
    ...extracted,
    readAt,
    what: what ?? "text",
    ...(requested === undefined ? {} : { requested }),
  };
}

export function failedPage(requested: string | undefined, readAt: string, error: string, what: ExtractOptions["what"] = "text"): ReadPage {
  return {
    ...(requested === undefined ? {} : { requested }),
    readAt,
    what: what ?? "text",
    error,
  };
}
