import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Action, Observation } from "../contract.js";
import { DriverHost, type HostRules } from "../host.js";
import { BrowserDriver } from "./driver.js";
import { launchBrowser } from "./launch.js";
import { page, path, port, profiles, SECRET, startPages, stopPages } from "./test-pages.js";

beforeAll(startPages);
afterAll(stopPages);

describe("the managed browser", () => {
  const ANNA = { id: "1", name: "anna" };
  const TAB = { kind: "browser", id: "browser-1" };
  let driver: BrowserDriver;
  let rules: Partial<HostRules>;
  let host: DriverHost;
  let now: Observation;

  beforeAll(async () => {
    driver = new BrowserDriver(() => launchBrowser(path, profiles));
    host = new DriverHost({
      drivers: [driver],
      rules: {
        permission: async (question) => rules.permission?.(question) ?? true,
        risk: () => undefined,
        confirm: async () => false,
        watched: () => true,
        draw: async () => undefined,
        log: () => undefined,
      },
    });
    rules = {};
    now = await look();
  });
  beforeEach(() => {
    rules = {};
  });
  afterAll(() => host.closeAll());

  async function look(request = {}): Promise<Observation> {
    const seen = await host.observe(ANNA, TAB, request);
    if (!seen.ok) throw new Error(seen.message);
    return seen.observation;
  }
  async function act(...actions: readonly Action[]) {
    const result = await host.act(ANNA, TAB, now.stateId, actions);
    if (result.observation !== undefined) now = result.observation;
    return result;
  }
  const outcomes = (result: Awaited<ReturnType<typeof act>>): string[] => result.steps.map((step) => step.outcome);
  async function go(name: string): Promise<void> {
    now = await look();
    expect(outcomes(await act({ do: "goto", address: page(name) }))).toEqual(["done"]);
    now = await look();
  }
  function ref(name: string, seen = now): number {
    const element = seen.elements.find((other) => other.name === name);
    if (element === undefined) throw new Error(`No ${name} in:\n${seen.text}`);
    return element.ref;
  }

  it("fills, picks, ticks and presses in one call and answers with the changes only", async () => {
    await go("/form");
    const result = await act(
      { do: "select", element: ref("Size"), option: "Medium" },
      { do: "click", element: ref("Terms") },
      { do: "fill", element: ref("Name"), text: "Anna Ü" },
      { do: "press", key: "Enter" },
    );
    expect(outcomes(result)).toEqual(["done", "done", "done", "done"]);
    expect(now.text).toContain('"sent Anna Ü"');
    expect(now.since).toBeDefined();
    expect(now.settled).toBe(true);
    expect(now.text).not.toContain("Plain div");
    // What was seen before and didn't change can still be used with the new state.
    await act({ do: "click", element: ref("Plain div", await look()) });
    now = await look();
    expect(now.text).toContain('"div"');
    expect(outcomes(await act({ do: "click", element: ref("Later") }))).toEqual(["failed"]);
  });

  it("scrolls to a button and reaches into a frame from another site", async () => {
    await go("/shop/1");
    expect(outcomes(await act({ do: "click", element: ref("Far down") }, { do: "click", element: ref("In frame") }))).toEqual(["done", "done"]);
    now = await look();
    expect(now.text).toContain('"Reached"');
    expect(now.text).toContain('"Frame clicked"');
  });

  it("doesn't click what is covered", async () => {
    await go("/covered");
    const result = await act({ do: "click", element: ref("Under") });
    expect(outcomes(result)).toEqual(["stale"]);
    expect(result.steps[0]?.message).toContain("covers");
    expect((await look()).text).not.toContain('"hit"');
  });

  it("reports dialogs, new tabs, downloads and file choosers instead of hanging", async () => {
    await go("/noisy");
    for (const [name, event] of [["Alert", "Hello"], ["Confirm", "answered with Cancel"], ["Popup", "/card"], ["Download", "notes.txt"], ["Upload", "file"]] as const) {
      now = await look();
      await act({ do: "click", element: ref(name) });
      expect(JSON.stringify(now.events ?? [])).toContain(event);
    }
    expect((await look()).text).toContain('"false"');
  });

  it("stops at another site, also after a redirect, and shows nothing of it without permission", async () => {
    await go("/form");
    rules = { permission: async ({ scope }) => scope === undefined || scope.startsWith("127.0.0.1") };
    const refused = await act({ do: "goto", address: `http://localhost:${port}/form` });
    expect(outcomes(refused)).toEqual(["refused"]);
    now = await look();
    const result = await act({ do: "goto", address: page("/away") }, { do: "press", key: "Tab" });
    expect(result).toMatchObject({ steps: [{ outcome: "done" }], notRun: 1, stopped: { message: expect.stringContaining("another site") } });
    expect(result.observation).toBeUndefined();
    expect(await host.observe(ANNA, TAB)).toMatchObject({ ok: false, outcome: "refused" });
    rules = {};
    expect((await look()).scope).toBe(`localhost:${port}`);
  });

  it("refuses files, browser pages and the web store", async () => {
    now = await look();
    for (const address of ["file:///C:/Windows/win.ini", "chrome://settings", "https://chromewebstore.google.com/", "javascript:alert(1)", "view-source:http://127.0.0.1", "chrome-extension://abc/x"]) {
      expect(outcomes(await act({ do: "goto", address }))).toEqual(["refused"]);
    }
  });

  it("hides card numbers and passwords, also after the page shows them, and takes no picture of them", async () => {
    await go("/card");
    expect(JSON.stringify(now)).not.toContain("4111");
    const pictured = await look({ picture: true });
    expect(pictured.picture).toBeUndefined();
    expect(pictured.events?.join()).toContain("No picture");
    await go("/show");
    await act({ do: "click", element: ref("Show") });
    expect(JSON.stringify([now, await look()])).not.toContain(SECRET);
  });

  it("waits for text, and searches what a long page leaves out", async () => {
    await go("/late");
    expect(outcomes(await act({ do: "wait_for", text: "order 17", timeoutMs: 5_000 }))).toEqual(["done"]);
    expect(outcomes(await act({ do: "wait_for", text: "never", timeoutMs: 100 }))).toEqual(["failed"]);
    await go("/long");
    expect(now.text).toMatch(/1\d{3} more are not shown/);
    now = await look({ find: "Row 1999" });
    expect(now.text).toContain('"Row 1999"');
    expect(outcomes(await act({ do: "click", element: ref("Row 1999") }))).toEqual(["done"]);
  });

  it("quotes page text, so it can't pretend to be a line of its own", async () => {
    await go("/fake-lines");
    expect(now.text.split("\n").some((line) => line.startsWith("99 "))).toBe(false);
  });

  it("closes a browser that it started", async () => {
    const other = new BrowserDriver(() => launchBrowser(path, profiles));
    const session = await other.open("browser-1", "start");
    expect((await other.discover())[0]?.running).toBe(true);
    await session.close();
    expect((await other.discover())[0]?.running).toBe(false);
  });

  it("streams pictures and takes one on request", async () => {
    await go("/form");
    const first = await new Promise<Uint8Array>((resolve) => {
      const stop = host.stream(TAB, "picture", (frame) => {
        stop?.();
        resolve(frame.data);
      });
    });
    expect([...first.subarray(0, 2)]).toEqual([0xff, 0xd8]);
    expect((await look({ picture: true })).picture?.data.length).toBeGreaterThan(1_000);
  });
});
