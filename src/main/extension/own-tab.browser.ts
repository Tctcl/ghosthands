import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { CDP_METHODS, type HandedTab } from "../../shared/extension-protocol.js";
import type { BrowsersEvent } from "../../shared/browsers.js";
import { createSession } from "../agents/identity.js";
import { Browsers } from "../core/browsers.js";
import { BrowserDriver } from "../drivers/browser/driver.js";
import { CdpPipe } from "../drivers/browser/pipe.js";
import { page, path, startPages, stopPages } from "../drivers/browser/test-pages.js";
import { FakeExtension, serveLink } from "./fake-extension.js";
import { ExtensionLink } from "./link.js";
import { OwnBrowsers } from "./own-browsers.js";
import { ExtensionPairing } from "./pairing.js";

/** A real Chrome with an empty profile stands for the user's own. The fake extension passes commands on as the real one would. */
const folder = mkdtempSync(join(tmpdir(), "ghosthands-own-test-"));
const chrome = spawn(path, ["--remote-debugging-pipe", `--user-data-dir=${folder}`, "--headless=new", "--window-size=900,700", "--no-first-run", "about:blank"], {
  stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"],
  windowsHide: true,
});
const pipe = new CdpPipe(chrome.stdio[3] as Writable, chrome.stdio[4] as Readable, 120_000);
const sessions = new Map<number, string>();
const targets = new Map<number, string>();
let tabs: HandedTab[] = [];
let extension: FakeExtension;
let served: Awaited<ReturnType<typeof serveLink>>;
let browsers: Browsers;
const events: BrowsersEvent[] = [];
const sites: (string | undefined)[] = [];
const anna = Object.assign(createSession("anna"), { nickname: "anna" });

async function handOver(tab: number, targetId: string): Promise<HandedTab> {
  const { sessionId } = await pipe.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
  sessions.set(tab, sessionId);
  targets.set(tab, targetId);
  const { result } = await pipe.send<{ result: { value: { width: number; height: number } } }>("Runtime.evaluate", { expression: "({width:innerWidth,height:innerHeight})", returnByValue: true }, sessionId);
  const handed = { tab, address: "about:blank", title: "", visible: true, ...result.value };
  tabs = [...tabs.filter((other) => other.tab !== tab), handed];
  extension.say({ kind: "tabs", tabs });
  return handed;
}

beforeAll(async () => {
  await startPages();
  const pairing = new ExtensionPairing({ read: () => undefined, write: () => undefined }, undefined);
  served = await serveLink((port) => new ExtensionLink(pairing, port, () => undefined));
  extension = new FakeExtension(served.port, async (ask) => {
    if (ask.kind === "open") {
      const { targetId } = await pipe.send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
      return handOver(20, targetId);
    }
    if (ask.kind === "close") return pipe.send("Target.closeTarget", { targetId: targets.get(ask.tab) });
    if (ask.kind !== "cdp") return {};
    if (!CDP_METHODS.has(ask.method)) throw new Error(`${ask.method} isn't allowed`);
    return pipe.send(ask.method, ask.params, ask.sessionId ?? sessions.get(ask.tab));
  });
  pipe.onEvent(({ method, params, sessionId }) => {
    for (const [tab, session] of sessions) if (sessionId === session) extension.say({ kind: "event", tab, method, params });
  });
  await extension.connect(pairing.newCode().code);
  const { targetInfos } = await pipe.send<{ targetInfos: { targetId: string; type: string }[] }>("Target.getTargets");
  await handOver(10, targetInfos.find(({ type }) => type === "page")?.targetId ?? "");
  await vi.waitUntil(() => served.link.list()[0]?.tabs.length === 1, 60_000);
  const own = new OwnBrowsers(() => served.link.list());
  browsers = new Browsers({
    driver: new BrowserDriver((start) => {
      if (start === undefined || !("own" in start)) throw new Error("Only the user's own browser here.");
      return own.open(start.own, start.handed);
    }),
    saved: { list: () => [], remove: async () => undefined },
    dataDir: folder,
    hub: {
      assertAgentCanAct: () => undefined,
      hasSession: () => true,
      askForBrowser: async (_agent, _capability, site, session) => {
        sites.push(`${session ?? ""} ${site ?? ""}`);
        return "allow";
      },
      askForBrowserClick: async () => "deny",
      askForBrowserDialog: async () => "deny",
      askForBrowserUpload: async () => "deny",
      noteBrowser: () => undefined,
    },
    send: (event) => void events.push(event),
    draw: () => undefined,
    clipboard: { read: async () => "", write: async () => undefined },
    drawMs: 0,
    holdMs: 300,
    showMs: 500,
    appendLog: () => undefined,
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

it("uses a tab of the user's own browser with every check, and leaves it open", async () => {
  const { id, observation } = await browsers.open(anna, "chrome");
  expect(events[0]).toMatchObject({ kind: "open", browser: { own: "chrome" } });
  const opened = await browsers.act(anna, id, observation.stateId, [{ do: "goto", address: page("/form") }]);
  const seen = opened.observation;
  const ref = (name: string): number => seen?.elements.find((element) => element.name === name && element.role !== "text")?.ref ?? 0;
  const result = await browsers.act(anna, id, seen?.stateId ?? "", [
    { do: "fill", element: ref("Name"), text: "Ada" },
    { do: "click", element: ref("Terms") },
  ]);
  expect(result.steps.map(({ outcome }) => outcome)).toEqual(["done", "done"]);
  const after = await browsers.look(anna, id);
  expect(after.text).toContain("terms true");
  expect(new Set(sites)).toEqual(new Set(["chrome ", `chrome ${new URL(page("/")).host}`]));
  expect(extension.asked.some((ask) => ask.kind === "cursor")).toBe(true);
  expect(extension.asked.flatMap((ask) => (ask.kind === "cdp" && !CDP_METHODS.has(ask.method) ? [ask.method] : []))).toEqual([]);

  // The user clicks there themselves: the agent waits.
  extension.say({ kind: "user", tab: 10 });
  await vi.waitFor(() => expect(browsers.list()[0]?.yours).toBe("now"), 30_000);
  expect((await browsers.act(anna, id, after.stateId, [{ do: "press", key: "Tab" }])).steps[0]?.outcome).toBe("held");
  await vi.waitFor(() => expect(browsers.list()[0]?.yours).toBeUndefined(), 30_000);

  const back = await browsers.look(anna, id);
  // Out of sight it can't act.
  tabs = tabs.map((tab) => ({ ...tab, visible: false }));
  extension.say({ kind: "tabs", tabs });
  await vi.waitFor(async () => expect((await browsers.act(anna, id, back.stateId, [{ do: "press", key: "Tab" }])).stopped?.reason).toBe("watcher"), 30_000);
  await browsers.close(anna, id);
  expect(extension.asked.at(-1)).toMatchObject({ kind: "release", tab: 10 });
  expect(events.filter(({ kind }) => kind === "closed")).toHaveLength(1);
}, 180_000);

it("opens a new tab for an address, and is over when the user takes it back", async () => {
  const { id } = await browsers.open(anna, "chrome", false);
  extension.say({ kind: "detached", tab: 20 });
  await vi.waitFor(() => expect(browsers.list()).toHaveLength(0), 30_000);
  await expect(browsers.look(anna, id)).rejects.toThrow("isn't a browser you opened");
}, 120_000);
