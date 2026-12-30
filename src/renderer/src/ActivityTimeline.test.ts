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

function render(
  entries: readonly ActivityEntry[],
  labelFor?: (serial: string) => string | undefined,
): string {
  return renderToStaticMarkup(
    createElement(ActivityTimeline, {
      activity: entries,
      helpers: [],
      appNames: {},
      view: "full",
      onView: () => undefined,
      ...(labelFor === undefined ? {} : { labelFor }),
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
    const entryWithBrowser = entry({ serial: "browser-1", deviceName: "Browser 1" });
    const html = render([entryWithBrowser], (serial) => (serial === "browser-1" ? "wikipedia.org" : undefined));
    expect(html).toContain("wikipedia.org");
    expect(html).not.toContain(">Browser 1<");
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
