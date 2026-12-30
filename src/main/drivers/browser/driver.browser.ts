import { createSocket } from "node:dgram";
import { networkInterfaces } from "node:os";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { placeOf } from "../../../shared/addresses.js";
import type { Action, Observation } from "../contract.js";
import { DriverHost, type ActionLogEntry, type HostRules } from "../host.js";
import { BrowserDriver } from "./driver.js";
import { launchBrowser } from "./launch.js";
import type { BrowserTabs } from "./tabs.js";
import { asked, csrfPosts, fetchPosts, page, path, port, posted, productPosts, profiles, searched, SECRET, startPages, stopPages } from "./test-pages.js";

beforeAll(startPages);
afterAll(stopPages);

/** This computer's address in the home network, where the same pages can be reached. */
const LAN = Object.values(networkInterfaces())
  .flatMap((list) => list ?? [])
  .find(({ address, family }) => family === "IPv4" && placeOf(address) === "home-network")?.address;

describe.skipIf(LAN === undefined)("a browser as users get it", () => {
  let session: BrowserTabs;
  const lan = (name: string): string => `http://${LAN ?? ""}:${port}${name}`;
  const go = async (address: string) => {
    const { stateId } = await session.observe({}).catch(() => ({ stateId: last }));
    last = stateId;
    return session.act({ stateId, actions: [{ do: "goto", address }], onStep: async () => undefined }, new AbortController().signal);
  };
  let last = "";
  beforeAll(async () => {
    session = (await new BrowserDriver(() => launchBrowser(path, profiles, { names: { "rebind.test": ["127.0.0.1"], "nas.test": [LAN ?? ""] } })).open("browser-1", "start")) as BrowserTabs;
  });
  afterAll(() => session.close());

  it("opens the home network, but not this computer or link-local addresses", async () => {
    for (const host of ["127.0.0.1", "127.1.2.3", "localhost", "a.localhost", "[::1]", "0.0.0.0", "169.254.169.254"]) {
      expect((await go(`http://${host}:${port}/form`)).steps[0]?.outcome).toBe("refused");
    }
    const result = await go(lan("/form"));
    expect(result.steps[0]?.outcome).toBe("done");
    expect(result.observation?.text).toContain("nothing yet");
  });

  it("can't get there through a redirect, a frame or a script", async () => {
    asked.length = 0;
    expect((await go(lan("/away"))).steps[0]?.outcome).toBe("failed");
    const result = await go(lan(`/reach?${port}`));
    expect(result.observation?.text).toContain(Array(6).fill("blocked").join(" "));
    expect(result.observation?.text).not.toContain("In frame");
    expect(asked.filter((host) => !host.startsWith(LAN ?? "?"))).toEqual([]);
  });

  it("sends nothing to a name that leads to this computer, whoever asks for it", async () => {
    asked.length = 0;
    const result = await go(`http://rebind.test:${port}/form`);
    expect(result.steps[0]).toMatchObject({ outcome: "failed", message: expect.stringContaining("rebind.test leads to this computer") });
    expect((await go(lan(`/to?http://rebind.test:${port}/form`))).steps[0]?.outcome).toBe("failed");
    const page = await go(lan(`/names?rebind.test:${port},127.0.0.1:${port}`));
    expect(page.observation?.text).toContain("blocked blocked blocked blocked");
    expect(page.observation?.text).not.toContain("In frame");
    expect(asked.filter((host) => !host.startsWith(LAN ?? "?"))).toEqual([]);
  });

  // Edge has no setting for this that works. All a page can send there are WebRTC's own packets.
  it.skipIf(/msedge/i.test(path))("sends no WebRTC packets to this computer either", async () => {
    const udp = createSocket("udp4");
    let packets = 0;
    udp.on("message", () => (packets += 1));
    await new Promise<void>((resolve) => void udp.bind(port, "127.0.0.1", resolve));
    await go(lan(`/names?127.0.0.1:${port}`));
    await new Promise((resolve) => void setTimeout(resolve, 3_000));
    udp.close();
    expect(packets).toBe(0);
  });

  it("opens another address in the home network only after going there", async () => {
    asked.length = 0;
    const page = await go(lan(`/names?nas.test:${port}`));
    expect(page.observation?.text).toContain("blocked blocked");
    expect(asked.filter((host) => host.includes("nas"))).toEqual([]);
    expect((await go(`http://nas.test:${port}/form`)).observation?.text).toContain("nothing yet");
  });
});

