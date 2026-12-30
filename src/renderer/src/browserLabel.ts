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

export interface BrowserLabel {
  /** What the dock, the header and the activity list call it: the site, or "Empty browser". */
  readonly display: string;
  /** The tooltip keeps the browser number, and the site when it has one. */
  readonly tooltip: string;
  readonly site: string | undefined;
}

/** A browser is known by its website; the number only shows when two share a site, or in the tooltip. */
export function browserLabel(
  browser: Pick<OpenBrowser, "name" | "own" | "site" | "tabs">,
  allBrowsers: readonly Pick<OpenBrowser, "name" | "own" | "site" | "tabs">[],
): BrowserLabel {
  const site = browserSite(browser);
  const base = site ?? (browser.own === undefined ? "Empty browser" : `${browser.own === "edge" ? "Edge" : browser.own === "firefox" ? "Firefox" : "Chrome"} tab`);
  const sameSite =
    site === undefined
      ? false
      : allBrowsers.filter((other) => browserSite(other) === site).length > 1;
  const display = sameSite ? `${base} (${browserNumber(browser)})` : base;
  return {
    display,
    tooltip: site === undefined ? browser.name : `${browser.name} · ${site}`,
    site,
  };
}
