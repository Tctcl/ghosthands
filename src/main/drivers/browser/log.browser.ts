import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Action, ActResult, Driver, Observation, Target } from "../contract.js";
import { DriverHost } from "../host.js";
import { BrowserDriver } from "./driver.js";
import { launchBrowser } from "./launch.js";
import type { Cdp } from "./pipe.js";
import { BrowserTabs } from "./tabs.js";
import { page, path, port, profiles, startPages, stopPages } from "./test-pages.js";

class Tap implements Cdp {
  readonly sent: string[] = [];

  constructor(private readonly inner: Cdp) {}

  get open(): boolean {
    return this.inner.open;
  }

  onEvent(listener: Parameters<Cdp["onEvent"]>[0]): () => void {
    return this.inner.onEvent(listener);
  }

  onClose(listener: () => void): () => void {
    return this.inner.onClose(listener);
  }

  send<T>(method: string, params: Readonly<Record<string, unknown>> = {}, sessionId?: string): Promise<T> {
    this.sent.push(method);
    return this.inner.send<T>(method, params, sessionId);
  }
}

let tap: Tap;
let tabs: BrowserTabs;
let now: Observation;

beforeAll(async () => {
  await startPages();
  const browser = await launchBrowser(path, profiles, { thisComputer: true }, undefined, undefined, false, 60_000);
  tap = new Tap(browser.cdp);
  const driver = new BrowserDriver(async () => ({ ...browser, cdp: tap }));
  tabs = (await driver.open("browser-1", "start")) as BrowserTabs;
});
afterAll(async () => {
  await tabs.close();
  stopPages();
});
beforeEach(async () => {
  for (const { id } of tabs.list().slice(1)) await tabs.input({ kind: "tab", action: "close", tab: id });
  now = await tabs.observe({});
  tap.sent.length = 0;
  await act({ do: "goto", address: `${page("/log-a")}?token=hunter2-secret` });
});

async function act(...actions: readonly Action[]): Promise<ActResult> {
  const result = await tabs.act({ stateId: now.stateId, actions, onStep: async () => undefined }, new AbortController().signal);
  now = result.observation ?? (await tabs.observe({}));
  return result;
}

function ref(name: string): number {
  const found = now.elements.find((element) => element.name === name && element.role !== "StaticText");
  if (found === undefined) throw new Error(`No ${name} in:\n${now.text}`);
  return found.ref;
}

it("asks the page for its console only when first needed, then replays what it said before", async () => {
  expect(tap.sent).not.toContain("Runtime.enable");
  expect(tap.sent).not.toContain("Log.enable");
  const requests = await tabs.observe({ log: "requests" });
  expect(requests.log?.length ?? 0).toBeGreaterThan(0);
  expect(tap.sent).not.toContain("Runtime.enable");
  expect(tap.sent).not.toContain("Log.enable");

  const lines = (await tabs.observe({ log: "console" })).log ?? [];
  const text = lines.join("\n");
  expect(text).toContain("hello 42 true");
  expect(text).toContain("careful");
  expect(text).toContain("line one line two");
  expect(text).toContain("kaboom");
  expect(text).toMatch(/log-a\?token=…:\d+/);
  expect(text).toContain("x".repeat(400));
  expect(text).not.toContain("hunter2-secret");
  for (const line of lines) expect(line.length).toBeLessThanOrEqual(500);
  expect(tap.sent.filter((method) => method === "Runtime.enable")).toHaveLength(1);
  expect(tap.sent.filter((method) => method === "Log.enable")).toHaveLength(1);

  await tabs.observe({ log: "console" });
  expect(tap.sent.filter((method) => method === "Runtime.enable")).toHaveLength(1);
  expect(tap.sent.filter((method) => method === "Log.enable")).toHaveLength(1);
});

it("lists requests with status, type and duration, without headers, cookies, bodies or query values", async () => {
  const lines = await vi.waitUntil(async () => {
    const seen = (await tabs.observe({ log: "requests" })).log ?? [];
    const finished = seen.every((line) => /\s\d+ ms$/u.test(line) || /\bnet::ERR_/u.test(line));
    return seen.length > 0 && !seen.some((line) => /\spending\b/u.test(line)) && finished ? seen : undefined;
  }, 30_000);
  const text = lines.join("\n");
  expect(text).toMatch(new RegExp(`GET http://127\\.0\\.0\\.1:${port}/log-a\\?token=… 200 Document \\d+ ms`));
  expect(text).toMatch(new RegExp(`GET http://127\\.0\\.0\\.1:${port}/api\\?token=…&view=… 200 Fetch \\d+ ms`));
  expect(text).toMatch(new RegExp(`POST http://127\\.0\\.0\\.1:${port}/api\\?token=… 204 Fetch \\d+ ms`));
  expect(text).toMatch(/\/nope\?token=… net::ERR_/);
  expect(text).not.toContain("hunter2-secret");
  expect(text).not.toContain("body-secret");
  expect(text).not.toContain("super-cookie");
  expect(text.toLowerCase()).not.toContain("cookie");
  expect(text.toLowerCase()).not.toContain("header");
}, 60_000);

it("forgets the last document's log on a navigation, except the new document's request", async () => {
  await tabs.observe({ log: "console" });
  await act({ do: "click", element: ref("Next") });

  const consoleText = ((await tabs.observe({ log: "console" })).log ?? []).join("\n");
  expect(consoleText).toContain("second page");
  expect(consoleText).not.toContain("hello");
  expect(consoleText).not.toContain("kaboom");

  const requestText = ((await tabs.observe({ log: "requests" })).log ?? []).join("\n");
  expect(requestText).toContain(`GET http://127.0.0.1:${port}/log-b 200 Document`);
  expect(requestText).toContain("/second?token=…");
  expect(requestText).not.toContain("/log-a");
  expect(requestText).not.toContain("/api");
  expect(requestText).not.toContain("hunter2-secret");
});

it("filters console lines with find", async () => {
  const lines = (await tabs.observe({ log: "console", find: "kaboom" })).log ?? [];
  expect(lines.join("\n")).toContain("kaboom");
  expect(lines.join("\n")).not.toContain("hello");
});

it("doesn't hand a log to an agent that may not see the site", async () => {
  await tabs.observe({ log: "console" });
  const driver: Driver = {
    kind: "browser",
    capabilities: { actions: [], streams: [], maxTargets: 4 },
    discover: async (): Promise<readonly Target[]> => [{ id: "browser-1", name: "Browser 1", running: true }],
    open: async () => tabs,
  };
  const host = new DriverHost({
    drivers: [driver],
    rules: {
      permission: async ({ scope }) => scope === undefined,
      risk: () => undefined,
      confirm: async () => false,
      watched: () => true,
      draw: async () => undefined,
      log: () => undefined,
    },
  });
  const agent = { id: "anna-host", name: "anna" };
  const pooled = await host.pool(agent, "browser");
  expect(pooled.ok).toBe(true);
  const result = await host.observe(agent, { kind: "browser", id: "browser-1" }, { log: "console" });
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("The log was handed over without permission.");
  expect(result.reason).toBe("permission");
  expect(JSON.stringify(result)).not.toContain("hello");
});
