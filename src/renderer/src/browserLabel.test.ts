import { describe, expect, it } from "vitest";
import type { OpenBrowser } from "../../shared/browsers.js";
import { browserLabel, browserNumber, browserSite, shortSiteName } from "./browserLabel";

function browser(name: string, site: string | undefined): Pick<OpenBrowser, "name" | "own" | "site" | "tabs"> {
  return { name, ...(site === undefined ? {} : { site }) };
}

describe("browser names", () => {
  it("uses the website as the name and keeps the browser number for the tooltip", () => {
    const one = browser("Browser 1", "wikipedia.org");
    expect(browserSite({ site: "wikipedia.org" })).toBe("wikipedia.org");
    expect(browserSite({ tabs: [{ id: 1, site: "example.com", front: true }] })).toBe("example.com");
    expect(browserSite({ site: "empty page" })).toBeUndefined();
    expect(browserNumber({ name: "Browser 3" })).toBe("3");
    expect(browserLabel(one, [one])).toEqual({
      display: "wikipedia.org",
      tooltip: "Browser 1 · wikipedia.org",
      site: "wikipedia.org",
    });
  });

  it("adds the number only when two browsers show the same site", () => {
    const first = browser("Browser 1", "wikipedia.org");
    const second = browser("Browser 2", "wikipedia.org");
    const third = browser("Browser 3", "example.com");
    expect(browserLabel(first, [first, second, third]).display).toBe("wikipedia.org (1)");
    expect(browserLabel(second, [first, second, third]).display).toBe("wikipedia.org (2)");
    expect(browserLabel(third, [first, second, third]).display).toBe("example.com");
    expect(browserLabel(third, [first, second, third]).tooltip).toBe("Browser 3 · example.com");
  });

  it("leaves out www. in the dock and panel name but keeps the full site in the tooltip", () => {
    const site = browser("Browser 1", "www.idealo.de");
    expect(shortSiteName("www.idealo.de")).toBe("idealo.de");
    expect(shortSiteName("idealo.de")).toBe("idealo.de");
    expect(browserLabel(site, [site])).toEqual({
      display: "idealo.de",
      tooltip: "Browser 1 · www.idealo.de",
      site: "www.idealo.de",
    });
  });

  it("names an empty browser without its number", () => {
    const empty = browser("Browser 4", undefined);
    expect(browserLabel(empty, [empty])).toMatchObject({ display: "Empty browser", tooltip: "Browser 4" });
    const own = { ...empty, own: "firefox" as const };
    expect(browserLabel(own, [own])).toMatchObject({ display: "Firefox tab", tooltip: "Browser 4" });
  });
});
