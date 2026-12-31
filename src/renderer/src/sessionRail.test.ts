import { describe, expect, it } from "vitest";
import type { OpenBrowser } from "../../shared/browsers.js";
import type { OpenApp } from "../../shared/desktops.js";
import { sessionRailItems } from "./sessionRail";


const chrome: OpenBrowser = {
  id: "browser-2",
  name: "Browser 2",
  agentName: "claude-code",
  slot: 2,
  own: "chrome",
  yours: "kept",
};

const asking: OpenBrowser = {
  id: "browser-3",
  name: "Browser 3",
  agentName: "claude-code",
  slot: 3,
  session: "work",
  dialog: { id: "d-1", kind: "confirm", message: "Leave?" },
};

const app: OpenApp = {
  id: "app-1",
  name: "notepad.exe",
  title: "Notes",
  agentName: "anna",
  slot: 4,
};

describe("the dock's open sessions", () => {
  it("shows browsers and apps like phones, with the kind's icon and state", () => {
    const items = sessionRailItems([chrome, asking], [app]);
    expect(items.map((item) => item.name)).toEqual(["Chrome tab", "Empty browser", "notepad.exe"]);
    expect(items.map((item) => item.icon)).toEqual(["globe", "globe", "monitor"]);
    expect(items.map((item) => item.kind)).toEqual(["browser", "browser", "app"]);
    expect(items[0]?.subtitle).toBe("In your Chrome");
    expect(items[0]?.state).toBe("ready");
    expect(items[0]?.ariaLabel).toContain("you have control");
    expect(items[0]?.title).toContain("Browser 2");
    expect(items[1]?.subtitle).toBe("Saved session: work");
    expect(items[1]?.state).toBe("warn");
    expect(items[1]?.ariaLabel).toContain("waiting for your answer");
    expect(items[1]?.title).toContain("Browser 3");
    expect(items[2]?.subtitle).toBe("Notes");
    expect(items[2]?.state).toBe("ready");
    expect(items[2]?.screen.id).toBe("app-1#app");
    expect(items[1]?.screen.id).toBe("browser-3#browser");
  });

  it("leaves out www. in the dock name and keeps the full name in the tooltip", () => {
    const items = sessionRailItems([{ ...chrome, site: "www.example.com", tabs: [{ id: 1, site: "www.example.com", front: true }] }], []);
    expect(items[0]?.name).toBe("example.com");
    expect(items[0]?.title).toContain("www.example.com");
  });

  it("names an empty browser and uses the agent line when an app has no title", () => {
    const empty = sessionRailItems(
      [{ id: "browser-4", name: "Browser 4", agentName: "claude-code", slot: 1 }],
      [{ ...app, title: "" }],
    );
    expect(empty[0]?.name).toBe("Empty browser");
    expect(empty[0]?.subtitle).toBe("");
    expect(empty[1]?.subtitle).toBe("anna is using it");
  });
});
