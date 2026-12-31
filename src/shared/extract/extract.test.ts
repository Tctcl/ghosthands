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

  it("takes offers that are buttons without a link, and not a few magazine links", () => {
    const offers = Array.from({ length: 5 }, (_, index) => `<div><div role="button"><span>Similar</span><div>Desk lamp number ${index}</div><p>Dimmable, warm light</p><div>from ${index + 1}9,00 €</div></div></div>`).join("");
    const magazine = ["Gifts for everyone", "Things for students", "Better light at home"].map((name, index) => `<li><a href="/topics/${index}">${name}</a></li>`).join("");
    const list = extractPage(parseHtml(`<html><head><title>lamps</title></head><body><main><div>${offers}</div><ul>${magazine}</ul></main></body></html>`), { what: "list", address: "https://shop.test/?q=lamp" }).list;
    expect(list?.map((row) => row.name)).toEqual([0, 1, 2, 3, 4].map((index) => `Desk lamp number ${index}`));
    expect(list?.[0]?.text).toContain("19,00 €");
  });

  it("keeps the price of a row with a long description", () => {
    const rows = [1, 2, 3].map((index) => `<li><a href="/p/${index}">Desk lamp ${index}</a><p>${"Dimmable with warm light and a long cable. ".repeat(20)}</p><span>ab</span> <b>${index}49,00 €</b></li>`).join("");
    const list = extractPage(parseHtml(`<html><head><title>lamps</title></head><body><main><ul>${rows}</ul></main></body></html>`), { what: "list", address: "https://shop.test/" }).list;
    expect(list?.map((row) => row.text?.includes("49,00 €"))).toEqual([true, true, true]);
  });

  it("takes the shops of a product page and not its sections", () => {
    const shops = [1, 2, 3, 4, 5].map((index) => `<div><a href="https://shop${index}.test/lamp">Lamp shop number ${index}</a> <b>${index}9,00 €</b> <span>in stock</span></div>`).join("");
    const body = `<section><h2>5 offers</h2><div>${shops}</div></section><section><h2>Properties</h2><p>Warm light</p><a href="/a">More</a></section><section><h2>Documents</h2><p>Manual</p><a href="/b">Manual</a></section><section><h2>Links</h2><p>Maker</p><a href="/c">Maker</a></section>`;
    const list = extractPage(parseHtml(`<html><head><title>lamp</title></head><body><main>${body}</main></body></html>`), { what: "list", address: "https://prices.test/lamp" }).list;
    expect(list?.map((row) => row.name)).toEqual([1, 2, 3, 4, 5].map((index) => `Lamp shop number ${index}`));
  });

  it("takes the shops and not a few more similar products, and names them after the shop", () => {
    const shops = ["Lampenhaus", "Lichtladen", "Leuchtenwelt", "Hellmacher"].map((shop, index) => `<div><b>${index + 1}9,00 €</b> <a href="/go/${index}">zum Angebot</a> <a href="/shop/${index}">${shop}</a> <a href="/rating/${index}">${index}061 Bewertungen</a> <span>In stock, sent within one or two working days, pay by card or in advance, free delivery from 50 euros</span></div>`).join("");
    const similar = [1, 2, 3, 4, 5, 6].map((index) => `<li><a href="/p/${index}">Other lamp ${index}</a> <b>9,00 €</b></li>`).join("");
    const body = `<div><div><span>Price</span><span>Shop</span></div>${shops}</div><ul>${similar}</ul>`;
    const list = extractPage(parseHtml(`<html><head><title>lamp</title></head><body><main>${body}</main></body></html>`), { what: "list", address: "https://prices.test/lamp" }).list;
    expect(list?.map((row) => row.name)).toEqual(["Lampenhaus", "Lichtladen", "Leuchtenwelt", "Hellmacher"]);
  });

  it("takes the results and not a longer row of advertisements", () => {
    const ads = Array.from({ length: 9 }, (_, index) => `<li><a href="https://shop.test/a${index}">Lamp number ${index} with a long name</a> <span>Sponsored</span> <b>${index}9,00 €</b> free shipping</li>`).join("");
    const results = Array.from({ length: 5 }, (_, index) => `<li><h2><a href="https://test${index}.example/lamps">Lamp test ${index}</a></h2><p>We measured lamps.</p></li>`).join("");
    const read = (body: string): ExtractedPage => extractPage(parseHtml(`<html><head><title>lamps</title></head><body><main>${body}</main></body></html>`), { what: "list", address: "https://search.test/?q=lamps" });
    expect(read(`<ul>${ads}</ul><ol>${results}</ol>`).list?.map((row) => row.name)).toEqual([0, 1, 2, 3, 4].map((index) => `Lamp test ${index}`));
    expect(read(`<ul>${ads}</ul>`).list).toHaveLength(9);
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

  it("reads search results as list rows with addresses, prices, ad marks and one address per page", () => {
    const page = extract("search-ads.html", "list", undefined, "https://search.test/results?q=lamps&utm_source=here");
    expect(page.list).toHaveLength(6);
    const first = page.list?.[0];
    expect(first?.name).toBe("Halo Desk Lamp");
    expect(first?.address).toBe("https://search.test/offer/1?ref=list");
    expect(first?.text).toContain("Warm light");
    expect(first?.text).toContain("€49.95");
    expect(first?.text).not.toContain("Halo Desk Lamp");
    expect(first?.ad).toBeUndefined();
    const anzeige = page.list?.[1];
    expect(anzeige?.name).toBe("Glow Lamp Pro");
    expect(anzeige?.ad).toBe(true);
    expect(anzeige?.address).toBe("https://ads.example.test/click?ad=1");
    expect(anzeige?.text).toContain("Anzeige");
    expect(anzeige?.text).toContain("€79.00");
    const pocket = page.list?.[2];
    expect(pocket?.name).toBe("Pocket Lamp");
    expect(pocket?.address).toBe("https://search.test/offer/2");
    expect(pocket?.text).toContain("€19.90");
    expect(page.list?.[3]?.ad).toBe(true);
    expect(page.list?.[3]?.name).toBe("Bright Desk Lamp");
    const blue = page.list?.[4];
    expect(blue?.name).toBe("Blue Lamp");
    expect(blue?.name).not.toContain("PICTURE-ALT-NOT-NAME");
    expect(blue?.address).toBe("https://search.test/offer/4");
    expect(page.list?.[5]?.address).toBe("https://search.test/offer/5?ref=list");
  });

  it("reads marketplace offers with new, used, auction, shipping, place and rows without a link", () => {
    const page = extract("marketplace.html", "list");
    expect(page.list).toHaveLength(5);
    expect(page.list?.map((row) => row.name)).toEqual(["Halo Desk Lamp", "Pocket Lamp", "Floor Lamp", "Camping Lamp", "Pendant Lamp"]);
    expect(page.list?.[0]).toMatchObject({ address: "https://example.test/item/1" });
    expect(page.list?.[0]?.text).toContain("New");
    expect(page.list?.[0]?.text).toContain("€49.95");
    expect(page.list?.[0]?.text).toContain("Free shipping");
    expect(page.list?.[1]?.text).toContain("Used, very good");
    expect(page.list?.[1]?.text).toContain("€4.99 shipping");
    expect(page.list?.[2]?.text).toContain("Auction");
    expect(page.list?.[2]?.text).toContain("Shipping €6.00");
    expect(page.list?.[4]).toMatchObject({ name: "Pendant Lamp" });
    expect(page.list?.[4]?.address).toBeUndefined();
    expect(page.list?.[4]?.text).toContain("North Shop");
  });

  it("reads classifieds with place and date, a price comparison and a test ranking", () => {
    const classifieds = extract("classifieds.html", "list");
    expect(classifieds.list?.map((row) => row.name)).toEqual(["Reading Lamp", "Desk Lamp", "Wall Lamp", "Floor Lamp"]);
    expect(classifieds.list?.[0]?.text).toContain("München");
    expect(classifieds.list?.[0]?.text).toContain("Today 14:20");
    expect(classifieds.list?.[0]?.text).toContain("€18.00");
    expect(classifieds.list?.[0]?.address).toBe("https://example.test/ad/101");

    const compare = extract("price-compare.html", "list", undefined, "https://compare.test/");
    expect(compare.list).toHaveLength(4);
    expect(compare.list?.[0]?.name).toBe("Halo Schreibtischlampe");
    expect(compare.list?.[0]?.text).toContain("ab 99,95 €");
    expect(compare.list?.[0]?.text).toContain("12 Angebote");
    expect(compare.list?.[0]?.text).toContain("Versand ab 4,95 €");

    const ranking = extract("ranking.html", "list");
    expect(ranking.published).toBe("2026-11-18T10:00:00Z");
    expect(ranking.list?.map((row) => row.name)).toEqual(["Halo Desk Lamp", "Pocket Lamp", "Blue Lamp", "Nord Floor Lamp"]);
    expect(ranking.list?.[0]?.text).toContain("9.2/10");
    expect(ranking.list?.[0]?.text).toContain("Measured 312 lux");
    expect(ranking.list?.[0]?.address).toBe("https://example.test/reviews/halo");
  });

  it("reads the page behind a consent dialog, names the dialog and keeps CSS-hidden text hidden", () => {
    const page = extract("consent.html", "text", undefined, "https://compare.test/");
    expect(page.dialog).toBe("cookies");
    expect(page.text).toContain("Halo Schreibtischlampe ab 99,95 €");
    expect(page.text).toContain("Weitere Angebote");
    for (const secret of ["Wir verwenden Cookies", "Alle akzeptieren", "Ablehnen", "INLINE-CSS-SECRET", "CLASS-CSS-SECRET"]) {
      expect(page.text).not.toContain(secret);
    }
    const list = extract("consent.html", "list", undefined, "https://compare.test/");
    expect(list.dialog).toBe("cookies");
    expect(list.list?.map((row) => row.name)).toEqual(["Halo Schreibtischlampe", "Pocket Lampe", "Stehlampe Nord"]);
    expect(list.list?.[0]?.text).toContain("ab 99,95 €");
  });

  it("uses a dialog heading when it is not a cookie dialog and only bypasses aria-hidden when it hides most of the page", () => {
    const region = extractPage(
      parseHtml(
        `<body><div id="page"><main><p>Visible page text that is long enough to dominate the page.</p></main></div>
        <div role="dialog"><h2>Choose your region</h2><p>Pick a country to see prices.</p><button>Continue</button></div>
        <script>document.getElementById("page").setAttribute("aria-hidden","true")</script></body>`,
      ),
      { what: "text", address: "https://shop.test/" },
    );
    expect(region.dialog).toBeUndefined();
    const heading = extractPage(
      parseHtml(
        `<body><div id="page" aria-hidden="true"><main><p>Visible page text that is long enough to dominate the page.</p></main></div>
        <div role="dialog"><h2>Choose your region</h2><p>Pick a country to see prices.</p><button>Continue</button></div></body>`,
      ),
      { what: "text", address: "https://shop.test/" },
    );
    expect(heading.dialog).toBe("Choose your region");
    expect(heading.text).toContain("Visible page text");
    const shown = extractPage(
      parseHtml(
        `<body><main><p>Most of the page is visible here, and this paragraph is long enough to stay above four fifths of the text.</p></main>
        <aside aria-hidden="true">Small hidden note.</aside>
        <div role="dialog"><h2>Notice</h2><p>Small dialog.</p></div></body>`,
      ),
      { what: "text", address: "https://shop.test/" },
    );
    expect(shown.dialog).toBeUndefined();
    expect(shown.text).toContain("Most of the page is visible here");
    expect(shown.text).not.toContain("Small hidden note");
  });

  it("keeps the outer offer list over a carousel inside one item and spaces neighbouring parts", () => {
    const page = extract("marketplace-carousel.html", "list");
    expect(page.list?.map((row) => row.name)).toEqual(["Offer One", "Offer Two", "Offer Three", "Offer Four"]);
    expect(page.list?.some((row) => (row.name ?? "").includes("Refurb"))).toBe(false);
    expect(page.list?.some((row) => row.name === "Show all")).toBe(false);
    const first = page.list?.[0];
    expect(first?.address).toBe("https://example.test/offer/1");
    expect(first?.text).toContain("49,95 €");
    expect(first?.text).toContain("4 · 68219 Mannheim · Heute, 10:23");
    expect(first?.text).not.toContain("468219");
    expect(first?.text).toContain("VB · Direkt kaufen · Versand möglich");
    expect(first?.text).not.toContain("VBDirekt");
  });

  it("resolves search forwarders in list rows and links, marks ad forwarders and drops address paths", () => {
    const address = "https://www.bing.com/search?q=earbuds";
    const page = extract("search-forwarders.html", "list", undefined, address);
    expect(page.list?.map((row) => row.name)).toEqual([
      "Bing Earbuds",
      "DuckDuckGo Review",
      "Google Lamp",
      "Google Blue",
      "Sponsored Lamp",
      "RTINGS.com",
    ]);
    expect(page.list?.map((row) => row.address)).toEqual([
      "https://shop.example.test/earbuds/1?ref=test",
      "https://publisher.example.test/review",
      "https://shop.example.test/lamp",
      "https://shop.example.test/lamps?color=blue",
      undefined,
      "https://rtings.example.test/headphones/review",
    ]);
    expect(page.list?.[0]?.text).toContain("PCMag.com");
    expect(page.list?.[0]?.text).not.toContain("pcmag.com ›");
    expect(page.list?.[4]?.ad).toBe(true);
    expect(page.list?.[5]?.text).not.toContain("https://www.rtings.com");
    const links = extract("search-forwarders.html", "links", undefined, address);
    expect(links.links?.map((link) => link.address)).toEqual([
      "https://shop.example.test/earbuds/1?ref=test",
      "https://publisher.example.test/review",
      "https://shop.example.test/lamp",
      "https://shop.example.test/lamps?color=blue",
      "https://rtings.example.test/headphones/review",
    ]);
    expect(links.links?.[0]?.name).toBe("Bing Earbuds");
    expect(links.links?.[4]?.name).toBe("RTINGS.com");
    const text = extract("search-forwarders.html", "text", undefined, address);
    expect(text.text).toContain("PCMag.com");
    expect(text.text).toContain("RTINGS.com");
    expect(text.text).not.toContain("https://www.pcmag.com");
    expect(text.text).not.toContain("https://www.rtings.com");
  });

  it("keeps highlighted words and prices together in text and product lines and spaces parts", () => {
    const html = `<main><p>See <b>Air</b>Pods now. Price <span>49</span><span>,</span><span>95</span><span> €</span>.</p>
      <p><span>4</span><span>68219 Mannheim</span><span>Heute, 10:23</span></p>
      <ul><li><span>4</span><span>68219 Mannheim</span></li></ul></main>`;
    const text = extractPage(parseHtml(html), { what: "text", address: "https://shop.test/" });
    expect(text.text).toContain("**Air**Pods");
    expect(text.text).toContain("49,95 €");
    expect(text.text).toContain("4 68219 Mannheim Heute, 10:23");
    expect(text.text).toContain("- 4 68219 Mannheim");
    expect(text.text).not.toContain("468219");
    const product = extractPage(
      parseHtml(
        `<main><h1><span>Halo</span><span>Lamp</span></h1><div itemscope itemtype="https://schema.org/Product"><span itemprop="name"><span>Halo</span><span>Lamp</span></span><span itemprop="price"><span>49</span><span>,</span><span>95</span><span> €</span></span></div></main>`,
      ),
      { what: "product", address: "https://shop.test/" },
    );
    expect(product.products?.[0]?.name).toBe("Halo Lamp");
    expect(product.products?.[0]?.price).toBe("49,95 €");
  });

  it("leaves out buttons outside the main content from text and list fallback", () => {
    const html = `<body><div class="site-header"><button>Open menu</button></div>
      <main><p>Sorry, we ran into an error displaying these results.</p><button>Try again</button></main></body>`;
    const text = extractPage(parseHtml(html), { what: "text", address: "https://search.test/" });
    expect(text.text).toContain("Sorry, we ran into an error");
    expect(text.text).toContain("Try again");
    expect(text.text).not.toContain("Open menu");
    const list = extractPage(parseHtml(html), { what: "list", address: "https://search.test/" });
    expect(list.list).toEqual([]);
    expect(list.text).not.toContain("Open menu");
    const noMain = extractPage(
      parseHtml(`<body><div id="header"><button>Open menu</button></div><div class="results"><p>No results.</p></div></body>`),
      { what: "text", address: "https://search.test/" },
    );
    expect(noMain.text).toContain("No results.");
    expect(noMain.text).not.toContain("Open menu");
  });

  it("uses the largest content block when results are outside main or after a small article", () => {
    const page = extract("search-outside-main.html", "list", undefined, "https://search.test/");
    expect(page.list?.map((row) => row.name)).toEqual(["Halo Desk Lamp", "Pocket Lamp", "Blue Lamp", "Floor Lamp"]);
    expect(page.list?.[0]?.address).toBe("https://search.test/offer/a");
    expect(page.list?.some((row) => row.name.includes("Advert"))).toBe(false);
    const links = extract("search-outside-main.html", "links", undefined, "https://search.test/");
    expect(links.links?.some((link) => link.name === "Halo Desk Lamp")).toBe(true);
    expect(links.links?.some((link) => link.name === "Advert one")).toBe(false);
  });

  it("gives the visible text instead of a list for an error page, an article or fewer than three items", () => {
    const article = extract("article.html", "list");
    expect(article.list).toEqual([]);
    expect(article.text).toContain("# How to choose a lamp");
    const error = extract("search-error.html", "list", undefined, "https://search.test/");
    expect(error.list).toEqual([]);
    expect(error.text).toContain("Sorry, we ran into an error displaying these results.");
    expect(error.text).toContain("0 results");
    const two = extractPage(parseHtml("<main><h1>Results</h1><ul><li><a href='/a'>One</a> 1 €</li><li><a href='/b'>Two</a> 2 €</li></ul></main>"), {
      what: "list",
      address: "https://search.test/",
    });
    expect(two.list).toEqual([]);
    expect(two.text).toContain("One");
    expect(two.text).toContain("Two");
  });

  it("keeps at most 40 list rows and plans a line of at most 300 characters", () => {
    const rows = Array.from({ length: 45 }, (_, index) => `<li><a href="/item/${index}">Item ${index}</a><p>${"detail ".repeat(60)}</p></li>`).join("");
    const page = extractPage(parseHtml(`<main><ul>${rows}</ul></main>`), { what: "list", address: "https://shop.test/" });
    expect(page.list).toHaveLength(40);
    expect(page.cut).toEqual({ count: 5, unit: "rows" });
    expect(page.list?.[0]?.text?.length).toBeLessThanOrEqual(300);
  });

  it("is self-contained and works when serialized into a page", () => {
    const doc: DocLike = parseHtml(fixture("article.html"));
    const run = new Function("document", "options", `return (${extractPage.toString()})(document, options);`) as (document: DocLike, options: ExtractOptions) => ExtractedPage;
    const page = run(doc, { what: "text", address: "https://example.test/page" });
    expect(page.text).toContain("# How to choose a lamp");
    expect(page.published).toBe("2026-01-15T09:30:00Z");
  });

  it("writes the name of a picture that stands alone in its link, button, table cell or block", () => {
    const html = `<main>
      <a href="/galaxus"><img alt="Galaxus"></a>
      <button aria-label="Search"><svg><title>Search icon</title><path></path></svg></button>
      <table><tr><td><img alt="Shop logo"></td><td>Ships today</td></tr></table>
      <div class="block"><span role="img" aria-label="Trusted seller"></span></div>
    </main>`;
    const page = extractPage(parseHtml(html), { what: "text", address: "https://compare.test/" });
    expect(page.text).toContain("Galaxus");
    expect(page.text).toContain("Search icon");
    expect(page.text).toContain("| Shop logo | Ships today |");
    expect(page.text).toContain("Trusted seller");
    const links = extractPage(parseHtml(html), { what: "links", address: "https://compare.test/" });
    expect(links.links).toEqual([{ name: "Galaxus", address: "https://compare.test/galaxus" }]);
  });

  it("leaves picture names out when the link, button, cell or block also has visible words", () => {
    const html = `<main>
      <a href="/glow"><img alt="ALT-SECRET"> Glow Lamp</a>
      <a href="/wrapped"><span><img alt="WRAPPED-SECRET"></span> Wrapped Lamp</a>
      <button><img alt="BUTTON-SECRET"> Save</button>
      <table><tr><td><img alt="CELL-SECRET"> Pocket</td></tr></table>
      <p><img alt="BLOCK-SECRET"> Floor</p>
    </main>`;
    const text = extractPage(parseHtml(html), { what: "text", address: "https://compare.test/" });
    const links = extractPage(parseHtml(html), { what: "links", address: "https://compare.test/" });
    expect(text.text).toContain("Glow Lamp");
    expect(text.text).toContain("Wrapped Lamp");
    expect(text.text).toContain("Save");
    expect(text.text).toContain("Pocket");
    expect(text.text).toContain("Floor");
    for (const secret of ["ALT-SECRET", "WRAPPED-SECRET", "BUTTON-SECRET", "CELL-SECRET", "BLOCK-SECRET"]) {
      expect(JSON.stringify(text)).not.toContain(secret);
      expect(JSON.stringify(links)).not.toContain(secret);
    }
    expect(links.links?.map((link) => link.name)).toEqual(["Glow Lamp", "Wrapped Lamp"]);
  });

  it("leaves out picture names that are hidden, too long or a file name", () => {
    const html = `<main>
      <div><img alt="HIDDEN-ATTR-SECRET" hidden></div>
      <div><a href="/hidden"><img alt="HIDDEN-ARIA-SECRET" aria-hidden="true"></a></div>
      <div><button><img alt="HIDDEN-STYLE-SECRET" style="display:none"></button></div>
      <div style="display:none"><img alt="HIDDEN-PARENT-SECRET"></div>
      <div><img alt="${"A".repeat(81)}"></div>
      <div><img alt="${"B".repeat(80)}"></div>
      <div><img alt="logo_2x.png"></div>
      <div><img alt="https://cdn.test/images/logo.png"></div>
    </main>`;
    const page = extractPage(parseHtml(html), { what: "text", address: "https://compare.test/" });
    const text = page.text ?? "";
    for (const secret of ["HIDDEN-ATTR-SECRET", "HIDDEN-ARIA-SECRET", "HIDDEN-STYLE-SECRET", "HIDDEN-PARENT-SECRET", "logo_2x.png", "https://cdn.test/images/logo.png"]) {
      expect(text).not.toContain(secret);
    }
    expect(text).not.toContain("A".repeat(81));
    expect(text).toContain("B".repeat(80));
  });

  it("reads offers whose shop is only a logo, names the title and keeps the shops in the text", () => {
    const page = extract("shop-logos.html", "list", undefined, "https://compare.test/lamps");
    expect(page.list?.map((row) => row.name)).toEqual(["Halo Desk Lamp", "Pocket Lamp", "Floor Lamp"]);
    expect(page.list?.[0]?.text).toContain("99,95 €");
    expect(page.list?.[0]?.text).toContain("Galaxus");
    expect(page.list?.[1]?.text).toContain("Leuchtenwelt");
    expect(page.list?.[2]?.text).toContain("Lichtladen");
    expect(page.list?.[0]?.text).not.toContain("Halo Desk Lamp");
  });

  it("keeps list row picture names in reading order, without repeats or a logo as the name", () => {
    const rows = [
      `<li><div class="title">Plain Lamp</div><p>19,00 €</p><a href="/shop/1"><img alt="Galaxus Shop"></a></li>`,
      `<li><div class="title">Second Lamp</div><p>29,00 €</p><a href="/shop/2"><img alt="Leuchtenwelt"></a></li>`,
      `<li><div class="title">Third Lamp</div><p>39,00 €</p><a href="/shop/3"><img alt="Lichtladen"></a></li>`,
    ].join("");
    const list = extractPage(parseHtml(`<main><ul>${rows}</ul></main>`), { what: "list", address: "https://compare.test/" }).list;
    expect(list?.map((row) => row.name)).toEqual(["Plain Lamp", "Second Lamp", "Third Lamp"]);
    expect(list?.[0]?.text).toBe("19,00 € · Galaxus Shop");

    const orderedRows = [1, 2, 3].map((index) =>
      `<li><h3>Lamp ${index}</h3><a href="/a/${index}"><img alt="First ${index}"></a><p>${index}9,00 €</p><a href="/b/${index}"><img alt="Second ${index}"></a></li>`,
    ).join("");
    const ordered = extractPage(parseHtml(`<main><ul>${orderedRows}</ul></main>`), { what: "list", address: "https://compare.test/" }).list;
    expect(ordered?.[0]?.text).toBe("First 1 · 19,00 € · Second 1");

    const repeatRows = [1, 2, 3].map((index) =>
      `<li><h3>Lamp ${index}</h3><p>Warm light · ${index}9,00 €</p><a href="/p/${index}"><img alt="Warm light"></a><a href="/shop/${index}"><img alt="Galaxus"></a></li>`,
    ).join("");
    const repeated = extractPage(parseHtml(`<main><ul>${repeatRows}</ul></main>`), { what: "list", address: "https://compare.test/" }).list;
    expect(repeated?.[0]?.text).toBe("Warm light · 19,00 € · Galaxus");
    expect(repeated?.[0]?.text?.match(/Warm light/gu)).toHaveLength(1);
  });

  it("finds picture names and cuts long list rows with them like other text", () => {
    const html = `<main><p>Shop <a href="/galaxus"><img alt="Galaxus"></a> sells lamps.</p></main>`;
    const found = extractPage(parseHtml(html), { what: "find", find: "Galaxus", address: "https://compare.test/" });
    expect(found.matches?.join(" ")).toContain("Galaxus");
    const rows = [1, 2, 3].map((index) =>
      `<li><a href="/p/${index}">Lamp ${index}</a><a href="/shop/${index}"><img alt="Galaxus"></a><p>${"detail ".repeat(60)}</p></li>`,
    ).join("");
    const list = extractPage(parseHtml(`<main><ul>${rows}</ul></main>`), { what: "list", address: "https://compare.test/" }).list;
    expect(list?.[0]?.text?.length).toBeLessThanOrEqual(300);
    expect(list?.[0]?.text).toContain("Galaxus");
  });
});
