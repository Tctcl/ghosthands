import type { OpenBrowser } from "../../shared/browsers.js";

/** The website in front of a browser, if it has one. */
export function browserSite(browser: Pick<OpenBrowser, "site" | "tabs">): string | undefined {
  const tabs = browser.tabs ?? [];
  const front = tabs.find((tab) => tab.front) ?? tabs[0];
  const site = browser.site ?? front?.site;
  return site === undefined || site === "" || site === "empty page" ? undefined : site;
}

/** The number a browser is known by, such as "1" from "Browser 1". */
export function browserNumber(browser: Pick<OpenBrowser, "name">): string {
  const match = /^Browser\s+(.+)$/i.exec(browser.name.trim());
  return match?.[1] ?? browser.name;
}

/** A website name without "www.", as the dock and panel title show it. */
export function shortSiteName(site: string): string {
  return site.replace(/^www\./i, "");
}

export interface BrowserLabel {
  /** What the dock, the header and the activity list call it: the site, or "Empty browser". */
  readonly display: string;
  /** The tooltip keeps the browser number, and the full site when it has one. */
  readonly tooltip: string;
  readonly site: string | undefined;
}

/** A browser is known by its website; the number only shows when two share a site, or in the tooltip. */
export function browserLabel(
  browser: Pick<OpenBrowser, "name" | "own" | "site" | "tabs">,
  allBrowsers: readonly Pick<OpenBrowser, "name" | "own" | "site" | "tabs">[],
): BrowserLabel {
  const site = browserSite(browser);
  const short = site === undefined ? undefined : shortSiteName(site);
  const base = short ?? (browser.own === undefined ? "Empty browser" : `${browser.own === "edge" ? "Edge" : browser.own === "firefox" ? "Firefox" : "Chrome"} tab`);
  const sameSite =
    short === undefined
      ? false
      : allBrowsers.filter((other) => {
          const otherSite = browserSite(other);
          return otherSite !== undefined && shortSiteName(otherSite) === short;
        }).length > 1;
  const display = sameSite ? `${base} (${browserNumber(browser)})` : base;
  return {
    display,
    tooltip: site === undefined ? browser.name : `${browser.name} · ${site}`,
    site,
  };
}
