import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BrowserTab, OpenBrowser } from "../../../shared/browsers.js";
import { BrowserCard, nextTabIndex } from "./BrowserDock";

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

function card(shown: OpenBrowser): string {
  return renderToStaticMarkup(createElement(BrowserCard, { browser: shown, large: false, onResize: () => undefined }));
}

function htmlOf(): string {
  return card(browser);
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

describe("the tabs of a browser", () => {
  it("shows each site between the header and the page, with the front one marked and a close button", () => {
    const html = htmlOf();
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Tabs of Browser 1"');
    expect(count(html, 'role="tab"')).toBe(3);
    expect(html).toContain('aria-selected="true"');
    expect(count(html, 'aria-selected="true"')).toBe(1);
    expect(count(html, 'aria-selected="false"')).toBe(2);
    expect(html).toContain('title="shop.example"');
    expect(html).toContain('title="bank.example/login"');
    expect(html).toContain('aria-label="Close shop.example"');
    expect(html).toContain('aria-label="Close bank.example/login"');
    expect(html).toContain("browser-tab-site");
    expect(html.indexOf('role="tablist"')).toBeLessThan(html.indexOf('class="browser-page"'));
  });

  it("has no tab row when there are no tabs", () => {
    expect(card({ id: "browser-2", name: "Browser 2", agentName: "claude-code", slot: 2 })).not.toContain('role="tablist"');
    expect(card({ ...browser, tabs: [] })).not.toContain('role="tablist"');
  });

  it("keeps all eight tabs in one row", () => {
    const eight: readonly BrowserTab[] = Array.from({ length: 8 }, (_, index) => ({
      id: index + 1,
      site: `site-${index + 1}.example`,
      front: index === 7,
    }));
    const html = card({ ...browser, tabs: eight });
    expect(count(html, 'role="tab"')).toBe(8);
    expect(count(html, 'class="browser-tab"')).toBe(8);
    expect(html).toContain('title="site-8.example"');
    expect(html).toContain('aria-label="Close site-8.example"');
    expect(html).toContain('aria-selected="true"');
  });
});

describe("the saved session chip", () => {
  it("shows the session in the header when there is one", () => {
    const html = card({ ...browser, session: "work" });
    expect(html).toContain("Saved session: work");
  });

  it("shows no chip without a saved session", () => {
    expect(htmlOf()).not.toContain("Saved session:");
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

  it("shows a small card without any page area or picture", () => {
    const html = card(own);
    expect(html).toContain("In your Chrome");
    expect(html).toContain("claude-code has control");
    expect(html).toContain("Keep control");
    expect(html).toContain("Close");
    expect(html).toContain('title="Ends it for the agent. A tab you handed over stays open."');
    expect(html).not.toContain('class="browser-page"');
    expect(html).not.toContain("<canvas");
    expect(html).not.toContain("Larger");
    expect(html).not.toContain('role="tablist"');
  });

  it("offers to hand control back while the user keeps it", () => {
    const html = card({ ...own, yours: "kept" });
    expect(html).toContain("You have control, claude-code waits");
    expect(html).toContain("Hand back");
  });

  it("names Edge and Firefox as the user knows them", () => {
    expect(card({ ...own, own: "edge" })).toContain("In your Edge");
    expect(card({ ...own, own: "firefox" })).toContain("In your Firefox");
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
