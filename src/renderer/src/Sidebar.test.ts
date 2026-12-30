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

function render(
  options: {
    readonly devices?: readonly typeof device[];
    readonly macrosOpen?: boolean;
    readonly macroRecording?: boolean;
    readonly currentPage?: string;
    readonly activityOpen?: boolean;
    readonly agentOpen?: boolean;
    readonly agentState?: "idle" | "working" | "waiting";
  } = {},
): string {
  return renderToStaticMarkup(
    createElement(Sidebar, {
      result: { ok: true as const, devices: [...(options.devices ?? [device])] },
      devices: options.devices ?? [device],
      looks: {},
      rooms: [],
      sessions,
      isScreenOpen: () => false,
      selectedSerial: "browser-1",
      onOpenWorkspace: () => undefined,
      onOpenScreen: async () => undefined,
      onOpenSession: () => undefined,
      currentPage: options.currentPage ?? "canvas",
      macrosOpen: options.macrosOpen ?? false,
      macroRecording: options.macroRecording ?? false,
      activityOpen: options.activityOpen ?? true,
      helperCount: 0,
      helpersWaiting: 0,
      onToggleActivity: () => undefined,
      agentOpen: options.agentOpen ?? false,
      agentState: options.agentState ?? "idle",
      onToggleMacros: () => undefined,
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

  it("puts the panel switches in one tray and Settings below as a page", () => {
    const html = render({ currentPage: "settings" });
    expect(html).toContain('class="rail-tray"');
    expect(html).toContain('aria-label="Panels"');
    expect(html).toContain('aria-label="Pages"');
    const trayStart = html.indexOf('class="rail-tray"');
    const trayEnd = html.indexOf('aria-label="Pages"');
    expect(trayStart).toBeGreaterThan(-1);
    expect(trayEnd).toBeGreaterThan(trayStart);
    const tray = html.slice(trayStart, trayEnd);
    expect(tray).toContain("Macros");
    expect(tray).toContain("Activity");
    expect(tray).toContain("Agent");
    expect(tray).not.toContain("Settings");
    expect(html.slice(trayEnd)).toContain("Settings");
    expect(tray.match(/aria-pressed="(true|false)"/g)).toHaveLength(3);
    expect(html).toContain('title="Show macros"');
    expect(html).toContain('title="Open settings"');
    expect(html).toContain('aria-current="page"');
    expect(html).not.toMatch(/class="rail-btn is-current"[^>]*title="Open settings"/);
  });

  it("says Hide macros and lights the switch while the panel is open", () => {
    const html = render({ macrosOpen: true, agentOpen: true });
    expect(html).toContain('title="Hide macros"');
    expect(html).toContain('title="Hide agent"');
    expect(html).toMatch(/data-side="right" aria-pressed="true"[^>]*title="Hide macros"/);
    expect(html).toMatch(/data-side="bottom" aria-pressed="true"/);
  });

  it("shows a red mark on Macros while recording", () => {
    const html = render({ macroRecording: true });
    expect(html).toContain("rail-rec");
    expect(html).toContain("Recording");
    expect(render({ macroRecording: false })).not.toContain("rail-rec");
  });

  it("shows Busy in the rail while the agent works and keeps the full sentence for readers and tooltips", () => {
    const html = render({ agentState: "working" });
    expect(html).toContain('<span class="rail-label">Busy</span>');
    expect(html).not.toContain(">Working</span>");
    expect(html).toContain('aria-label="Agent, working"');
    expect(html).toContain('title="Show agent. The agent is working."');
  });

  it("keeps both groups after many devices", () => {
    const many = Array.from({ length: 14 }, (_value, index) => ({
      serial: `PIXEL-${index}`,
      state: "device" as const,
      model: `Pixel ${index}`,
    }));
    const html = render({ devices: many });
    for (const item of many) expect(html).toContain(item.model.replaceAll("_", " "));
    expect(html).toContain('aria-label="Panels"');
    expect(html).toContain('aria-label="Pages"');
  });
});