describe("the managed browser", () => {
  const ANNA = { id: "1", name: "anna" };
  const TAB = { kind: "browser", id: "browser-1" };
  let driver: BrowserDriver;
  let rules: Partial<HostRules>;
  let host: DriverHost;
  let now: Observation;
  let log: ActionLogEntry[] = [];

  beforeAll(async () => {
    driver = new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true }));
    host = new DriverHost({
      drivers: [driver],
      rules: {
        permission: async (question) => rules.permission?.(question) ?? true,
        risk: (context) => rules.risk?.(context),
        confirm: async () => false,
        watched: () => true,
        draw: async () => undefined,
        log: (entry) => void log.push(entry),
      },
    });
    rules = {};
    now = await look();
  });
  beforeEach(() => {
    rules = {};
    log = [];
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

  it("doesn't send the same form with the same content twice unless asked to again", async () => {
    const before = posted.length;
    await go("/form-post");
    expect(outcomes(await act({ do: "click", element: ref("Send form") }))).toEqual(["done"]);
    expect(posted).toHaveLength(before + 1);
    expect((await look()).text).toContain(`Received ${before + 1}`);
    await go("/form-post");
    const repeated = await act({ do: "click", element: ref("Send form") });
    expect(outcomes(repeated)).toEqual(["refused"]);
    expect(repeated.steps[0]?.message).toMatch(/already sent with the same content \d+ (?:second|seconds|minute|minutes) ago/);
    expect(repeated.steps[0]?.message).toContain("again: true");
    expect(posted).toHaveLength(before + 1);
    now = await look();
    expect(outcomes(await act({ do: "click", element: ref("Send form"), again: true }))).toEqual(["done"]);
    expect(posted).toHaveLength(before + 2);
    await go("/form-post");
    await act({ do: "fill", element: ref("Name"), text: "Grace" });
    expect(outcomes(await act({ do: "press", key: "Enter" }))).toEqual(["done"]);
    expect(posted).toHaveLength(before + 3);
    await go("/form-post");
    await act({ do: "fill", element: ref("Name"), text: "Grace" });
    expect(outcomes(await act({ do: "press", key: "Enter" }))).toEqual(["refused"]);
    expect(posted).toHaveLength(before + 3);
  });

  it("still blocks a post form whose csrf value changes on every load", async () => {
    const before = csrfPosts.length;
    await go("/csrf");
    expect(outcomes(await act({ do: "click", element: ref("Send order") }))).toEqual(["done"]);
    expect(csrfPosts).toHaveLength(before + 1);
    await go("/csrf");
    const repeated = await act({ do: "click", element: ref("Send order") });
    expect(outcomes(repeated)).toEqual(["refused"]);
    expect(repeated.steps[0]?.message).toMatch(/already sent with the same content/);
    expect(csrfPosts).toHaveLength(before + 1);
  });

  it("blocks a form without method that sends a fetch POST", async () => {
    const before = fetchPosts.length;
    await go("/fetch");
    expect(outcomes(await act({ do: "click", element: ref("Send") }))).toEqual(["done"]);
    expect(fetchPosts).toHaveLength(before + 1);
    now = await look();
    const repeated = await act({ do: "click", element: ref("Send") });
    expect(outcomes(repeated)).toEqual(["refused"]);
    expect(fetchPosts).toHaveLength(before + 1);
  });

  it("lets a GET search with sendBeacon analytics be repeated", async () => {
    const before = searched.length;
    await go("/search");
    expect(outcomes(await act({ do: "click", element: ref("Find") }))).toEqual(["done"]);
    expect(searched).toHaveLength(before + 1);
    await go("/search");
    expect(outcomes(await act({ do: "click", element: ref("Find") }))).toEqual(["done"]);
    expect(searched).toHaveLength(before + 2);
  });

  it("allows two product forms that differ only by a hidden id", async () => {
    const before = productPosts.length;
    await go("/products");
    const first = now.elements.filter((element) => element.role === "button" && element.name === "Add to cart");
    expect(first).toHaveLength(2);
    expect(outcomes(await act({ do: "click", element: first[0]?.ref ?? 0 }))).toEqual(["done"]);
    expect(productPosts).toHaveLength(before + 1);
    await go("/products");
    const second = now.elements.filter((element) => element.role === "button" && element.name === "Add to cart");
    expect(second).toHaveLength(2);
    expect(outcomes(await act({ do: "click", element: second[1]?.ref ?? 0 }))).toEqual(["done"]);
    expect(productPosts).toHaveLength(before + 2);
    expect(productPosts.slice(before).join(" ")).toContain("product_id=one");
    expect(productPosts.slice(before).join(" ")).toContain("product_id=two");
  });

  it("scrolls to a button and reaches into a frame from another site", async () => {
    await go("/shop/1");
    expect(outcomes(await act({ do: "click", element: ref("Far down") }, { do: "click", element: ref("In frame") }))).toEqual(["done", "done"]);
    now = await look();
    expect(now.text).toContain('"Reached"');
    expect(now.text).toContain('"Frame clicked"');
  });

  it("asks about the website of a frame before it is used, also for a key", async () => {
    await go("/shop/1");
    const scopes: (string | undefined)[] = [];
    rules = { permission: async ({ capability, scope }) => (capability === "control" && void scopes.push(scope), true) };
    await act({ do: "click", element: ref("In frame") });
    await act({ do: "press", key: "Space" });
    now = await look();
    await act({ do: "click", element: ref("Check out") });
    expect(scopes).toEqual([`localhost:${port}`, `localhost:${port}`, `127.0.0.1:${port}`]);
    rules = { permission: async ({ scope }) => scope !== `localhost:${port}` };
    now = await look();
    expect(outcomes(await act({ do: "click", element: ref("Frame clicked") }))).toEqual(["refused"]);
  });

  it("knows the words around a button that a search left out", async () => {
    await go("/shop/1");
    now = await look({ find: "Check out" });
    expect(now.elements).toHaveLength(1);
    let around: readonly string[] = [];
    rules = { risk: ({ step }) => void (around = step.around ?? []) };
    await act({ do: "click", element: ref("Check out") });
    expect(around).toContain("Your cart");
  });

  it("comes to rest again after a page with a frame", async () => {
    await go("/framed");
    expect(now.text).toContain("In frame");
    const result = await act({ do: "goto", address: page("/card") });
    expect(result.observation?.settled).toBe(true);
  });

  it("doesn't click what is covered", async () => {
    await go("/covered");
    const result = await act({ do: "click", element: ref("Under") });
    expect(outcomes(result)).toEqual(["stale"]);
    expect(result.steps[0]?.message).toContain("covers");
    expect((await look()).text).not.toContain('"hit"');
  });

  it("reports dialogs, downloads and file choosers instead of hanging, and shows a new tab", async () => {
    await go("/noisy");
    for (const [name, event] of [["Alert", "Hello"], ["Download", "notes.txt"], ["Upload", "file"]] as const) {
      now = await look();
      await act({ do: "click", element: ref(name) });
      expect(JSON.stringify(now.events ?? [])).toContain(event);
    }
    now = await look();
    await act({ do: "click", element: ref("Popup") });
    expect(now.text).toContain("/card");
    const [, popup] = now.tabs ?? [];
    expect(popup?.front).toBe(true);
    await act({ do: "close_tab", tab: popup?.id ?? 0 });
    expect(now.text).toContain("Popup");
    expect(now.tabs).toBeUndefined();
  });

  /** Clicks something that asks, and gives back what was asked. */
  async function dialogAfter(name: string) {
    await act({ do: "click", element: ref(name) });
    const { dialog } = now;
    if (dialog === undefined) throw new Error(`No dialog in:\n${now.text}`);
    return dialog;
  }
  const dialogLog = () => log.flatMap((entry) => (entry.phase === "dialog" ? [`${entry.type} ${entry.answer ?? "open"} ${entry.by ?? ""}`.trim()] : []));

  it("hands a question of the page to the agent, who answers it with the next call", async () => {
    await go("/ask");
    log = [];
    const start = Date.now();
    const dialog = await dialogAfter("Empty");
    expect(Date.now() - start).toBeLessThan(2_000);
    expect(dialog).toMatchObject({ kind: "confirm", message: "Empty the list?" });
    // Looking doesn't hang either, and other actions send nothing.
    expect((await look()).dialog).toEqual(dialog);
    expect(outcomes(await act({ do: "click", element: ref("Late", { ...now, elements: (await look()).elements.concat({ ref: 1, role: "button", name: "Late" }) }) }))).toEqual(["stale"]);
    now = await look();
    const result = await act({ do: "answer", dialog: dialog.id, accept: true });
    expect(outcomes(result)).toEqual(["done"]);
    expect((await look()).text).toContain('"confirm true"');
    expect(dialogLog()).toEqual(["confirm open", "confirm ok agent"]);
    expect(log.some((entry) => entry.phase === "sending" && entry.action === `answer ${dialog.id} confirm "Empty the list?" with OK`)).toBe(true);
  });

  it("binds an answer to the dialog and to a state that saw it", async () => {
    await go("/ask");
    const before = now.stateId;
    const first = await dialogAfter("Twice");
    const early = await host.act(ANNA, TAB, before, [{ do: "answer", dialog: first.id, accept: true }]);
    expect(outcomes(early)).toEqual(["stale"]);
    await act({ do: "answer", dialog: first.id, accept: true });
    const second = now.dialog;
    expect(second?.message).toBe("Second?");
    expect(outcomes(await act({ do: "answer", dialog: first.id, accept: true }))).toEqual(["stale"]);
    now = await look();
    await act({ do: "answer", dialog: second?.id ?? "", accept: false });
    expect((await look()).text).toContain('"twice truefalse"');
  });

  it("goes on in the same call after an answer, with the numbers from before", async () => {
    await go("/ask");
    const field = ref("Search");
    const { id } = await dialogAfter("Late");
    const result = await act({ do: "answer", dialog: id, accept: true }, { do: "fill", element: field, text: "tea" }, { do: "press", key: "Enter" }, { do: "press", key: "Tab" });
    // Enter asks again, so Tab isn't pressed.
    expect(outcomes(result)).toEqual(["done", "done", "done"]);
    expect(result).toMatchObject({ notRun: 1, stopped: { message: expect.stringContaining("asks something") } });
    await act({ do: "answer", dialog: now.dialog?.id ?? "", accept: true });
    expect((await look()).text).toContain('"enter true"');
    // Enter isn't stuck.
    now = await look();
    await act({ do: "fill", element: field, text: "milk" });
    expect((await look()).text).toContain('"milk"');
  });

  it("enters text in a prompt only when the agent says which, and never something secret", async () => {
    await go("/ask");
    const { id, suggested } = await dialogAfter("Name");
    expect(suggested).toBe("Nobody");
    expect(outcomes(await act({ do: "answer", dialog: id, accept: true }))).toEqual(["refused"]);
    now = await look();
    await act({ do: "answer", dialog: id, accept: true, text: "Ada" });
    now = await look();
    expect(now.text).toContain('"prompt Ada"');
    const code = await dialogAfter("Code");
    expect((await act({ do: "answer", dialog: code.id, accept: true, text: "x" })).steps[0]).toMatchObject({ outcome: "refused", message: expect.stringContaining("secret") });
    now = await look();
    await act({ do: "answer", dialog: code.id, accept: false });
    expect(log.some((entry) => JSON.stringify(entry).includes("Ada"))).toBe(false);
  });

  it("types nothing when clicking the field opens a dialog", async () => {
    await go("/ask");
    const field = ref("Trap");
    expect(outcomes(await act({ do: "fill", element: field, text: "abc" }))).toEqual(["stale"]);
    await act({ do: "answer", dialog: now.dialog?.id ?? "", accept: false });
    expect((await look()).text).not.toContain("abc");
  });

  it("cancels an open dialog on pause and when the agent goes on elsewhere", async () => {
    await go("/ask");
    await dialogAfter("Empty");
    await host.pause();
    host.resume();
    now = await look();
    expect(now.dialog).toBeUndefined();
    expect(now.text).toContain('"confirm false"');
    await dialogAfter("Empty");
    expect(outcomes(await act({ do: "goto", address: page("/form") }))).toEqual(["done"]);
    expect(now.text).toContain("nothing yet");
    expect(dialogLog()).toEqual(["confirm open", "confirm cancel paused", "confirm open", "confirm cancel left"]);
  });

  it("asks before it leaves a page that wants to be asked", async () => {
    await go("/unsaved");
    await act({ do: "fill", element: ref("Text"), text: "draft" });
    now = await look();
    await act({ do: "goto", address: page("/form") });
    expect(now.dialog?.kind).toBe("beforeunload");
    const start = Date.now();
    await act({ do: "answer", dialog: now.dialog?.id ?? "", accept: false });
    expect(Date.now() - start).toBeLessThan(2_000);
    now = await look();
    expect(now.text).toContain('"draft"');
    await act({ do: "goto", address: page("/form") });
    await act({ do: "answer", dialog: now.dialog?.id ?? "", accept: true });
    expect((await look()).text).toContain("nothing yet");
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
    expect(now.text).toContain("… 1940 more.");
    expect((await look({ all: true })).text).toContain('"Row 1500"');
    now = await look({ find: "Row 1999" });
    expect(now.text).toContain('"Row 1999"');
    expect(outcomes(await act({ do: "click", element: ref("Row 1999") }))).toEqual(["done"]);
  });

  it("quotes page text, so it can't pretend to be a line of its own", async () => {
    await go("/fake-lines");
    expect(now.text.split("\n").some((line) => line.startsWith("99 "))).toBe(false);
  });

  it("closes a browser that it started", async () => {
    const other = new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true }));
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

it("goes through a shop in one call by name, however busy its pages are", async () => {
  const session = await new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true })).open("browser-1", "start");
  const { signal } = new AbortController();
  const act = (stateId: string, ...actions: Action[]) => session.act({ stateId, actions, onStep: async () => undefined }, signal);
  try {
    const start = await act((await session.observe({}, signal)).stateId, { do: "goto", address: page("/busy") });
    const began = Date.now();
    const result = await act(start.observation?.stateId ?? "", ...([
        { do: "fill", element: "Search", text: "ghost lamp" },
        { do: "click", element: "Go", expect: "navigation" },
        { do: "click", element: "Ghost lamp", expect: "navigation" },
        { do: "click", element: "Add to cart" },
      ] satisfies Action[]));
    const took = Date.now() - began;
    expect(result.steps.map(({ outcome, message }) => message ?? outcome)).toEqual(["done", "done", "done", "done"]);
    expect(result.observation?.text).toContain("In your cart: 1 lamp");
    console.log(`shop in Chrome: ${took} ms`);
    expect(took).toBeLessThan(5_000);
    const lamp = result.observation?.stateId ?? "";
    expect((await act(lamp, { do: "click", element: "Remove" })).steps[0]).toMatchObject({ outcome: "failed", message: expect.stringContaining("Several match") });
    // A click that leads nowhere must not let the next name hit something on the old page.
    const stays = await act(lamp, { do: "click", element: "Add to cart", expect: "navigation" }, { do: "click", element: "Add to cart" });
    expect(stays).toMatchObject({ steps: [{ outcome: "done" }], stopped: expect.stringContaining("didn't change") });
  } finally {
    await session.close();
  }
});

