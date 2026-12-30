import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FakeExtension, serveLink } from "./fake-extension.js";
import { ExtensionLink } from "./link.js";
import { OwnBrowsers } from "./own-browsers.js";
import { ExtensionPairing } from "./pairing.js";

let saved: Buffer | undefined;
let time = 0;
let pairing: ExtensionPairing;
let served: Awaited<ReturnType<typeof serveLink>>;
const store = { read: () => saved, write: (data: Buffer) => void (saved = data) };

beforeEach(async () => {
  saved = undefined;
  time = 1_000_000;
  pairing = new ExtensionPairing(store, undefined, () => time);
  served = await serveLink((port) => new ExtensionLink(pairing, port, () => undefined));
});
afterEach(() => served.stop());

const TAB = { tab: 7, address: "https://shop.example/", title: "Shop", visible: true, width: 900, height: 700 };

it("pairs once with a code, proves both sides, and lets the browser back in without it", async () => {
  const { code } = pairing.newCode();
  const chrome = new FakeExtension(served.port);
  expect(await chrome.connect(code)).toBe(true);
  expect(chrome.appProven).toBe(true);
  expect(pairing.list()).toMatchObject([{ browser: "chrome" }]);
  expect(JSON.stringify(pairing.list())).not.toContain(chrome.secret.toString("hex"));
  chrome.close();
  await vi.waitFor(() => expect(served.link.list()).toHaveLength(0));
  expect(await chrome.connect()).toBe(true);
  // Also after Ghosthands restarted.
  expect(new ExtensionPairing(store, undefined).list()).toHaveLength(1);
  // The code is used up.
  expect(await new FakeExtension(served.port).connect(code)).toBe(false);
});

it("lets nobody in with a wrong, old or often tried code", async () => {
  const wrong = new FakeExtension(served.port);
  expect(await wrong.connect("AAAA-BBBB-CCCC")).toBe(false);
  const old = pairing.newCode().code;
  time += 121_000;
  expect(await wrong.connect(old)).toBe(false);
  const { code } = pairing.newCode();
  for (let tries = 0; tries < 3; tries += 1) expect(await wrong.connect("AAAA-BBBB-CCCC")).toBe(false);
  expect(await wrong.connect(code)).toBe(false);
  expect(pairing.list()).toHaveLength(0);
}, 20_000);

it("lets nobody in who doesn't know the secret, or isn't an extension", async () => {
  const chrome = new FakeExtension(served.port);
  await chrome.connect(pairing.newCode().code);
  const other = new FakeExtension(served.port);
  other.id = chrome.id;
  other.secret = Buffer.alloc(32, 1);
  expect(await other.connect()).toBe(false);
  expect(other.refused).toContain("isn't paired");
  other.secret = chrome.secret;
  expect(await other.connect(undefined, "https://evil.example")).toBe(false);
  expect(served.link.list()).toHaveLength(1);
});

it("ends the link when the user takes it back, or when it says something odd", async () => {
  const chrome = new FakeExtension(served.port);
  await chrome.connect(pairing.newCode().code);
  chrome.raw('{"kind":"tabs","tabs":"all"}');
  await vi.waitFor(() => expect(chrome.closed).toBe(true));
  expect(await chrome.connect()).toBe(true);
  served.link.forget(chrome.id);
  await vi.waitFor(() => expect(chrome.closed).toBe(true));
  expect(await chrome.connect()).toBe(false);
});

it("gives an agent the tab the user handed over, once, and gives it back instead of closing it", async () => {
  const chrome = new FakeExtension(served.port, (ask) => (ask.kind === "cdp" ? { frameTree: { frame: { id: "MAIN" } } } : ask.kind === "open" ? { ...TAB, tab: 9 } : {}));
  await chrome.connect(pairing.newCode().code);
  chrome.say({ kind: "tabs", tabs: [{ ...TAB, tab: 6, visible: false }, TAB] });
  await vi.waitFor(() => expect(served.link.list()[0]?.tabs).toHaveLength(2));
  const own = new OwnBrowsers(() => served.link.list());
  await expect(own.open("firefox", true)).rejects.toThrow("Firefox isn't connected");
  const first = await own.open("chrome", true);
  expect(first.own?.size()).toEqual({ width: 900, height: 700 });
  expect(first.own?.visible()).toBe(true);
  expect((await own.open("chrome", true)).own?.visible()).toBe(false);
  // None is left, so the next one is new.
  const third = await own.open("chrome", true);
  await first.close();
  await third.close();
  expect(chrome.asked.filter(({ kind }) => kind !== "cdp")).toMatchObject([{ kind: "open" }, { kind: "release", tab: 7 }, { kind: "close", tab: 9 }]);
  expect(own.waiting("chrome")).toBe(1);
});

it("is over for the agent as soon as the user takes the tab back", async () => {
  const chrome = new FakeExtension(served.port, () => ({ frameTree: { frame: { id: "MAIN" } } }));
  await chrome.connect(pairing.newCode().code);
  chrome.say({ kind: "tabs", tabs: [TAB] });
  await vi.waitFor(() => expect(served.link.list()[0]?.tabs).toHaveLength(1));
  const tab = await new OwnBrowsers(() => served.link.list()).open("chrome", true);
  const gone = vi.fn<() => void>();
  tab.cdp.onClose(gone);
  chrome.say({ kind: "detached", tab: 7 });
  await vi.waitFor(() => expect(gone).toHaveBeenCalledTimes(1));
  await expect(tab.cdp.send("Input.insertText", { text: "x" })).rejects.toThrow("isn't handed over");
});
