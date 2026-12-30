import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BrowserTab, OpenBrowser } from "../../../../shared/browsers.js";
import { kindIcon } from "../../deviceKind";
import { Icon } from "../../Icons";
import {
  BrowserTabs,
  browserPanel,
  browserSurface,
  nextTabIndex,
  OwnBrowserBody,
  visibleTabs,
} from "./browserSurface";

const tabs: readonly BrowserTab[] = [
  { id: 1, site: "shop.example", front: false },
  { id: 2, site: "bank.example/login", front: true },
  { id: 3, site: "mail.example", front: false },
];

const browser: OpenBrowser = {
  id: "browser-1",
  name: "Browser 1",
  agentName: "claude-code",
  slot: 1,
  tabs,
};

function tabsHtml(shown: readonly BrowserTab[]): string {
  return renderToStaticMarkup(createElement(BrowserTabs, { id: "browser-1", name: "Browser 1", tabs: shown }));
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

describe("the tabs of a browser", () => {
  it("shows each site in a row, with the front one marked and a close button", () => {
    const html = tabsHtml(tabs);
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Tabs of Browser 1"');
    expect(count(html, 'role="tab"')).toBe(3);
    expect(count(html, 'aria-selected="true"')).toBe(1);
    expect(count(html, 'aria-selected="false"')).toBe(2);
    expect(html).toContain('title="shop.example"');
    expect(html).toContain('title="bank.example/login"');
    expect(html).toContain('aria-label="Close shop.example"');
    expect(html).toContain('aria-label="Close bank.example/login"');
    expect(html).toContain("browser-tab-site");
  });

  it("has no tab row when there are no tabs", () => {
    expect(visibleTabs({})).toEqual([]);
    expect(visibleTabs({ tabs: [] })).toEqual([]);
    expect(visibleTabs(browser)).toEqual(tabs);
  });

  it("keeps all eight tabs in one row", () => {
    const eight: readonly BrowserTab[] = Array.from({ length: 8 }, (_, index) => ({
      id: index + 1,
      site: `site-${index + 1}.example`,
      front: index === 7,
    }));
    const html = tabsHtml(eight);
    expect(count(html, 'role="tab"')).toBe(8);
    expect(count(html, 'class="browser-tab"')).toBe(8);
    expect(html).toContain('title="site-8.example"');
    expect(html).toContain('aria-label="Close site-8.example"');
    expect(count(html, 'aria-selected="true"')).toBe(1);
  });
});

describe("the panel of a browser", () => {
  it("names the panel by the website in front and keeps the browser number in the tooltip", () => {
    const panel = browserPanel(browser, null, () => undefined);
    expect(panel.title).toBe("bank.example/login");
    expect(panel.titleTooltip).toBe("Browser 1 · bank.example/login");
    expect(panel.subtitle).toBeUndefined();
    expect(panel.closing).toBe("Ends it for the agent. A tab you handed over stays open.");
  });

  it("adds the number when two browsers show the same site", () => {
    const other: OpenBrowser = {
      id: "browser-2",
      name: "Browser 2",
      agentName: "claude-code",
      slot: 2,
      tabs: [{ id: 1, site: "bank.example/login", front: true }],
    };
    const panel = browserPanel(browser, null, () => undefined, [browser, other]);
    expect(panel.title).toBe("bank.example/login (1)");
    expect(panel.titleTooltip).toBe("Browser 1 · bank.example/login");
  });

  it("names a browser with one tab by its website and shows no tab row", () => {
    const single: OpenBrowser = {
      id: "browser-1",
      name: "Browser 1",
      agentName: "claude-code",
      slot: 1,
      site: "wikipedia.org",
      tabs: [{ id: 1, site: "wikipedia.org", front: true }],
    };
    expect(visibleTabs(single)).toEqual([]);
    const panel = browserPanel(single, null, () => undefined);
    expect(panel.title).toBe("wikipedia.org");
    expect(panel.titleTooltip).toBe("Browser 1 · wikipedia.org");
  });

  it("shows the site without www. in the panel title and keeps the full name in the tooltip", () => {
    const withWww: OpenBrowser = {
      ...browser,
      site: "www.idealo.de",
      tabs: [{ id: 1, site: "www.idealo.de", front: true }],
    };
    const panel = browserPanel(withWww, null, () => undefined);
    expect(panel.title).toBe("idealo.de");
    expect(panel.titleTooltip).toBe("Browser 1 · www.idealo.de");
  });

  it("uses the one browser icon, not an external link icon", () => {
    const panel = browserPanel(browser, null, () => undefined);
    expect(renderToStaticMarkup(panel.icon)).toBe(
      renderToStaticMarkup(createElement(Icon, { name: kindIcon("browser"), size: "sm" })),
    );
  });

  it("shows a saved session as a chip", () => {
    const panel = browserPanel({ ...browser, session: "work" }, null, () => undefined);
    expect(panel.chips).toEqual([{ id: "session", text: "Saved session: work" }]);
  });

  it("shows no chip without a saved session", () => {
    expect(browserPanel(browser, null, () => undefined).chips).toBeUndefined();
  });

  it("lets the frame keep control or hand the browser back", () => {
    const active = browserPanel(browser, null, () => undefined);
    expect(active.control.by).toBe("agent");
    expect(active.control.agentsAllowed).toBe(true);
    expect(active.control.agent).toEqual({ name: "claude-code", slot: 1 });
    expect(typeof active.control.onAgentsAllowed).toBe("function");

    const kept = browserPanel({ ...browser, yours: "kept" }, null, () => undefined);
    expect(kept.control.by).toBe("you");
    expect(kept.control.agentsAllowed).toBe(false);
  });

  it("takes the size the canvas asks for", () => {
    expect(browserSurface.kinds).toEqual(["browser", "own-browser"]);
    expect(browserSurface.saved).toBe(false);
    const browserRef = { id: "browser-1#browser", deviceKey: "browser-1", kind: "browser" as const, title: "Browser 1", subtitle: "" };
    const ownRef = { ...browserRef, id: "browser-2#browser", kind: "own-browser" as const };
    expect(browserSurface.size(browserRef)).toEqual({ w: 3, h: 2 });
    expect(browserSurface.size(ownRef)).toEqual({ w: 2, h: 1 });
    expect(browserSurface.contentAspect?.(browserRef)).toBeCloseTo(1.6, 2);
    expect(browserSurface.contentAspect?.(ownRef)).toBeUndefined();
  });
});

describe("a tab in the user's own browser", () => {
  const own: OpenBrowser = {
    id: "browser-1",
    name: "Browser 1",
    agentName: "claude-code",
    slot: 1,
    own: "chrome",
    tabs,
  };

  it("says in the body that the tab is in the user's own browser and is seen there", () => {
    const html = renderToStaticMarkup(createElement(OwnBrowserBody, { kind: "chrome" }));
    expect(html).toContain("This tab is in your own Chrome and is seen there.");
    expect(html).not.toContain("<canvas");
    expect(html).not.toContain('role="tablist"');
  });

  it("names Edge and Firefox as the user knows them", () => {
    expect(renderToStaticMarkup(createElement(OwnBrowserBody, { kind: "edge" }))).toContain("your own Edge");
    expect(renderToStaticMarkup(createElement(OwnBrowserBody, { kind: "firefox" }))).toContain("your own Firefox");
  });

  it("shows the browser's name in the panel subtitle", () => {
    expect(browserPanel(own, null, () => undefined).subtitle).toBe("In your Chrome");
  });

  it("offers to hand control back while the user keeps it", () => {
    const panel = browserPanel({ ...own, yours: "kept" }, null, () => undefined);
    expect(panel.control.by).toBe("you");
    expect(panel.control.agentsAllowed).toBe(false);
  });
});

describe("moving between tabs with the keyboard", () => {
  it("moves to the next and previous tab and wraps at both ends", () => {
    expect(nextTabIndex("ArrowRight", 0, 8)).toBe(1);
    expect(nextTabIndex("ArrowRight", 7, 8)).toBe(0);
    expect(nextTabIndex("ArrowLeft", 0, 8)).toBe(7);
    expect(nextTabIndex("ArrowLeft", 3, 8)).toBe(2);
    expect(nextTabIndex("Home", 5, 8)).toBe(0);
    expect(nextTabIndex("End", 0, 8)).toBe(7);
  });

  it("ignores other keys and an empty row", () => {
    expect(nextTabIndex("Enter", 0, 3)).toBeUndefined();
    expect(nextTabIndex("a", 0, 3)).toBeUndefined();
    expect(nextTabIndex("ArrowRight", 0, 0)).toBeUndefined();
  });
});