it("clicks on a page that is still coming when the whole name is there", async () => {
  const session = await new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true })).open("browser-1", "start");
  const { signal } = new AbortController();
  const act = (stateId: string, ...actions: Action[]) => session.act({ stateId, actions, onStep: async () => undefined }, signal);
  try {
    const start = await act((await session.observe({}, signal)).stateId, { do: "goto", address: page("/busy") });
    const began = Date.now();
    const result = await act(start.observation?.stateId ?? "", { do: "goto", address: page("/pieces"), expect: "navigation" }, { do: "click", element: "Ghost lamp", expect: "navigation" }, { do: "click", element: "Order it", expect: "navigation" }, { do: "fill", element: "Name", text: "Ada" });
    expect(result.steps.map(({ outcome, message }) => message ?? outcome)).toEqual(["done", "done", "done", "done"]);
    expect(result.observation?.text).toContain("name Ada");
    // Both pages take 2.5 seconds each to end.
    expect(Date.now() - began).toBeLessThan(3_500);
    // The same button is on both pages, and the next page takes a while: only the one on the next page may be clicked.
    const late = await act(result.observation?.stateId ?? "", { do: "goto", address: page("/pieces"), expect: "navigation" }, { do: "click", element: "Late lamp", expect: "navigation" }, { do: "click", element: "Order" });
    expect(late.steps.map(({ outcome, message }) => message ?? outcome)).toEqual(["done", "done", "done"]);
    expect(late.observation?.text).toContain("right page");
    // An address the old page gives itself doesn't count as another page.
    const restless = await act(late.observation?.stateId ?? "", { do: "goto", address: page("/restless"), expect: "navigation" }, { do: "click", element: "Late lamp", expect: "navigation" }, { do: "click", element: "Order" });
    expect(restless.steps.map(({ outcome, message }) => message ?? outcome)).toEqual(["done", "done", "done"]);
    expect(restless.observation?.text).toContain("right page");
  } finally {
    await session.close();
  }
});

