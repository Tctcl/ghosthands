import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import type { Action, ActResult, Observation } from "../contract.js";
import { BrowserDriver } from "./driver.js";
import { launchBrowser } from "./launch.js";
import { MAX_TABS, type BrowserTabs } from "./tabs.js";
import { page, path, profiles, startPages, stopPages } from "./test-pages.js";

const driver = new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true }, undefined, undefined, false, 60_000));
let tabs: BrowserTabs;
let now: Observation;

beforeAll(async () => {
  await startPages();
  tabs = (await driver.open("browser-1", "start")) as BrowserTabs;
});
afterAll(async () => {
  await tabs.close();
  stopPages();
});
beforeEach(async () => {
  for (const { id } of tabs.list().slice(1)) await tabs.input({ kind: "tab", action: "close", tab: id });
  now = await tabs.observe({});
  await act({ do: "goto", address: page("/opener") });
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

it("brings a sign-in window to the front, and the page behind it back when it closes", async () => {
  const opener = now;
  await act({ do: "click", element: ref("Sign in") }, { do: "press", key: "Tab" });
  expect(now.text).toContain("Allow");
  expect(now.tabs?.map(({ front }) => front)).toEqual([false, true]);
  // The page behind can't be used with an old state while nobody sees it.
  const hidden = await tabs.act({ stateId: opener.stateId, actions: [{ do: "press", key: "Tab" }], onStep: async () => undefined }, new AbortController().signal);
  expect(hidden.steps[0]?.outcome).toBe("stale");
  await act({ do: "click", element: ref("Allow") });
  await expect.poll(async () => (await tabs.observe({})).text).toContain("signed in as Ada");
  expect((await tabs.observe({})).tabs).toBeUndefined();
});

it("stops the rest of a batch when a new tab comes to the front", async () => {
  const link = ref("New tab");
  const result = await act({ do: "click", element: link }, { do: "click", element: ref("Many") });
  expect(result.steps.map(({ outcome }) => outcome)).not.toEqual(["done", "done"]);
  expect(tabs.list()).toHaveLength(2);
  expect(now.text).toContain("Terms");
});

it("switches and closes tabs, asking about the website they show", async () => {
  await act({ do: "click", element: ref("New tab") });
  const [first, second] = tabs.list();
  if (first === undefined || second === undefined) throw new Error("No second tab.");
  const scopes: (string | undefined)[] = [];
  const signal = new AbortController().signal;
  const denied = await tabs.act({ stateId: now.stateId, actions: [{ do: "tab", tab: first.id }], onStep: () => Promise.reject(new Error("No.")) }, signal);
  expect(denied.steps[0]).toMatchObject({ outcome: "refused" });
  expect(tabs.list()[1]?.front).toBe(true);
  const moved = await tabs.act(
    { stateId: now.stateId, actions: [{ do: "tab", tab: first.id }, { do: "press", key: "Tab" }], onStep: async ({ scope }) => void scopes.push(scope) },
    signal,
  );
  expect(moved.steps.map(({ outcome }) => outcome)).toEqual(["done"]);
  expect(moved.stopped).toContain("Another tab");
  expect(scopes).toEqual([new URL(page("/")).host]);
  expect(moved.observation?.text).toContain("signed out");
  now = moved.observation ?? now;
  await act({ do: "close_tab", tab: second.id });
  expect(tabs.list()).toHaveLength(1);
  expect((await act({ do: "close_tab", tab: first.id })).steps[0]).toMatchObject({ outcome: "refused" });
});

it("doesn't let a page open windows without end, and still works after", async () => {
  await act({ do: "click", element: ref("Many") });
  await expect.poll(() => tabs.list().length).toBeLessThanOrEqual(MAX_TABS);
  const [first] = tabs.list();
  await tabs.input({ kind: "tab", action: "show", tab: first?.id ?? 0 });
  expect((await tabs.observe({})).text).toContain("signed out");
});

it("shows the user the tab in front", async () => {
  const pictures: number[] = [];
  const stop = tabs.stream("picture", ({ data }) => void pictures.push(data.length));
  await expect.poll(() => pictures.length).toBeGreaterThan(0);
  await act({ do: "click", element: ref("New tab") });
  pictures.length = 0;
  await act({ do: "click", element: ref("Terms") });
  await expect.poll(() => pictures.length).toBeGreaterThan(0);
  stop();
});
