import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractPage } from "./extract.js";
import { parseHtml } from "./html.js";
import type { DocLike, ExtractOptions, ExtractedPage } from "./types.js";

const fixture = (name: string): string => readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");
const extract = (name: string, what: NonNullable<ExtractOptions["what"]>, find?: string, address = "https://example.test/page?secret=query#part"): ExtractedPage => {
  const doc = parseHtml(fixture(name));
  return extractPage(doc, { what, address, ...(find === undefined ? {} : { find }) });
};

describe("extractPage", () => {
  it("turns an article into short markdown without menus, banners, ads or private form data", () => {
    const page = extract("article.html", "text");
    expect(page.title).toBe("A careful guide to lamps");
    expect(page.site).toBe("example.test");
    expect(page.address).toBe("https://example.test/page");
    expect(page.published).toBe("2026-01-15T09:30:00Z");
    expect(page.changed).toBe("2026-02-02T11:00:00Z");
    expect(page.challenge).toBeUndefined();
    expect(page.text).toContain("# How to choose a lamp");
    expect(page.text).toContain("## What to compare");
    expect(page.text).toContain("- Brightness in lumens");
    expect(page.text).toContain("  - Warm white");
    expect(page.text).toContain("1. Measure the table");
    expect(page.text).toContain("| Room | Lumens |");
    expect(page.text).toContain("| Bedroom | 300 |");
    expect(page.text).toContain("[lamp guide](https://example.test/shop/lamps?ref=guide)");
    for (const bad of ["Home", "Cookies", "Accept all", "Buy cheap lamps", "Related stories", "Copyright", "Newsletter", "Subscribe", "HIDDEN-TOKEN-VALUE", "TEXTAREA-SECRET-VALUE", "secret@example.test", "HIDDEN-ATTR-SECRET", "ARIA-HIDDEN-SECRET", "STYLE-HIDDEN-SECRET", "SCRIPT-SECRET"]) {
      expect(page.text).not.toContain(bad);
    }
  });

  it("returns named links in the main part with the queries the links need", () => {
    const page = extract("results.html", "links", undefined, "https://search.test/results?q=lamps&utm_source=here");
    expect(page.address).toBe("https://search.test/results");
    expect(page.links?.map((link) => `${link.name} -> ${link.address}`)).toEqual([
      "Halo Desk Lamp -> https://search.test/product/1?ref=search",
      "Pocket Lamp -> https://search.test/product/2?ref=search",
      "Blue Lamp -> https://shop.example.test/product/3?color=blue",
    ]);
    expect(JSON.stringify(page)).not.toContain("About");
    expect(JSON.stringify(page)).not.toContain("Next page");
    expect(JSON.stringify(page)).not.toContain("Advert");
  });

  it("finds only the parts around the words", () => {
    const page = extract("article.html", "find", "lumens");
    expect(page.matches?.length).toBeGreaterThanOrEqual(2);
    expect(page.matches?.every((match) => match.toLowerCase().includes("lumens"))).toBe(true);
    expect(page.matches?.join(" ")).toContain("Brightness in lumens");
    expect(page.matches?.join(" ")).not.toContain("Measure the table");
    expect(extract("article.html", "find", "nothingmatchesanywhere").matches).toEqual([]);
  });

  it("reads a JSON-LD product with every field", () => {
    const page = extract("shop.html", "product");
    expect(page.products).toEqual([
      { name: "Halo Desk Lamp", brand: "Glowworks", price: "49.95", currency: "EUR", condition: "new", inStock: true, seller: "Lamp House", rating: "4.6", ratings: "128" },
    ]);
  });

  it("makes one row for each offer", () => {
    const page = extract("offers.html", "product");
    expect(page.products).toEqual([
      { name: "Halo Desk Lamp", brand: "Glowworks", price: "49.95", currency: "EUR", condition: "new", inStock: true, seller: "Lamp House", rating: "4.5", ratings: "20" },
      { name: "Halo Desk Lamp", brand: "Glowworks", price: "31.00", currency: "EUR", condition: "used", inStock: false, seller: "Second Light", rating: "4.5", ratings: "20" },
    ]);
  });

  it("reads microdata and Open Graph products without guessing missing fields", () => {
    expect(extract("microdata.html", "product").products).toEqual([
      { name: "Microdata Lamp", brand: "Micro Maker", price: "12.50", currency: "GBP", condition: "refurbished", inStock: true, seller: "Micro Shop", rating: "4.1", ratings: "9" },
    ]);
    expect(extract("opengraph.html", "product").products).toEqual([
      { name: "Open Graph Lamp", brand: "Graph Brand", price: "22.00", currency: "USD", condition: "new", inStock: false, seller: "Graph Seller", rating: "3.9", ratings: "17" },
    ]);
  });

  it("marks every product field as missing when the page has no product data", () => {
    const page = extract("article.html", "product");
    expect(page.products).toEqual([{}]);
  });

  it("returns nothing readable for a page with only clutter", () => {
    const page = extract("empty.html", "text");
    expect(page.text).toBe("");
    expect(extract("empty.html", "links").links).toEqual([]);
  });

  it("never leaks hidden, form, script or template data from a hostile page", () => {
    const page = extract("hostile.html", "text");
    const all = JSON.stringify(page);
    expect(all).toContain("Visible paragraph");
    expect(all).toContain("The visible end survives");
    for (const secret of ["SCRIPT-INJECTION-SECRET", "STYLE-SECRET", "Navigation secret", "TEXTAREA-SECRET-HOSTILE", "HIDDEN-INPUT-SECRET", "PASSWORD-SECRET", "OPTION-SECRET", "HIDDEN-SECRET", "ARIA-SECRET", "VISIBILITY-SECRET", "OPACITY-SECRET", "EDITABLE-SECRET", "TEMPLATE-SECRET", "NOSCRIPT-SECRET", "SVG-SECRET", "IFRAME-SECRET", "HACKED"]) {
      expect(all).not.toContain(secret);
    }
  });

  it("names captchas, sign-in walls and blocks, and returns no content for them", () => {
    expect(extract("captcha.html", "text").challenge).toMatchObject({ kind: "captcha" });
    expect(extract("signin.html", "text").challenge).toMatchObject({ kind: "sign-in" });
    expect(extract("blocked.html", "text").challenge).toMatchObject({ kind: "blocked" });
    expect(extract("captcha.html", "text").text).toBeUndefined();
  });

  it("is self-contained and works when serialized into a page", () => {
    const doc: DocLike = parseHtml(fixture("article.html"));
    const run = new Function("document", "options", `return (${extractPage.toString()})(document, options);`) as (document: DocLike, options: ExtractOptions) => ExtractedPage;
    const page = run(doc, { what: "text", address: "https://example.test/page" });
    expect(page.text).toContain("# How to choose a lamp");
    expect(page.published).toBe("2026-01-15T09:30:00Z");
  });
});
