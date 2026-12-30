import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EarlyControlsStatus } from "../../../shared/early.js";
import { DEFAULT_APP_SETTINGS } from "../../../shared/settings.js";
import { buildCommandCatalog } from "../command/catalog";
import { BrowserTab } from "./BrowserTab";
import { ComputerAppsView, ComputerTab, computerControlState } from "./ComputerTab";
import { ConnectDialog } from "./ConnectDialog";
import {
  CONNECT_TABS,
  connectTabsFor,
  nextConnectTab,
  rememberConnectTab,
  rememberedConnectTab,
  type ConnectTabId,
  type ConnectTabProps,
} from "./tabs";

const supported: EarlyControlsStatus = {
  desktopSupported: true,
  browser: { running: false, fixed: false, reason: undefined },
  desktop: { running: false, fixed: false, reason: undefined },
};
const supportedSettings = { ...DEFAULT_APP_SETTINGS, earlyDesktop: true };

const noDesktop: EarlyControlsStatus = {
  ...supported,
  desktopSupported: false,
};

const baseTabProps: ConnectTabProps = {
  appSettings: DEFAULT_APP_SETTINGS,
  earlyStatus: supported,
  earlyBusy: false,
  earlyError: undefined,
  earlyRestarting: false,
  onEarlyToggle: () => undefined,
  onEarlyRestart: () => undefined,
  onOpenAdbSettings: undefined,
  onOpenRescue: undefined,
};

function browserHtml(overrides: Partial<ConnectTabProps>): string {
  return renderToStaticMarkup(createElement(BrowserTab, { ...baseTabProps, ...overrides }));
}

function computerHtml(overrides: Partial<ConnectTabProps>): string {
  return renderToStaticMarkup(createElement(ComputerTab, { ...baseTabProps, ...overrides }));
}

describe("the Connect tab registry", () => {
  it("lists Phone, Browser and This computer with a label, icon and body", () => {
    expect(CONNECT_TABS.map((tab) => tab.id)).toEqual(["phone", "browser", "computer"]);
    expect(CONNECT_TABS.map((tab) => tab.label)).toEqual(["Phone", "Browser", "This computer"]);
    expect(CONNECT_TABS.map((tab) => tab.icon)).toEqual(["phone", "globe", "monitor"]);
    for (const tab of CONNECT_TABS) {
      expect(tab.icon).not.toBe("");
      expect(typeof tab.available).toBe("function");
      expect(typeof tab.Body).toBe("function");
    }
  });

  it("shows the computer tab only where desktop control is supported", () => {
    expect(connectTabsFor(supported).map((tab) => tab.id)).toEqual(["phone", "browser", "computer"]);
    expect(connectTabsFor(noDesktop).map((tab) => tab.id)).toEqual(["phone", "browser"]);
    expect(connectTabsFor(undefined).map((tab) => tab.id)).toEqual(["phone", "browser"]);
  });

  it("remembers the last tab until the app closes", () => {
    rememberConnectTab("browser");
    expect(rememberedConnectTab()).toBe("browser");
    rememberConnectTab("phone");
    expect(rememberedConnectTab()).toBe("phone");
  });
});

describe("keyboard in the Connect tabs", () => {
  const ids: readonly ConnectTabId[] = ["phone", "browser", "computer"];

  it("moves with arrows and wraps around", () => {
    expect(nextConnectTab("phone", "ArrowRight", ids)).toBe("browser");
    expect(nextConnectTab("browser", "ArrowRight", ids)).toBe("computer");
    expect(nextConnectTab("computer", "ArrowRight", ids)).toBe("phone");
    expect(nextConnectTab("phone", "ArrowLeft", ids)).toBe("computer");
    expect(nextConnectTab("browser", "ArrowDown", ids)).toBe("computer");
    expect(nextConnectTab("browser", "ArrowUp", ids)).toBe("phone");
  });

  it("goes to the first or last shown tab with Home and End", () => {
    expect(nextConnectTab("computer", "Home", ids)).toBe("phone");
    expect(nextConnectTab("phone", "End", ids)).toBe("computer");
    expect(nextConnectTab("browser", "End", ["phone", "browser"])).toBe("browser");
    expect(nextConnectTab("browser", "Home", ["phone", "browser"])).toBe("phone");
  });

  it("ignores other keys", () => {
    expect(nextConnectTab("phone", "a", ids)).toBeUndefined();
    expect(nextConnectTab("phone", "Tab", ids)).toBeUndefined();
    expect(nextConnectTab("phone", "ArrowRight", [])).toBeUndefined();
  });
});

