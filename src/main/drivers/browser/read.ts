import { z } from "zod";
import { extractPage } from "../../../shared/extract/extract.js";
import type { ExtractOptions, ExtractedPage, ReadPage } from "../../../shared/extract/types.js";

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
      }),
    )
    .optional(),
  links: z.array(z.object({ name: z.string(), address: z.string() })).optional(),
  matches: z.array(z.string()).optional(),
  cut: z
    .object({
      count: z.number().int().nonnegative(),
      unit: z.enum(["characters", "links", "offers", "matches"]),
    })
    .optional(),
});

/** The function is self-contained, so its source can run in the page's isolated world. */
export function extractionExpression(options: ExtractOptions): string {
  const safe: ExtractOptions = {
    what: options.what ?? "text",
    address: options.address,
    ...(options.find === undefined ? {} : { find: options.find }),
  };
  return `(() => { const __ghosthandsExtract = ${extractPage.toString()}; return __ghosthandsExtract(document, ${JSON.stringify(safe)}); })()`;
}

export function parseExtracted(value: unknown): ExtractedPage {
  return extractionResultSchema.parse(value);
}

/** True as soon as the main content is there, without waiting for slow ads or the end of the response. */
export const READY_EXPRESSION = `(() => {
  const textOf = (node) => {
    try {
      const value = node && (typeof node.innerText === "string" ? node.innerText : node.textContent);
      return String(value || "").replace(/\\s+/g, " ").trim();
    } catch {
      return "";
    }
  };
  const body = document.body;
  const readyState = document.readyState;
  const address = String(document.location.href);
  const title = String(document.title || "");
  if (!body) return { ready: false, state: readyState, address, title };
  const main = document.querySelector("main, article, [role=main]");
  const mainText = main ? textOf(main) : "";
  const text = textOf(body);
  const loadingLike = /^(?:loading|please wait|just a moment|redirecting|one moment|checking your browser)\\b/i.test(text);
  const mainLoading = /^(?:loading|please wait|just a moment|redirecting|one moment)\\b/i.test(mainText);
  const ready =
    (main !== null && mainText.length > 0 && !mainLoading) ||
    (text.length >= 15 && !loadingLike) ||
    (readyState === "complete" && !loadingLike);
  return { ready, state: readyState, address, title };
})()`;

export interface ReadyState {
  readonly ready: boolean;
  readonly state: string;
  readonly address: string;
  readonly title: string;
}

export const readyStateSchema = z.object({ ready: z.boolean(), state: z.string(), address: z.string(), title: z.string() });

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
