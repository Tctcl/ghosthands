import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Sidebar } from "./Sidebar";
import { sessionRailItems } from "./sessionRail";

const device = {
  serial: "R5CW1234",
  state: "device" as const,
  model: "Pixel_7_Pro",
};

const sessions = sessionRailItems(
  [{ id: "browser-1", name: "Browser 1", agentName: "claude-code", slot: 1 }],
  [{ id: "app-1", name: "notepad.exe", title: "Notes", agentName: "anna", slot: 2 }],
);

function render(): string {
  return renderToStaticMarkup(
    createElement(Sidebar, {
      result: { ok: true as const, devices: [device] },
      devices: [device],
      looks: {},
      rooms: [],
      sessions,
      isScreenOpen: () => false,
      selectedSerial: "browser-1",
      onOpenWorkspace: () => undefined,
      onOpenScreen: async () => undefined,
      onOpenSession: () => undefined,
      currentPage: "canvas",
      activityOpen: true,
      helperCount: 0,
      helpersWaiting: 0,
      onToggleActivity: () => undefined,
      agentOpen: false,
      agentState: "idle",
      onOpenMacros: () => undefined,
      onToggleAgent: () => undefined,
      onOpenConnect: () => undefined,
      onOpenDevicesSettings: () => undefined,
      keysFor: () => "",
      onOpenSettings: () => undefined,
    }),
  );
}

describe("the left dock", () => {
  it("shows open browsers and apps beside the phones with their own icons and states", () => {
    const html = render();
    expect(html).toContain("Browser 1");
    expect(html).toContain("notepad.exe");
    expect(html).toContain("Pixel 7 Pro");
    expect(html).toContain("data-kind=\"browser\"");
    expect(html).toContain("data-kind=\"app\"");
    expect(html).toContain("rail-state");
    expect(html).toContain("is-current");
  });
});
