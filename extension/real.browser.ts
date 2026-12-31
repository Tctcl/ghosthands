import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { BrowserDriver } from "../src/main/drivers/browser/driver.js";
import { CdpPipe } from "../src/main/drivers/browser/pipe.js";
import { page, path, startPages, stopPages } from "../src/main/drivers/browser/test-pages.js";
import type { Action, ActResult, Session } from "../src/main/drivers/contract.js";
import { serveLink } from "../src/main/extension/fake-extension.js";
import { ExtensionLink } from "../src/main/extension/link.js";
import { OwnBrowsers } from "../src/main/extension/own-browsers.js";
import { ExtensionPairing } from "../src/main/extension/pairing.js";

/** The real extension in a real Chrome with an empty profile, against the app's own side of the link. */
/** A busy computer needs longer than the usual second for a tab to load. */
const until = <T>(check: () => T | Promise<T>, timeout = 60_000) => vi.waitUntil(check, timeout);
const folder = mkdtempSync(join(tmpdir(), "ghosthands-extension-test-"));
const chrome = spawn(
  path,
  ["--remote-debugging-pipe", "--enable-unsafe-extension-debugging", `--user-data-dir=${folder}`, "--headless=new", "--window-size=1000,800", "--no-first-run", "about:blank"],
  { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], windowsHide: true },
);
const pipe = new CdpPipe(chrome.stdio[3] as Writable, chrome.stdio[4] as Readable, 120_000);
const pairing = new ExtensionPairing({ read: () => undefined, write: () => undefined }, undefined);
let served: Awaited<ReturnType<typeof serveLink>>;
let popup = "";
let driver: BrowserDriver;

/** As the popup asks its background. */
async function ask<T = unknown>(message: object): Promise<T> {
  const expression = `chrome.runtime.sendMessage(${JSON.stringify(message)})`;
  const { result } = await pipe.send<{ result: { value: T } }>("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, popup);
  return result.value;
}
let opened = 0;
async function userTab(place: string): Promise<{ readonly tab: number; readonly session: string }> {
  opened += 1;
  const address = `${place}#${opened}`;
  const { targetId } = await pipe.send<{ targetId: string }>("Target.createTarget", { url: address });
  const { sessionId } = await pipe.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
  const find = `chrome.tabs.query({}).then((tabs) => tabs.find((tab) => tab.status === 'complete' && tab.url === ${JSON.stringify(address)})?.id)`;
  const tab = await until(async () => (await pipe.send<{ result: { value?: number } }>("Runtime.evaluate", { expression: find, awaitPromise: true, returnByValue: true }, popup)).result.value);
  return { tab, session: sessionId };
}
const { signal } = new AbortController();
const act = (session: Session, stateId: string, ...actions: Action[]): Promise<ActResult> =>
  session.act({ stateId, actions, onStep: async () => undefined }, signal);

beforeAll(async () => {
  execFileSync(process.execPath, [join(import.meta.dirname, "build.ts")], { stdio: "ignore" });
  await startPages();
  served = await serveLink((port) => new ExtensionLink(pairing, port, () => undefined));
  const { id } = await pipe.send<{ id: string }>("Extensions.loadUnpacked", { path: join(import.meta.dirname, "dist", "chrome") });
  const { targetId } = await pipe.send<{ targetId: string }>("Target.createTarget", { url: `chrome-extension://${id}/popup.html` });
  popup = (await pipe.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true })).sessionId;
  await until(async () => (await ask({ ghosthandsPopup: "get" }).catch(() => undefined)) !== undefined);
  await ask({ ghosthandsPopup: "setPort", port: served.port });
  await ask({ ghosthandsPopup: "pair", code: pairing.newCode().code.toLowerCase() });
  await until(async () => {
    const state = await ask<{ link?: { connected?: boolean } }>({ ghosthandsPopup: "get" }).catch(() => undefined);
    return state?.link?.connected === true && served.link.list().length === 1;
  }, 60_000);
  const own = new OwnBrowsers(() => served.link.list());
  driver = new BrowserDriver((start) => {
    if (start === undefined || !("own" in start)) throw new Error("Only the user's own browser here.");
    return own.open(start.own, start.handed);
  });
}, 180_000);
afterAll(async () => {
  served.stop();
  stopPages();
  void pipe.send("Browser.close").catch(() => undefined);
  if (chrome.exitCode === null) {
    await Promise.race([new Promise<void>((resolve) => void chrome.once("exit", () => resolve())), new Promise<void>((resolve) => void setTimeout(resolve, 10_000))]);
  }
  if (chrome.exitCode === null) chrome.kill();
  await Promise.race([new Promise<void>((resolve) => void chrome.once("exit", () => resolve())), new Promise<void>((resolve) => void setTimeout(resolve, 5_000))]);
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    // Windows can keep a temp folder for a moment after Chrome ended.
  }
}, 60_000);

