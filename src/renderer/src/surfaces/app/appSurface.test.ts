import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { OpenApp } from "../../../../shared/desktops.js";
import { kindIcon } from "../../deviceKind";
import { Icon } from "../../Icons";
import type { ScreenRef } from "../../canvas/screens";
import { appPanel, appPlaceholder, appSurface } from "./appSurface";

const app: OpenApp = {
  id: "app-1",
  name: "notepad.exe",
  title: "Notes",
  agentName: "anna",
  slot: 1,
};

describe("the panel of a desktop app", () => {
  it("takes the window title as its subtitle and says it stops the agent only", () => {
    const panel = appPanel(app, null, () => undefined);
    expect(panel.title).toBe("notepad.exe");
    expect(panel.subtitle).toBe("Notes");
    expect(panel.closing).toBe("The agent stops here. The app stays open.");
    expect(panel.control.agent).toEqual({ name: "anna", slot: 1 });
    expect(panel.control.by).toBe("agent");
  });

  it("uses the one app icon, not a terminal icon", () => {
    const panel = appPanel(app, null, () => undefined);
    expect(renderToStaticMarkup(panel.icon as ReactNode)).toBe(
      renderToStaticMarkup(createElement(Icon, { name: kindIcon("app"), size: "sm" })),
    );
  });

  it("takes the size the canvas asks for", () => {
    const ref: ScreenRef = { id: "app-1#app", deviceKey: "app-1", kind: "app", title: "notepad.exe", subtitle: "" };
    expect(appSurface.kinds).toEqual(["app"]);
    expect(appSurface.saved).toBe(false);
    expect(appSurface.size(ref)).toEqual({ w: 3, h: 2 });
    expect(appSurface.contentAspect?.(ref)).toBeCloseTo(1.6, 2);
  });

  it("shows a plain message before the first picture or when the window is minimised", () => {
    expect(appPlaceholder(false, false)).toBe("Waiting for the app's window.");
    expect(appPlaceholder(true, true)).toBe("The app's window is minimised. Open it to see it here.");
    expect(appPlaceholder(true, false)).toBeUndefined();
  });
});