describe("the Connect dialog shell", () => {
  it("has the title Connect a device and real tabs", () => {
    rememberConnectTab("phone");
    const html = renderToStaticMarkup(
      createElement(ConnectDialog, {
        onClose: () => undefined,
        initialTab: "browser",
        appSettings: DEFAULT_APP_SETTINGS,
        onSaveSettings: async () => ({ ok: true as const, settings: DEFAULT_APP_SETTINGS }),
      }),
    );
    expect(html).toContain("Connect a device");
    expect(html).toContain('role="dialog"');
    expect(html).toContain('role="tablist"');
    expect(html).toContain('role="tab"');
    expect(html).toContain('id="connect-tab-browser"');
    expect(html).toContain('aria-selected="true"');
    rememberConnectTab("phone");
  });

  it("removes the duplicate Phone title inside the dialog and keeps one description", () => {
    rememberConnectTab("phone");
    const html = renderToStaticMarkup(
      createElement(ConnectDialog, {
        onClose: () => undefined,
        initialTab: "phone",
        appSettings: DEFAULT_APP_SETTINGS,
        onSaveSettings: async () => ({ ok: true as const, settings: DEFAULT_APP_SETTINGS }),
      }),
    );
    expect(html).toContain("Connect a device");
    expect(html).not.toContain("Connect a phone");
    expect(html.match(/Add a phone with a cable, or pair one over Wi-Fi\./g)).toHaveLength(1);
    rememberConnectTab("phone");
  });
});

describe("the command bar connect entries", () => {
  it("offers phone, browser and this computer beside each other", () => {
    const calls: string[] = [];
    const items = buildCommandCatalog({
      quick: [],
      devices: [],
      screens: [],
      macros: [],
      onOpenSettings: () => undefined,
      onOpenAudio: () => undefined,
      onOpenMacros: () => undefined,
      onOpenFlows: () => undefined,
      onOpenAgent: () => undefined,
      onOpenSetup: () => undefined,
      onOpenConnect: () => calls.push("phone"),
      onOpenConnectBrowser: () => calls.push("browser"),
      onOpenConnectComputer: () => calls.push("computer"),
      onOpenGames: () => undefined,
      onOpenMany: () => undefined,
      onOpenCombined: () => undefined,
      onOpenRescue: () => undefined,
    });
    const connect = items.filter((item) => item.id.startsWith("action:connect"));
    expect(connect.map((item) => item.title)).toEqual([
      "Connect a phone",
      "Connect a browser",
      "Connect this computer",
    ]);
    for (const item of connect) item.run();
    expect(calls).toEqual(["phone", "browser", "computer"]);
  });
});

describe("the switched-off browser tab", () => {
  it("turns browser control on and off in the tab with the same switch as Settings", () => {
    const html = browserHtml({});
    expect(html).toContain("Browser control (early)");
    expect(html).toContain("Browsers");
    expect(html).toContain(
      "Agents can open browsers and use tabs you hand over from your own. Each website is asked about first.",
    );
    expect(html).not.toContain("Agents open browsers themselves.");
    expect(html).not.toContain("Empty browser");
    expect(html).not.toContain("Saved browser sessions");
  });

  it("asks for a restart when the saved browser choice differs from what runs", () => {
    const html = browserHtml({ appSettings: { ...DEFAULT_APP_SETTINGS, earlyBrowser: true } });
    expect(html).toContain("Restart Ghosthands");
    expect(html).not.toContain("Agents open browsers themselves.");
  });

  it("shows the three clear choices once browser control is on", () => {
    const html = browserHtml({
      appSettings: { ...DEFAULT_APP_SETTINGS, earlyBrowser: true },
      earlyStatus: { ...supported, browser: { running: true, fixed: false, reason: undefined } },
    });
    expect(html).toContain("Agents open browsers themselves. You choose which kind they may use when they ask.");
    expect(html).toContain("Empty browser");
    expect(html).toContain("Starts with nobody signed in and forgets everything.");
    expect(html).toContain("Always ready");
    expect(html).toContain("Saved browser sessions");
    expect(html).toContain("Your own browsers");
  });

  it("puts one fixed size and place on the dialog shell", () => {
    rememberConnectTab("phone");
    const html = renderToStaticMarkup(
      createElement(ConnectDialog, {
        onClose: () => undefined,
        appSettings: DEFAULT_APP_SETTINGS,
        onSaveSettings: async () => ({ ok: true as const, settings: DEFAULT_APP_SETTINGS }),
      }),
    );
    expect(html).toContain("width:960px");
    expect(html).toContain("height:700px");
    expect(html).not.toContain("connect-dialog-body\" style");
    rememberConnectTab("phone");
  });
});

