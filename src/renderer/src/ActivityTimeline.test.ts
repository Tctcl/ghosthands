import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ActivityEntry } from "../../shared/agents.js";
import { ActivityTimeline } from "./ActivityTimeline";

function entry(overrides: Partial<ActivityEntry>): ActivityEntry {
  return {
    time: "2026-12-21T09:41:00.000Z",
    agentName: "claude-code",
    slot: 1,
    actor: "agent",
    serial: "R5CW1234",
    deviceName: "Pixel 7 Pro",
    tool: "tap",
    summary: "tapped at 1, 2",
    ok: true,
    ...overrides,
  };
}

function render(entries: readonly ActivityEntry[]): string {
  return renderToStaticMarkup(
    createElement(ActivityTimeline, {
      activity: entries,
      helpers: [],
      appNames: {},
      view: "full",
      onView: () => undefined,
    }),
  );
}

describe("the activity list", () => {
  it("speaks browser steps in plain words, keeps the full address in the tooltip and uses the kind's icon", () => {
    const html = render([
      entry({
        serial: "browser-1",
        deviceName: "Browser 1",
        tool: "browser_act",
        summary: "goto https://example.com",
      }),
    ]);
    expect(html).toContain("Open example.com");
    expect(html).not.toContain("Goto https://example.com");
    expect(html).toContain('title="https://example.com"');
    expect(html).toContain("is-browser");
    expect(html).not.toContain("is-phone");
  });

  it("names a browser by its website in the activity list when the current name is known", () => {
    const entryWithBrowser = entry({ serial: "browser-1", deviceName: "wikipedia.org" });
    const html = render([entryWithBrowser]);
    expect(html).toContain("wikipedia.org");
    expect(html).not.toContain(">Browser 1<");
  });

  it("names a program by its canvas name in the activity list, also after it closed", () => {
    const entryWithApp = entry({ serial: "app-1", deviceName: "notepad", tool: "desktop_act", summary: "click button Add" });
    const html = render([entryWithApp]);
    expect(html).toContain(">notepad<");
    expect(html).not.toContain(">app-1<");
  });

  it("keeps the website each entry was made on when later entries are on another site", () => {
    const html = render([
      entry({ serial: "browser-1", deviceName: "bing.com", tool: "browser_act", summary: "goto https://bing.com/search", time: "2026-12-21T09:41:06.000Z" }),
      entry({ serial: "browser-1", deviceName: "idealo.de", tool: "browser_act", summary: "goto https://idealo.de", time: "2026-12-21T09:41:04.000Z" }),
    ]);
    expect(html).toContain(">bing.com<");
    expect(html).toContain(">idealo.de<");
    expect(html).toContain("Open bing.com/search");
  });

  it("groups several page reads into one row with short sites and full addresses in the tooltip", () => {
    const html = render([
      entry({ serial: "browser-1", deviceName: "Browser 1", tool: "browser_act", summary: "read https://www.example.com/a", time: "2026-12-21T09:41:05.000Z" }),
      entry({ serial: "browser-1", deviceName: "Browser 1", tool: "browser_act", summary: "read https://other.example.org/b", time: "2026-12-21T09:41:04.000Z" }),
    ]);
    expect(html).toContain("Read 2 pages");
    expect(html).toContain("example.com/a, other.example.org/b");
    expect(html).not.toContain("Read https://");
    expect(html).toContain("https://www.example.com/a");
    expect(html).toContain("aria-expanded=\"false\"");
  });

  it("uses the app icon and keeps phone look icons", () => {
    const html = render([
      entry({ serial: "desktop", deviceName: "notepad.exe", tool: "desktop_act", summary: "click button Add" }),
      entry({ summary: "tapped at 10, 20" }),
    ]);
    expect(html).toContain("is-app");
    expect(html).toContain("is-phone");
    expect(html).toContain("Click the button Add");
  });
});