it("never clicks on a page that isn't drawn yet, where Chrome would drop the click", async () => {
  const session = await new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true })).open("browser-1", "start");
  const { signal } = new AbortController();
  try {
    const seen: boolean[] = [];
    for (let round = 0; round < 6; round += 1) {
      const { stateId } = await session.observe({}, signal);
      const actions: Action[] = [{ do: "goto", address: page("/busy-found"), expect: "navigation" }, { do: "click", element: "Ghost lamp", expect: "navigation" }, { do: "click", element: "Add to cart" }];
      const { observation } = await session.act({ stateId, actions, onStep: async () => undefined }, signal);
      seen.push(observation?.text.includes("In your cart: 1 lamp") === true);
    }
    expect(seen).toEqual(Array.from({ length: 6 }, () => true));
  } finally {
    await session.close();
  }
});

it("says where links lead without making a big page slower", async () => {
  const session = await new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true })).open("browser-1", "start");
  const { signal } = new AbortController();
  try {
    const { stateId } = await session.observe({}, signal);
    await session.act({ stateId, actions: [{ do: "goto", address: page("/big") }], onStep: async () => undefined }, signal);
    const took: number[] = [];
    let links: (string | undefined)[] = [];
    for (let round = 0; round < 5; round += 1) {
      const began = performance.now();
      const seen = await session.observe({ all: "helper" }, signal);
      took.push(performance.now() - began);
      links = seen.elements.filter(({ role }) => role === "link").map(({ address }) => address);
    }
    console.log("whole big page, ms:", took.map(Math.round).join(" "));
    expect(links).toHaveLength(260);
    expect(links[7]).toBe(page("/form?7"));
    expect(took.toSorted((a, b) => a - b)[2]).toBeLessThan(400);
  } finally {
    await session.close();
  }
});
