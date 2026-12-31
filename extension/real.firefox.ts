import { execFileSync, spawn, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import { BrowserDriver } from "../src/main/drivers/browser/driver.js";
import { page, startPages, stopPages } from "../src/main/drivers/browser/test-pages.js";
import type { Action, ActResult, Session } from "../src/main/drivers/contract.js";
import { serveLink } from "../src/main/extension/fake-extension.js";
import { ExtensionLink } from "../src/main/extension/link.js";
import { OwnBrowsers } from "../src/main/extension/own-browsers.js";
import { ExtensionPairing } from "../src/main/extension/pairing.js";

/** The real extension in a real Firefox with an empty profile, against the app's own side of the link. */
/** A busy computer needs longer than the usual second for a tab to load. */
const until = <T>(check: () => T | Promise<T>, timeout = 10_000) => vi.waitUntil(check, timeout);
const FIREFOX = ["C:/Program Files/Mozilla Firefox/firefox.exe", "/Applications/Firefox.app/Contents/MacOS/firefox", "/usr/bin/firefox"].find((place) => existsSync(place));
const PREFS = {
  "browser.shell.checkDefaultBrowser": false,
  "browser.startup.page": 0,
  "datareporting.policy.dataSubmissionEnabled": false,
  "app.update.disabledForTesting": true,
  "extensions.update.enabled": false,
  "network.captive-portal-service.enabled": false,
  "network.connectivity-service.enabled": false,
};
/** Added to the popup of a copy, because nothing from outside can open an extension's page in Firefox. */
const POPUP_TEST = (port: number): string => `const socket = new WebSocket("ws://127.0.0.1:${port}");
socket.onmessage = async ({ data }) => {
  const { id, message, address } = JSON.parse(data);
  const result = message ? await browser.runtime.sendMessage(message) : (await browser.tabs.query({})).findLast((tab) => tab.url === address)?.id;
  socket.send(JSON.stringify({ id, result }));
};`;
const { signal } = new AbortController();
const act = (session: Session, stateId: string, ...actions: Action[]): Promise<ActResult> =>
  session.act({ stateId, actions, onStep: async () => undefined }, signal);

describe.skipIf(FIREFOX === undefined)("the extension in Firefox", () => {
  const folder = mkdtempSync(join(tmpdir(), "ghosthands-firefox-extension-"));
  const pairing = new ExtensionPairing({ read: () => undefined, write: () => undefined }, undefined);
  let firefox: ReturnType<typeof spawn>;
  let socket: WebSocket;
  let served: Awaited<ReturnType<typeof serveLink>>;
  let driver: BrowserDriver;
  const tests = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  let popup: WebSocket;
  let lastId = 0;

  function bidi<T>(method: string, params: object = {}): Promise<T> {
    lastId += 1;
    const id = lastId;
    return new Promise((resolve, reject) => {
      const answer = (data: Buffer): void => {
        const message = JSON.parse(data.toString("utf8")) as { id?: number; type: string; result: T; message?: string };
        if (message.id !== id) return;
        socket.off("message", answer);
        if (message.type === "error") reject(new Error(message.message));
        else resolve(message.result);
      };
      socket.on("message", answer);
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  function inPopup<T>(what: object): Promise<T> {
    lastId += 1;
    const id = lastId;
    return new Promise((resolve) => {
      const answer = (data: Buffer): void => {
        const message = JSON.parse(data.toString("utf8")) as { id: number; result: T };
        if (message.id !== id) return;
        popup.off("message", answer);
        resolve(message.result);
      };
      popup.on("message", answer);
      popup.send(JSON.stringify({ id, ...what }));
    });
  }
  const ask = <T>(message: object): Promise<T> => inPopup<T>({ message });
  const handed = () => served.link.list()[0]?.tabs ?? [];

  async function handOver(address: string): Promise<{ readonly tab: number; readonly context: string }> {
    const { context } = await bidi<{ context: string }>("browsingContext.create", { type: "tab" });
    await bidi("browsingContext.navigate", { context, url: address, wait: "complete" });
    const tab = await inPopup<number>({ address });
    expect(await ask({ ghosthandsPopup: "handOver", tabId: tab })).not.toHaveProperty("error");
    await until(() => handed().length === 1);
    return { tab, context };
  }

  beforeAll(async () => {
    execFileSync(process.execPath, [join(import.meta.dirname, "build.ts")], { stdio: "ignore" });
    await startPages();
    served = await serveLink((port) => new ExtensionLink(pairing, port, () => undefined));
    const profile = join(folder, "profile");
    mkdirSync(profile);
    writeFileSync(join(profile, "user.js"), Object.entries(PREFS).map(([name, value]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});`).join("\n"));
    firefox = spawn(FIREFOX ?? "", ["-profile", profile, "-no-remote", "--headless", "--remote-debugging-port=0"], { stdio: "ignore", windowsHide: true });
    const info = join(profile, "WebDriverBiDiServer.json");
    const port = await until(() => (existsSync(info) ? (JSON.parse(readFileSync(info, "utf8") || "{}") as { ws_port?: number }).ws_port : undefined), 30_000);
    socket = new WebSocket(`ws://127.0.0.1:${port}/session`);
    await new Promise((resolve) => void socket.once("open", resolve));
    await bidi("session.new", { capabilities: {} });
    const copy = join(folder, "extension");
    cpSync(join(import.meta.dirname, "dist", "firefox"), copy, { recursive: true });
    writeFileSync(join(copy, "test.js"), POPUP_TEST((tests.address() as AddressInfo).port));
    appendFileSync(join(copy, "popup.html"), '<script src="test.js"></script>');
    appendFileSync(join(copy, "background.js"), '\nbrowser.tabs.create({ url: "popup.html" });');
    const connected = new Promise<WebSocket>((resolve) => void tests.once("connection", resolve));
    await bidi("webExtension.install", { extensionData: { type: "path", path: copy } });
    popup = await connected;
    await ask({ ghosthandsPopup: "setPort", port: served.port });
    await ask({ ghosthandsPopup: "pair", code: pairing.newCode().code });
    await until(() => served.link.list().length === 1, 15_000);
    const own = new OwnBrowsers(() => served.link.list());
    driver = new BrowserDriver((start) => {
      if (start === undefined || !("own" in start)) throw new Error("Only the user's own browser here.");
      return own.open(start.own, start.handed);
    });
  });
  afterAll(async () => {
    served?.stop();
    stopPages();
    socket?.close();
    tests.close();
    // Firefox on Windows has helpers of its own that outlive the first process.
    if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(firefox.pid), "/T", "/F"], { stdio: "ignore" });
    else firefox.kill();
    await new Promise((resolve) => void setTimeout(resolve, 500));
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  it("fills and clicks in a tab the user hands over, and gives it back", async () => {
    await handOver(page("/form"));
    driver.choose("browser-1", { own: "firefox", handed: true });
    const session = await driver.open("browser-1", "start");
    const seen = await session.observe({}, signal);
    expect(seen.scope).toBe(new URL(page("/")).host);
    const ref = (name: string): number => seen.elements.find((element) => element.name === name && element.role !== "text")?.ref ?? 0;
    const result = await act(session, seen.stateId, { do: "fill", element: ref("Name"), text: "Ada" }, { do: "select", element: ref("Size"), option: "Medium" }, { do: "click", element: ref("Terms") });
    expect(result.steps).toEqual([{ outcome: "done" }, { outcome: "done" }, { outcome: "done" }]);
    expect((await session.observe({}, signal)).text).toContain("terms true");
    const { picture } = await session.observe({ picture: true }, signal);
    expect(Buffer.from(picture?.data ?? []).subarray(0, 2).toString("hex")).toBe("ffd8");
    await session.close();
    await until(() => handed().length === 0);
  });

  it("opens a tab, goes to an address and back, and refuses a number of the page before", async () => {
    driver.choose("browser-1", { own: "firefox", handed: false });
    const session = await driver.open("browser-1", "start");
    const first = await session.observe({}, signal);
    const opened = await act(session, first.stateId, { do: "goto", address: page("/form") });
    expect(opened.steps[0]?.outcome).toBe("done");
    const form = opened.observation;
    expect(form?.text).toContain("nothing yet");
    const next = await act(session, form?.stateId ?? "", { do: "goto", address: page("/shop/1") });
    expect(next.observation?.text).toContain("Your cart");
    expect((await act(session, form?.stateId ?? "", { do: "click", element: form?.elements[0]?.ref ?? 0 })).steps[0]?.outcome).toBe("stale");
    // A password is never handed over.
    expect(next.observation?.text).not.toContain("hunter2");
    const show = await act(session, next.observation?.stateId ?? "", { do: "goto", address: page("/show") });
    expect((await session.observe({ picture: true }, signal)).picture).toBeDefined();
    const button = show.observation?.elements.find(({ name }) => name === "Show")?.ref ?? 0;
    await act(session, show.observation?.stateId ?? "", { do: "click", element: button });
    // Now the field shows the password, and so would a picture.
    const shown = await session.observe({ picture: true }, signal);
    expect(shown.picture).toBeUndefined();
    expect(shown.text).not.toContain("hunter2");
    await session.close();
    await until(() => handed().length === 0);
  });

  it("reads pages in one call with what text, product, links and find", async () => {
    driver.choose("browser-1", { own: "firefox", handed: false });
    const session = await driver.open("browser-1", "start");
    const read = session.read;
    expect(read).toBeDefined();
    if (read === undefined) return;
    const steps: string[] = [];
    const text = await read.call(
      session,
      { addresses: [page("/article"), page("/captcha"), page("/empty")], what: "text", onStep: async (step) => void steps.push(step.address) },
      signal,
    );
    expect(steps).toEqual([page("/article"), page("/captcha"), page("/empty")]);
    expect(text.pages).toHaveLength(3);
    expect(text.pages[0]).toMatchObject({
      address: page("/article"),
      title: "Reading test",
      published: "2026-01-02T03:04:05Z",
      changed: "2026-01-03T04:05:06Z",
      what: "text",
    });
    expect(text.pages[0]?.text).toContain("# A short article");
    expect(text.pages[0]?.text).toContain("| Name | Count |");
    for (const secret of ["FORM-SECRET", "HIDDEN-INPUT-SECRET", "TEXTAREA-SECRET", "Cookie banner secret", "Menu secret", "Advert secret", "Footer secret", "SCRIPT-SECRET"]) {
      expect(text.pages[0]?.text).not.toContain(secret);
    }
    expect(text.pages[1]?.challenge).toMatchObject({ kind: "captcha" });
    expect(text.pages[2]?.text).toBe("");

    const products = await read.call(session, { addresses: [page("/product"), page("/offers")], what: "product", onStep: async () => undefined }, signal);
    expect(products.pages[0]?.products).toEqual([
      { name: "Halo Lamp", brand: "Glow", price: "19.90", currency: "EUR", condition: "new", inStock: true, seller: "Lamp Store", rating: "4.7", ratings: "55" },
    ]);
    expect(products.pages[1]?.products).toHaveLength(2);
    expect(products.pages[1]?.products?.[1]).toMatchObject({ price: "11.50", condition: "used", inStock: false, seller: "Resale" });

    const links = await read.call(session, { addresses: [page("/results")], what: "links", onStep: async () => undefined }, signal);
    expect(links.pages[0]?.links?.map((link) => `${link.name} -> ${link.address}`)).toEqual([
      `Halo lamp -> ${page("/shop?item=1")}`,
      "Blue lamp -> https://example.test/item/2?color=blue",
    ]);

    const found = await read.call(session, { addresses: [page("/article")], what: "find", find: "paragraph", onStep: async () => undefined }, signal);
    expect(found.pages[0]?.matches?.join(" ")).toContain("First paragraph");
    expect(found.pages[0]?.matches?.join(" ")).not.toContain("Second item");

    const hostile = await read.call(session, { addresses: [page("/hostile")], what: "text", onStep: async () => undefined }, signal);
    const hostileText = JSON.stringify(hostile.pages[0]);
    expect(hostileText).toContain("The real visible paragraph.");
    for (const secret of ["HOSTILE-HIDDEN-SECRET", "HOSTILE-TEXTAREA-SECRET", "HOSTILE-HIDDEN-DIV", "HOSTILE-TEMPLATE-SECRET", "HOSTILE-SCRIPT-SECRET", "HACKED"]) {
      expect(hostileText).not.toContain(secret);
    }

    const current = await read.call(session, { what: "text", onStep: async () => undefined }, signal);
    expect(current.pages[0]?.text).toContain("Hostile text");
    await session.close();
    await until(() => handed().length === 0);
  }, 40_000);

  it("reads lists, waits for results in waves and reads the page behind a consent dialog", async () => {
    driver.choose("browser-1", { own: "firefox", handed: false });
    const session = await driver.open("browser-1", "start");
    const read = session.read;
    expect(read).toBeDefined();
    if (read === undefined) return;
    const list = await read.call(session, { addresses: [page("/list")], what: "list", onStep: async () => undefined }, signal);
    expect(list.pages[0]?.list?.map((row) => row.name)).toEqual(["Halo Lamp", "Glow Lamp", "Pocket Lamp", "Floor Lamp", "Pendant Lamp"]);
    expect(list.pages[0]?.list?.[0]?.address).toBe(page("/item/1"));
    expect(list.pages[0]?.list?.[0]?.text).toContain("49,95 €");
    expect(list.pages[0]?.list?.[1]?.ad).toBe(true);
    expect(list.pages[0]?.list?.[1]?.name).not.toContain("ALT-SECRET");
    expect(list.pages[0]?.list?.[4]?.address).toBeUndefined();

    const logos = await read.call(session, { addresses: [page("/logo-offers")], what: "list", onStep: async () => undefined }, signal);
    expect(logos.pages[0]?.list?.map((row) => row.name)).toEqual(["Halo Desk Lamp", "Pocket Lamp", "Floor Lamp"]);
    expect(logos.pages[0]?.list?.[0]?.text).toContain("Galaxus");

    const waves = await read.call(session, { addresses: [page("/waves")], what: "list", onStep: async () => undefined }, signal);
    expect(waves.pages[0]?.list?.map((row) => row.name)).toEqual(Array.from({ length: 10 }, (_, index) => `Result ${index + 1}`));

    const links = await read.call(session, { addresses: [page("/waves")], what: "links", onStep: async () => undefined }, signal);
    expect(links.pages[0]?.links?.map((link) => link.name)).toEqual(Array.from({ length: 10 }, (_, index) => `Result ${index + 1}`));

    const product = await read.call(session, { addresses: [page("/waves-product")], what: "product", onStep: async () => undefined }, signal);
    expect(product.pages[0]?.products?.map((row) => row.price)).toEqual(["19.90", "21.00", "22.50"]);

    const consent = await read.call(session, { addresses: [page("/consent")], what: "text", onStep: async () => undefined }, signal);
    expect(consent.pages[0]?.dialog).toBe("cookies");
    expect(consent.pages[0]?.text).toContain("Halo lamp from 99,95 €");
    for (const secret of ["DIALOG-SECRET-TEXT", "CSS-HIDDEN-CLASS-SECRET", "CSS-HIDDEN-INLINE-SECRET", "HIDDEN-ATTR-SECRET"]) {
      expect(consent.pages[0]?.text).not.toContain(secret);
    }

    const consentList = await read.call(session, { addresses: [page("/consent")], what: "list", onStep: async () => undefined }, signal);
    expect(consentList.pages[0]?.dialog).toBe("cookies");
    expect(consentList.pages[0]?.list?.map((row) => row.name)).toEqual(["Halo Lamp", "Pocket Lamp", "Floor Lamp"]);
    await session.close();
    await until(() => handed().length === 0);
  }, 60_000);

  it("looks again at a forwarding page and follows the front tab", async () => {
    driver.choose("browser-1", { own: "firefox", handed: false });
    const session = await driver.open("browser-1", "start");
    const read = session.read;
    expect(read).toBeDefined();
    if (read === undefined) return;
    const warned = Date.now();
    const forwarded = await read.call(session, { addresses: [page("/forward")], what: "text", onStep: async () => undefined }, signal);
    expect(forwarded.pages[0]).toMatchObject({ address: page("/forwarded"), title: "Forwarded page" });
    expect(forwarded.pages[0]?.text).toContain("Real content arrived");
    expect(Date.now() - warned).toBeGreaterThanOrEqual(450);
    const fast = await read.call(session, { addresses: [page("/forward-fast")], what: "text", onStep: async () => undefined }, signal);
    expect(fast.pages[0]).toMatchObject({ address: page("/forwarded"), title: "Forwarded page" });
    expect(fast.pages[0]?.text).toContain("Real content arrived");
    const forwardedList = await read.call(session, { addresses: [page("/forward-list")], what: "list", onStep: async () => undefined }, signal);
    expect(forwardedList.pages[0]?.list?.map((row) => row.name)).toEqual(["Halo Lamp", "Glow Lamp", "Pocket Lamp", "Floor Lamp", "Pendant Lamp"]);
    const emptyBegan = Date.now();
    const empty = await read.call(session, { addresses: [page("/empty")], what: "text", onStep: async () => undefined }, signal);
    expect(empty.pages[0]?.text).toBe("");
    expect(Date.now() - emptyBegan).toBeLessThan(4_900);
    await session.close();
    await until(() => handed().length === 0);
  }, 40_000);

  it("waits for the document, script-drawn content and hidden styles, and reads /big quickly", async () => {
    driver.choose("browser-1", { own: "firefox", handed: false });
    const session = await driver.open("browser-1", "start");
    const read = session.read;
    expect(read).toBeDefined();
    if (read === undefined) return;
    const pieces = await read.call(session, { addresses: [page("/pieces")], what: "text", onStep: async () => undefined }, signal);
    expect(pieces.pages[0]?.text).toContain("Ghost lamp");
    expect(pieces.pages[0]?.text).toContain("The end");

    const lateBegan = Date.now();
    const late = await read.call(session, { addresses: [page("/late-content")], what: "text", onStep: async () => undefined }, signal);
    expect(late.pages[0]?.text).toContain("Late article");
    expect(Date.now() - lateBegan).toBeGreaterThanOrEqual(600);

    const hidden = await read.call(session, { addresses: [page("/hidden-style")], what: "text", onStep: async () => undefined }, signal);
    const hiddenText = hidden.pages[0]?.text ?? "";
    expect(hiddenText).toContain("Visible heading");
    expect(hiddenText).toContain("Real visible text.");
    for (const secret of ["GONE-CLASS-SECRET", "GONE-WRAPPER-SECRET", "INVISIBLE-SECRET", "TRANSPARENT-SECRET", "OFFSCREEN-SECRET", "ZERO-SECRET", "TINY-SECRET", "SR-ONLY-SECRET", "PATCHED"]) {
      expect(hiddenText).not.toContain(secret);
    }

    const shop = await read.call(session, { addresses: [page("/de-shop")], what: "product", onStep: async () => undefined }, signal);
    expect(shop.pages[0]?.products).toEqual([{}]);
    expect(shop.pages[0]?.seenPrices?.join(" ")).toContain("49,95€");

    const big = await read.call(session, { addresses: [page("/big")], what: "text", onStep: async () => undefined }, signal);
    // The time printed is measured on the next test as well; this one only checks the result.
    expect(big.pages[0]?.text).toContain("Lamp 259");
    await session.close();
    await until(() => handed().length === 0);
  }, 60_000);

  it("does not keep waiting forever on a page that never rests", async () => {
    driver.choose("browser-1", { own: "firefox", handed: false });
    const session = await driver.open("browser-1", "start");
    const read = session.read;
    expect(read).toBeDefined();
    if (read === undefined) return;
    const began = Date.now();
    const result = await read.call(session, { addresses: [page("/endless")], what: "text", onStep: async () => undefined }, signal);
    expect(result.pages[0]?.text).toContain("Changing");
    expect(Date.now() - began).toBeGreaterThanOrEqual(2_500);
    expect(Date.now() - began).toBeLessThan(6_500);
    await session.close();
    await until(() => handed().length === 0);
  }, 30_000);

  it("measures /big read time in Firefox", async () => {
    driver.choose("browser-1", { own: "firefox", handed: false });
    const session = await driver.open("browser-1", "start");
    const read = session.read;
    expect(read).toBeDefined();
    if (read === undefined) return;
    await read.call(session, { addresses: [page("/form")], what: "text", onStep: async () => undefined }, signal);
    const began = Date.now();
    const result = await read.call(session, { addresses: [page("/big")], what: "text", onStep: async () => undefined }, signal);
    console.log(`big Firefox: ${Date.now() - began} ms`);
    expect(result.pages[0]?.text).toContain("Lamp 259");
    await new Promise((resolve) => void setTimeout(resolve, 200));
    const currentBegan = Date.now();
    const current = await read.call(session, { what: "text", onStep: async () => undefined }, signal);
    const currentTook = Date.now() - currentBegan;
    console.log(`big Firefox current: ${currentTook} ms`);
    expect(currentTook).toBeLessThan(150);
    expect(current.pages[0]?.text).toContain("Lamp 259");
    await session.close();
    await until(() => handed().length === 0);
  }, 30_000);

  it("keeps the agent's cursor on every page until the agent is done", async () => {
    const { tab, context } = await handOver(page("/form"));
    const cursors = async (): Promise<number> => {
      const { result } = await bidi<{ result: { value: number } }>("script.evaluate", {
        expression: "document.querySelectorAll(':root > [popover=manual][aria-hidden=true]').length", target: { context }, awaitPromise: false,
      });
      return result.value;
    };
    await served.link.list()[0]?.ask({ kind: "cursor", tab, at: { x: 50, y: 60 }, label: "anna", color: "#7cf2c4" });
    await until(async () => (await cursors()) === 1);
    for (const name of ["/busy", "/shop/1"]) {
      await bidi("browsingContext.navigate", { context, url: page(name), wait: "interactive" });
      await until(async () => (await cursors()) === 1, 1_000);
    }
    await ask({ ghosthandsPopup: "takeBack", tabId: tab });
    expect(await cursors()).toBe(1);
    await until(async () => (await cursors()) === 0, 2_000);
    await until(() => handed().length === 0);
  });

  it("goes through a shop in one call by name, however busy its pages are", async () => {
    driver.choose("browser-1", { own: "firefox", handed: false });
    const session = await driver.open("browser-1", "start");
    const first = await session.observe({}, signal);
    const start = await act(session, first.stateId, { do: "goto", address: page("/busy") });
    const began = Date.now();
    const result = await act(session, start.observation?.stateId ?? "", ...([
      { do: "fill", element: "Search", text: "ghost lamp" },
      { do: "click", element: "Go", expect: "navigation" },
      { do: "click", element: "Ghost lamp", expect: "navigation" },
      { do: "click", element: "Add to cart" },
    ] satisfies Action[]));
    const took = Date.now() - began;
    expect(result.steps.map(({ outcome, message }) => message ?? outcome)).toEqual(["done", "done", "done", "done"]);
    expect(result.observation?.text).toContain("In your cart: 1 lamp");
    console.log(`shop in Firefox: ${took} ms`);
    expect(took).toBeLessThan(5_000);
    const lamp = result.observation?.stateId ?? "";
    expect((await act(session, lamp, { do: "click", element: "Remove" })).steps[0]).toMatchObject({ outcome: "failed", message: expect.stringContaining("Several match") });
    // A click that leads nowhere must not let the next name hit something on the old page.
    const stays = await act(session, lamp, { do: "click", element: "Add to cart", expect: "navigation" }, { do: "click", element: "Add to cart" });
    expect(stays).toMatchObject({ steps: [{ outcome: "done" }], stopped: expect.stringContaining("didn't change") });
    await session.close();
    await until(() => handed().length === 0);
  }, 40_000);

  it("clicks on a page that is still coming when the whole name is there", async () => {
    driver.choose("browser-1", { own: "firefox", handed: false });
    const session = await driver.open("browser-1", "start");
    const start = await act(session, (await session.observe({}, signal)).stateId, { do: "goto", address: page("/busy") });
    const began = Date.now();
    const result = await act(session, start.observation?.stateId ?? "", { do: "goto", address: page("/pieces"), expect: "navigation" }, { do: "click", element: "Ghost lamp", expect: "navigation" }, { do: "click", element: "Order it", expect: "navigation" }, { do: "fill", element: "Name", text: "Ada" });
    expect(result.steps.map(({ outcome, message }) => message ?? outcome)).toEqual(["done", "done", "done", "done"]);
    expect(result.observation?.text).toContain("name Ada");
    // Both pages take 2.5 seconds each to end.
    expect(Date.now() - began).toBeLessThan(3_500);
    // The same button is on both pages, and the next page takes a while: only the one on the next page may be clicked.
    const late = await act(session, result.observation?.stateId ?? "", { do: "goto", address: page("/pieces"), expect: "navigation" }, { do: "click", element: "Late lamp", expect: "navigation" }, { do: "click", element: "Order" });
    expect(late.steps.map(({ outcome, message }) => message ?? outcome)).toEqual(["done", "done", "done"]);
    expect(late.observation?.text).toContain("right page");
    // An address the old page gives itself doesn't count as another page.
    const restless = await act(session, late.observation?.stateId ?? "", { do: "goto", address: page("/restless"), expect: "navigation" }, { do: "click", element: "Late lamp", expect: "navigation" }, { do: "click", element: "Order" });
    expect(restless.steps.map(({ outcome, message }) => message ?? outcome)).toEqual(["done", "done", "done"]);
    expect(restless.observation?.text).toContain("right page");
    await session.close();
    await until(() => handed().length === 0);
  }, 40_000);

  it("stays connected and keeps the tab when nothing happens for longer than Firefox lets a page idle", async () => {
    const { tab } = await handOver(page("/form"));
    let lost = 0;
    const watch = setInterval(() => void (handed().length === 1 || (lost += 1)), 250);
    await new Promise((resolve) => void setTimeout(resolve, 45_000));
    clearInterval(watch);
    expect(lost).toBe(0);
    expect(handed().map((item) => item.tab)).toEqual([tab]);
    await ask({ ghosthandsPopup: "takeBack", tabId: tab });
    await until(() => handed().length === 0);
  }, 60_000);

  it("ends when the user takes the tab back or closes it", async () => {
    const { context } = await handOver(page("/form"));
    driver.choose("browser-1", { own: "firefox", handed: true });
    const session = await driver.open("browser-1", "start");
    await session.observe({}, signal);
    await bidi("browsingContext.close", { context });
    await until(() => !session.connected());
    await expect(session.observe({}, signal)).rejects.toThrow("handed over");
  });
});
