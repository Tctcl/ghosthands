import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractPage } from "./extract.js";
import { parseHtml } from "./test/html.js";
import type { DocLike, ExtractOptions, ExtractedPage } from "./types.js";

const fixture = (name: string): string => readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");
const extract = (
  name: string,
  what: NonNullable<ExtractOptions["what"]>,
  find?: string,
  address = "https://example.test/page?secret=query#part",
  status?: number,
): ExtractedPage => {
  const doc = parseHtml(fixture(name));
  return extractPage(doc, { what, address, ...(find === undefined ? {} : { find }), ...(status === undefined ? {} : { status }) });
};

describe("extractPage", () => {
  it("turns an article into short markdown without menus, banners, ads or private form data", () => {
    const page = extract("article.html", "text");
    expect(page.title).toBe("A careful guide to lamps");
    expect(page.site).toBe("example.test");
    expect(page.address).toBe("https://example.test/page?secret=…");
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
    expect(page.text).toContain("lamp guide");
    expect(page.text).not.toContain("](");
    for (const bad of ["Home", "Cookies", "Accept all", "Buy cheap lamps", "Related stories", "Copyright", "HIDDEN-TOKEN-VALUE", "TEXTAREA-SECRET-VALUE", "secret@example.test", "HIDDEN-ATTR-SECRET", "ARIA-HIDDEN-SECRET", "STYLE-HIDDEN-SECRET", "SCRIPT-SECRET"]) {
      expect(page.text).not.toContain(bad);
    }
  });

  it("keeps form labels and prices, and leaves out only the fields and their values", () => {
    const page = extract("shop-de.html", "text", undefined, "https://shop.test/lampe");
    expect(page.text).toContain("Halo Schreibtischlampe");
    expect(page.text).toContain("49,95€");
    expect(page.text).toContain("In den Warenkorb");
    for (const secret of ["HIDDEN-PRODUCT-ID", "TEXTAREA-PRIVATE", "EDITABLE-PRIVATE", "Diese Seite nutzt Cookies", "Impressum"]) {
      expect(page.text).not.toContain(secret);
    }
  });

  it("returns named links in the main part with the queries the links need", () => {
    const page = extract("results.html", "links", undefined, "https://search.test/results?q=lamps&utm_source=here");
    expect(page.address).toBe("https://search.test/results?q=lamps");
    expect(page.links?.map((link) => `${link.name} -> ${link.address}`)).toEqual([
      "Halo Desk Lamp -> https://search.test/product/1?ref=search",
      "Pocket Lamp -> https://search.test/product/2?ref=search",
      "Blue Lamp -> https://shop.example.test/product/3?color=blue",
    ]);
    expect(JSON.stringify(page)).not.toContain("About");
    expect(JSON.stringify(page)).not.toContain("Next page");
    expect(JSON.stringify(page)).not.toContain("Advert");
  });

  it("keeps useful query values and redacts tracking and secret-looking ones", () => {
    const page = extract("article.html", "text", undefined, "https://example.test/page?id=123&token=really-a-secret&utm_source=x&long=a1b2c3d4e5f6g7h8i9j0k1l2#frag");
    expect(page.address).toBe("https://example.test/page?id=123&token=…&long=…");
    expect(page.address).not.toContain("really-a-secret");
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

  it("shows the main product first and marks up to five similar-items products as others", () => {
    const page = extract("similar.html", "product");
    expect(page.products?.[0]).toMatchObject({ name: "Halo Desk Lamp", price: "49.95" });
    expect(page.products?.[0]?.other).toBeUndefined();
    const others = page.products?.filter((product) => product.other === true) ?? [];
    expect(others).toHaveLength(5);
    expect(others.every((product) => product.name !== "Halo Desk Lamp")).toBe(true);
    expect(others.some((product) => product.name === "Camping Lamp")).toBe(false);
  });

  it("doesn't take measurements for prices, and leaves out edit links and other languages", () => {
    const html = `<html><head><title>Phone</title></head><body><main><h1>Phone</h1>
      <ul><li class="interlanguage-link"><a href="https://de.example.test/phone">Phone – German</a></li></ul>
      <h2>Camera <span class="mw-editsection">[<a href="/edit?section=1">edit</a>]</span></h2>
      <p>The wide camera has 10.80 MP and a pixel size of 1.25 μm.</p><p>49.95</p><p>A <a href="/case">case</a> costs $12.</p></main></body></html>`;
    const read = (what: "text" | "product" | "links"): ExtractedPage => extractPage(parseHtml(html), { what, address: "https://example.test/phone" });
    expect(read("text").text).not.toMatch(/edit|German/u);
    expect(read("links").links).toEqual([{ name: "case", address: "https://example.test/case" }]);
    expect(read("product").seenPrices).toContain("49.95");
    const units = extractPage(parseHtml("<html><body><main><h1>Phone</h1><p>It has 10.80 MP and 1.25 μm pixels.</p></main></body></html>"), { what: "product", address: "https://example.test/phone" });
    expect(units.seenPrices).toBeUndefined();
  });

  it("shows visible price lines for a product page without structured data and never fills the fields", () => {
    const page = extract("shop-de.html", "product", undefined, "https://shop.test/lampe");
    expect(page.products).toEqual([{}]);
    expect(page.seenPrices?.length).toBeGreaterThan(0);
    expect(page.seenPrices?.length).toBeLessThanOrEqual(5);
    expect(page.seenPrices?.join(" ")).toContain("49,95€");
    const used = extract("used-goods.html", "product");
    expect(used.products).toEqual([{}]);
    expect(used.seenPrices?.length).toBeLessThanOrEqual(5);
    expect(used.seenPrices?.join(" ")).toContain("€");
  });

  it("marks every product field as missing when the page has no product data", () => {
    const page = extract("article.html", "product");
    expect(page.products).toEqual([{}]);
  });

  it("keeps report content inside wrapper classes that look like clutter, and drops mostly-link blocks", () => {
    const page = extract("test-report.html", "text", undefined, "https://report.test/");
    expect(page.text).toContain("# Test report");
    expect(page.text).toContain("| Rendering | 98 | Fast |");
    expect(page.text).toContain("## Recommended");
    expect(page.text).toContain("Recommended settings keep memory below the limit");
    expect(page.text).not.toContain("Cookie banner should go away");
    expect(page.text).not.toContain("Advertisement should go away");
    expect(page.text).not.toContain("More results");
    const links = extract("test-report.html", "links", undefined, "https://report.test/");
    expect(links.links?.some((link) => link.name === "More results")).toBe(false);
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

  it("names captchas, sign-in walls and blocks, and keeps the text that is there", () => {
    const captcha = extract("captcha.html", "text");
    expect(captcha.challenge).toMatchObject({ kind: "captcha" });
    expect(captcha.text).toContain("Verify you are human");
    expect(extract("signin.html", "text").challenge).toMatchObject({ kind: "sign-in" });
    expect(extract("blocked.html", "text").challenge).toMatchObject({ kind: "blocked" });
  });

  it("does not call a long article or a review with a header login form a captcha or sign-in wall", () => {
    const article = extract("article-recaptcha.html", "text", undefined, "https://blog.test/a");
    expect(article.challenge).toBeUndefined();
    expect(article.text).toContain("A lamp is a simple object");
    const review = extract("review-login.html", "text", undefined, "https://reviews.test/");
    expect(review.challenge).toBeUndefined();
    expect(review.text).toContain("The Halo lamp is stable on a desk");
    const forum = extract("forum.html", "text", undefined, "https://forum.test/thread");
    expect(forum.challenge).toBeUndefined();
    expect(forum.text).toContain("temporarily unavailable");
  });

  it("uses a known HTTP status for a block or sign-in wall even with content on the page", () => {
    const blocked = extract("article-recaptcha.html", "text", undefined, "https://blog.test/a", 403);
    expect(blocked.challenge).toMatchObject({ kind: "blocked" });
    expect(blocked.text).toContain("A lamp is a simple object");
    const signIn = extract("article-recaptcha.html", "text", undefined, "https://blog.test/a", 401);
    expect(signIn.challenge).toMatchObject({ kind: "sign-in" });
  });

  it("is self-contained and works when serialized into a page", () => {
    const doc: DocLike = parseHtml(fixture("article.html"));
    const run = new Function("document", "options", `return (${extractPage.toString()})(document, options);`) as (document: DocLike, options: ExtractOptions) => ExtractedPage;
    const page = run(doc, { what: "text", address: "https://example.test/page" });
    expect(page.text).toContain("# How to choose a lamp");
    expect(page.published).toBe("2026-01-15T09:30:00Z");
  });
});