it("works in a tab the user hands over, sees no other, and gives it back", async () => {
  const secret = await userTab(page("/card"));
  const { tab } = await userTab(page("/form"));
  expect(served.link.list()[0]?.tabs).toEqual([]);
  expect(await ask({ ghosthandsPopup: "handOver", tabId: tab })).not.toHaveProperty("error");
  await until(() => served.link.list()[0]?.tabs.length === 1);
  await expect(served.link.list()[0]?.ask({ kind: "cdp", tab: secret.tab, method: "Page.getFrameTree", params: {} })).rejects.toThrow("isn't handed over");
  await expect(served.link.list()[0]?.ask({ kind: "cdp", tab, method: "Network.getCookies", params: {} })).rejects.toThrow("not allowed");
  driver.choose("browser-1", { own: "chrome", handed: true });
  const session = await driver.open("browser-1", "start");
  const seen = await session.observe({}, signal);
  const ref = (name: string): number => seen.elements.find((element) => element.name === name && element.role !== "text")?.ref ?? 0;
  const result = await act(session, seen.stateId, { do: "fill", element: ref("Name"), text: "Ada" }, { do: "click", element: ref("Terms") });
  expect(result.steps.map(({ outcome }) => outcome)).toEqual(["done", "done"]);
  expect((await session.observe({}, signal)).text).toContain("terms true");
  await session.close();
  await until(() => served.link.list()[0]?.tabs.length === 0);
  expect((await pipe.send<{ targetInfos: { url: string }[] }>("Target.getTargets")).targetInfos.some(({ url }) => url.startsWith(page("/form")))).toBe(true);
}, 180_000);

it("uses a frame of another website in the page", async () => {
  const { tab } = await userTab(page("/shop/1"));
  await ask({ ghosthandsPopup: "handOver", tabId: tab });
  await until(() => served.link.list()[0]?.tabs.length === 1);
  driver.choose("browser-1", { own: "chrome", handed: true });
  const session = await driver.open("browser-1", "start");
  const seen = await until(async () => {
    const now = await session.observe({ all: true }, signal);
    return now.elements.some(({ name }) => name === "In frame") ? now : undefined;
  }, 60_000);
  const button = seen.elements.find(({ name }) => name === "In frame");
  expect((await act(session, seen.stateId, { do: "click", element: button?.ref ?? 0 })).steps[0]?.outcome).toBe("done");
  expect((await session.observe({ all: true }, signal)).text).toContain("Frame clicked");
  await session.close();
}, 180_000);

it("tells the user's own clicks from the agent's, and ends when they take the tab back", async () => {
  const { tab, session: raw } = await userTab(page("/form"));
  await ask({ ghosthandsPopup: "handOver", tabId: tab });
  await until(() => served.link.list()[0]?.tabs.length === 1);
  const users: number[] = [];
  served.link.list()[0]?.onEvent((event) => void (event.kind === "user" && users.push(event.tab)));
  driver.choose("browser-1", { own: "chrome", handed: true });
  const session = await driver.open("browser-1", "start");
  const seen = await session.observe({}, signal);
  await act(session, seen.stateId, { do: "press", key: "Tab" });
  await new Promise((resolve) => void setTimeout(resolve, 400));
  expect(users).toEqual([]);
  for (const type of ["mousePressed", "mouseReleased"]) await pipe.send("Input.dispatchMouseEvent", { type, x: 300, y: 300, button: "left", clickCount: 1 }, raw);
  await until(() => users.length > 0);
  await ask({ ghosthandsPopup: "takeBack", tabId: tab });
  await until(() => !session.connected());
  expect(served.link.list()[0]?.tabs).toEqual([]);
}, 180_000);

it("opens a tab of its own and closes it again", async () => {
  driver.choose("browser-1", { own: "chrome", handed: false });
  const session = await driver.open("browser-1", "start");
  const result = await act(session, (await session.observe({}, signal)).stateId, { do: "goto", address: page("/form") });
  expect(result.steps[0]?.outcome).toBe("done");
  expect(result.observation?.text).toContain("nothing yet");
  await session.close();
  await until(() => served.link.list()[0]?.tabs.length === 0);
}, 180_000);
