import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { earlyVariableReason, type EarlyControlsStatus } from "../../shared/early.js";
import { EarlyControlsView, type EarlyControlsViewProps } from "./EarlyControlsCard";

const baseStatus: EarlyControlsStatus = {
  desktopSupported: true,
  browser: { running: false, fixed: false, reason: undefined },
  desktop: { running: false, fixed: false, reason: undefined },
};

const baseProps: EarlyControlsViewProps = {
  earlyBrowser: false,
  earlyDesktop: false,
  status: baseStatus,
  busy: false,
  error: undefined,
  restarting: false,
  onBrowser: () => undefined,
  onDesktop: () => undefined,
  onRestart: () => undefined,
};

function view(overrides: Partial<EarlyControlsViewProps>): string {
  return renderToStaticMarkup(createElement(EarlyControlsView, { ...baseProps, ...overrides }));
}

describe("EarlyControlsView", () => {
  it("shows the card with both switches and their descriptions", () => {
    const html = view({});
    expect(html).toContain("Browser and desktop control (early)");
    expect(html).toContain("Changes apply after a restart. Your choice is saved right away.");
    expect(html).toContain("Browsers");
    expect(html).toContain(
      "Agents can open browsers and use tabs you hand over from your own. Each website is asked about first.",
    );
    expect(html).toContain("Apps on this computer");
    expect(html).toContain(
      "Agents can use apps with your mouse and keyboard. Each app is asked about first, and they stop when you move the mouse.",
    );
    expect(html).not.toContain("Restart Ghosthands");
  });

  it("hides the desktop switch when not on Windows", () => {
    const html = view({ status: { ...baseStatus, desktopSupported: false } });
    expect(html).toContain("Browsers");
    expect(html).not.toContain("Apps on this computer");
    expect(html).not.toContain("mouse and keyboard");
  });

  it("offers Restart Ghosthands when the saved choice differs from what is running", () => {
    expect(view({ earlyBrowser: true })).toContain("Restart Ghosthands");
    expect(view({ earlyDesktop: true })).toContain("Restart Ghosthands");
    expect(view({ earlyBrowser: true, status: { ...baseStatus, browser: { running: true, fixed: false, reason: undefined } } })).not.toContain(
      "Restart Ghosthands",
    );
    // A hidden desktop switch does not ask for a restart on a non-Windows PC.
    expect(view({ earlyDesktop: true, status: { ...baseStatus, desktopSupported: false } })).not.toContain(
      "Restart Ghosthands",
    );
  });

  it("shows a switch as fixed when a variable decides, with why", () => {
    const browserReason = earlyVariableReason("GHOSTHANDS_BROWSER", "on");
    const html = view({
      earlyBrowser: false,
      status: {
        ...baseStatus,
        browser: { running: true, fixed: true, reason: browserReason },
      },
    });
    expect(html).toContain('role="note" title="Fixed on by GHOSTHANDS_BROWSER=1. Unset it to use the switch."');
    expect(html).toContain(">Set by how Ghosthands was started.<");
    expect(html).not.toContain("Fixed on by GHOSTHANDS_BROWSER=1. Unset it to use the switch.<");
    expect(html.match(/<input(?=[^>]*disabled="")[^>]*>/g)).toHaveLength(1);
    expect(html.match(/<input(?=[^>]*checked="")[^>]*>/g)).toHaveLength(1);
    expect(html).not.toContain("Restart Ghosthands");
  });

  it("shows the desktop switch fixed too on Windows", () => {
    const desktopReason = earlyVariableReason("GHOSTHANDS_DESKTOP", "off");
    const html = view({
      earlyDesktop: true,
      status: {
        ...baseStatus,
        desktop: { running: false, fixed: true, reason: desktopReason },
      },
    });
    expect(html).toContain('role="note" title="Fixed off by GHOSTHANDS_DESKTOP=0. Unset it to use the switch."');
    expect(html).toContain(">Set by how Ghosthands was started.<");
    expect(html.match(/<input(?=[^>]*disabled="")[^>]*>/g)).toHaveLength(1);
    expect(html).not.toContain("Restart Ghosthands");
  });

  it("shows errors with role alert", () => {
    const html = view({ error: "Could not save settings." });
    expect(html).toContain('role="alert"');
    expect(html).toContain("Could not save settings.");
  });
});