describe("the switched-off computer tab", () => {
  it("says the computer is off, offers the switch and still shows apps in use", () => {
    const html = computerHtml({});
    expect(html).toContain("Computer control (early)");
    expect(html).toContain("Apps on this computer");
    expect(html).toContain("Off");
    expect(html).toContain("Agents cannot use apps on this computer.");
    expect(html).toContain("Apps agents use right now");
    expect(html).toContain("Checking apps.");
  });

  it("shows what agents can do once desktop control is on, and lets the user turn it off here", () => {
    const html = computerHtml({
      appSettings: { ...supportedSettings, earlyDesktop: true },
      earlyStatus: { ...supported, desktop: { running: true, fixed: false, reason: undefined } },
    });
    expect(html).toContain("Every app is asked about first.");
    expect(html).toContain("They let go when you move the mouse or type.");
    expect(html).toContain("On");
    expect(html).toContain('checked=""');
    expect(html).not.toContain('disabled=""');
    expect(html).toContain("Apps agents use right now");
    expect(html).toContain("Checking apps.");
  });

  it("offers a restart when a saved change waits, and shows why a fixed switch cannot move", () => {
    const saved = computerHtml({
      appSettings: { ...supportedSettings, earlyDesktop: true },
      earlyStatus: { ...supported, desktop: { running: false, fixed: false, reason: undefined } },
    });
    expect(saved).toContain("On after restart");
    expect(saved).toContain("Restart Ghosthands");
    const fixed = computerHtml({
      appSettings: { ...supportedSettings, earlyDesktop: false },
      earlyStatus: {
        ...supported,
        desktop: { running: false, fixed: true, reason: "Fixed off by GHOSTHANDS_DESKTOP=0. Unset it to use the switch." },
      },
    });
    expect(fixed).toContain("Off, fixed");
    expect(fixed).toContain('title="Fixed off by GHOSTHANDS_DESKTOP=0. Unset it to use the switch."');
    expect(fixed).toContain("Set by how Ghosthands was started.");
    expect(fixed).not.toContain(">Fixed off by GHOSTHANDS_DESKTOP=0.");
    expect(fixed).toContain('disabled=""');
  });

  it("turns the computer control on or off from the Connect tab", () => {
    expect(computerControlState(false, supported.desktop, false, false).checked).toBe(false);
    expect(computerControlState(false, { ...supported.desktop, running: true }, false, false).checked).toBe(false);
    expect(computerControlState(true, { ...supported.desktop, running: true }, false, false).checked).toBe(true);
    expect(computerControlState(false, { ...supported.desktop, running: true, fixed: true, reason: "Fixed on by GHOSTHANDS_DESKTOP=1." }, false, false)).toMatchObject({
      checked: true,
      stateLabel: "On, fixed",
      switchDisabled: true,
      fixedReason: "Set by how Ghosthands was started.",
      fixedDetail: "Fixed on by GHOSTHANDS_DESKTOP=1.",
    });
  });

  it("says when no app is in use, and lists the apps agents use right now", () => {
    const empty = renderToStaticMarkup(
      createElement(ComputerAppsView, { apps: [], error: undefined }),
    );
    expect(empty).toContain("No apps in use right now.");
    const html = renderToStaticMarkup(
      createElement(ComputerAppsView, {
        apps: [
          { id: "app-1", name: "notepad.exe", title: "notes.txt", agentName: "claude-code", slot: 1 },
        ],
        error: undefined,
      }),
    );
    expect(html).toContain("notepad.exe");
    expect(html).toContain("claude-code, notes.txt");
  });
});
