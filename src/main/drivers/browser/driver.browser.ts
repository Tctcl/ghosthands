import { createSocket } from "node:dgram";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFailed, onTestFinished, vi } from "vitest";
import { placeOf } from "../../../shared/addresses.js";
import { browserPage, startTake, type BrowserPageTarget } from "../../../../scripts/take/take.ts";
import type { Action, Observation } from "../contract.js";
import { DriverHost, type ActionLogEntry, type HostRules } from "../host.js";
import { BrowserDriver } from "./driver.js";
import { launchBrowser } from "./launch.js";
import type { BrowserTabs } from "./tabs.js";
import { asked, csrfPosts, fetchPosts, page, path, port, posted, productPosts, profiles, searched, SECRET, startPages, stopPages } from "./test-pages.js";

beforeAll(startPages);
afterAll(stopPages);

async function startTakeForBrowser(target: BrowserPageTarget | undefined, title: string, id: string, caption: string, detail: string): Promise<void> {
  const take = startTake({ title, area: "browser" });
  const scene = take.scene(id, caption, { detail });
  if (target === undefined) throw new Error("No browser is running for the take.");
  const recording = browserPage(target);
  await recording.start();
  onTestFailed(() => scene.fail());
  onTestFinished(async () => {
    try {
      take.clip(scene, await recording.stop());
    } finally {
      take.finish();
    }
  });
}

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
  /** The page checks a few hosts by itself. Wait until it wrote all its answers, with a limit. */
  const checked = async (): Promise<Observation> => {
    const until = Date.now() + 15_000;
    for (;;) {
      const seen = await session.observe({});
      if (!seen.text.includes('"trying"') || Date.now() >= until) return seen;
      await new Promise((resolve) => void setTimeout(resolve, 100));
    }
  };
  beforeAll(async () => {
    session = (await new BrowserDriver(() => launchBrowser(path, profiles, { names: { "rebind.test": ["127.0.0.1"], "nas.test": [LAN ?? ""] } }, undefined, undefined, false, 60_000)).open("browser-1", "start")) as BrowserTabs;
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
    await go(lan(`/reach?${port}`));
    const result = await checked();
    expect(result.text).toContain(Array(6).fill("blocked").join(" "));
    expect(result.text).not.toContain("In frame");
    expect(asked.filter((host) => !host.startsWith(LAN ?? "?"))).toEqual([]);
  });

  it("sends nothing to a name that leads to this computer, whoever asks for it", async () => {
    asked.length = 0;
    const result = await go(`http://rebind.test:${port}/form`);
    expect(result.steps[0]).toMatchObject({ outcome: "failed", message: expect.stringContaining("rebind.test leads to this computer") });
    expect((await go(lan(`/to?http://rebind.test:${port}/form`))).steps[0]?.outcome).toBe("failed");
    await go(lan(`/names?rebind.test:${port},127.0.0.1:${port}`));
    const page = await checked();
    expect(page.text).toContain("blocked blocked blocked blocked");
    expect(page.text).not.toContain("In frame");
    expect(asked.filter((host) => !host.startsWith(LAN ?? "?"))).toEqual([]);
  });

  // Edge has no setting for this that works. All a page can send there are WebRTC's own packets.
  it.skipIf(/msedge/i.test(path))("sends no WebRTC packets to this computer either", async () => {
    const udp = createSocket("udp4");
    let packets = 0;
    udp.on("message", () => (packets += 1));
    await new Promise<void>((resolve, reject) => {
      udp.once("error", reject);
      udp.bind(0, "127.0.0.1", () => {
        udp.off("error", reject);
        resolve();
      });
    });
    const bound = udp.address();
    const udpPort = typeof bound === "string" ? port : bound.port;
    await go(lan(`/names?127.0.0.1:${udpPort}`));
    await checked();
    await new Promise((resolve) => void setTimeout(resolve, 3_000));
    udp.close();
    expect(packets).toBe(0);
  });

  it("opens another address in the home network only after going there", async () => {
    asked.length = 0;
    await go(lan(`/names?nas.test:${port}`));
    const page = await checked();
    expect(page.text).toContain("blocked blocked");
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
    driver = new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true }, undefined, undefined, false, 60_000));
    host = new DriverHost({
      drivers: [driver],
      rules: {
        permission: async (question) => rules.permission?.(question) ?? true,
        risk: (context) => rules.risk?.(context),
        confirm: async () => false,
        watched: () => true,
        draw: async (context) => rules.draw?.(context),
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
  /** A frame from another site can arrive a moment after the page around it. Look again until it is there, with a limit. */
  async function lookUntil(name: string, limitMs = 10_000): Promise<void> {
    const until = Date.now() + limitMs;
    for (;;) {
      now = await look();
      if (now.elements.some((element) => element.name === name) || Date.now() >= until) return;
      await new Promise((resolve) => void setTimeout(resolve, 100));
    }
  }

  it("fills, picks, ticks and presses in one call and answers with the changes only", async () => {
    await go("/form");
    await startTakeForBrowser(driver.takeTarget(TAB.id), "Fill a form in one call", "form-fill", "Fill a form in one call", "Select, tick, type and press without a round trip");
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
    await lookUntil("In frame");
    await startTakeForBrowser(driver.takeTarget(TAB.id), "Reach across a page", "scroll-frame", "Scroll to a button and click inside a frame", "One call reaches both");
    expect(outcomes(await act({ do: "click", element: ref("Far down") }, { do: "click", element: ref("In frame") }))).toEqual(["done", "done"]);
    now = await look();
    expect(now.text).toContain('"Reached"');
    expect(now.text).toContain('"Frame clicked"');
  });

  it("asks about the website of a frame before it is used, also for a key", async () => {
    await go("/shop/1");
    await lookUntil("In frame");
    const scopes: (string | undefined)[] = [];
    rules = { permission: async ({ capability, scope }) => (capability === "control" && void scopes.push(scope), true) };
    await act({ do: "click", element: "In frame" });
    await act({ do: "press", key: "Space" });
    now = await look();
    await act({ do: "click", element: ref("Check out") });
    expect(scopes).toEqual([`localhost:${port}`, `localhost:${port}`, `127.0.0.1:${port}`]);
    rules = { permission: async ({ scope }) => scope !== `localhost:${port}` };
    now = await look();
    expect(outcomes(await act({ do: "click", element: ref("Frame clicked") }))).toEqual(["refused"]);
  });

  it("asks about the frame's website for a key even when nothing in the frame has the focus", async () => {
    await go("/around-blurring");
    await lookUntil("Let go");
    const scopes: (string | undefined)[] = [];
    rules = { permission: async ({ capability, scope }) => (capability === "control" && void scopes.push(scope), true) };
    await act({ do: "click", element: ref("Let go") });
    await act({ do: "press", key: "x" });
    expect(scopes).toEqual([`localhost:${port}`, `localhost:${port}`]);
  });

  it("doesn't press a key when the focus moved while the question was open", async () => {
    await go("/moving-focus");
    await act({ do: "click", element: ref("First") });
    rules = { permission: () => new Promise((resolve) => setTimeout(() => resolve(true), 2_000)) };
    expect(outcomes(await act({ do: "press", key: "x" }))).toEqual(["stale"]);
    rules = {};
    expect((await look()).text).not.toContain("typed");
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
    await lookUntil("In frame");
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
    now = await look();
    await act({ do: "click", element: ref("Password") });
    expect(await driver.describeFocused("browser-1")).toMatchObject({ role: "textbox", name: "Password", secret: true });
  });

  it("describes the control under a point, from a span, image, label, icon or another site's frame", async () => {
    await go("/pressable");
    await vi.waitFor(async () => {
      expect(await driver.describeAt("browser-1", { x: 60, y: 220 })).toEqual({ role: "textbox", name: "Frame field" });
      expect(await driver.describeAt("browser-1", { x: 60, y: 300 })).toEqual({ role: "textbox", name: "Same field" });
    }, 8_000);
    expect(await driver.describeAt("browser-1", { x: 100, y: 20 })).toEqual({ role: "button", name: "Inner button" });
    expect(await driver.describeAt("browser-1", { x: 100, y: 70 })).toEqual({ role: "link", name: "Image link" });
    expect(await driver.describeAt("browser-1", { x: 20, y: 115 })).toEqual({ role: "textbox", name: "Field label" });
    expect(await driver.describeAt("browser-1", { x: 20, y: 170 })).toEqual({ role: "button", name: "Icon save" });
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

  it("still knows the numbers from before a search", async () => {
    await go("/long");
    const first = ref("Row 1");
    now = await look({ find: "Row 1999" });
    expect(outcomes(await act({ do: "click", element: first }))).toEqual(["done"]);
  });

  it("quotes page text, so it can't pretend to be a line of its own", async () => {
    await go("/fake-lines");
    expect(now.text.split("\n").some((line) => line.startsWith("99 "))).toBe(false);
  });

  it("reads several pages in one call, one after the other, and reports fields and failures", async () => {
    rules = {};
    log = [];
    now = await look();
    const beforeRead = now.stateId;
    const result = await host.read(ANNA, TAB, { addresses: [page("/article"), page("/captcha"), page("/empty")], what: "text" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages).toHaveLength(3);
    const article = result.pages[0];
    expect(article).toMatchObject({
      requested: page("/article"),
      address: page("/article"),
      title: "Reading test",
      site: `127.0.0.1:${port}`,
      published: "2026-01-02T03:04:05Z",
      changed: "2026-01-03T04:05:06Z",
      what: "text",
    });
    expect(article?.text).toContain("# A short article");
    expect(article?.text).toContain("- First item");
    expect(article?.text).toContain("| Name | Count |");
    expect(article?.text).not.toContain("FORM-SECRET");
    expect(article?.text).not.toContain("HIDDEN-INPUT-SECRET");
    expect(article?.text).not.toContain("TEXTAREA-SECRET");
    expect(article?.text).not.toContain("Cookie banner secret");
    expect(article?.text).not.toContain("Menu secret");
    expect(article?.text).not.toContain("Advert secret");
    expect(article?.text).not.toContain("Footer secret");
    expect(result.pages[1]?.challenge).toMatchObject({ kind: "captcha" });
    expect(result.pages[1]?.text).toContain("Verify you are human");
    expect(result.pages[2]?.text).toBe("");
    expect(article?.readAt).toMatch(/^\d{4}-\d{2}-\d{2}T/u);
    // The tab stays on the last address, and the old state is gone.
    const current = await look();
    expect(current.text).toContain("/empty");
    const stale = await host.act(ANNA, TAB, beforeRead, [{ do: "press", key: "Tab" }]);
    expect(stale.steps[0]?.outcome).toBe("refused");
    expect(log.some((entry) => entry.phase === "sending" && entry.action.startsWith("read http://127.0.0.1"))).toBe(true);
    expect(log.filter((entry) => entry.phase === "ended")).toHaveLength(3);
  });

  it("reads product offers, links, find and current page, and keeps sites separate", async () => {
    const offers = await host.read(ANNA, TAB, { addresses: [page("/product"), page("/offers")], what: "product" });
    expect(offers.ok).toBe(true);
    if (!offers.ok) return;
    expect(offers.pages[0]?.products).toEqual([
      { name: "Halo Lamp", brand: "Glow", price: "19.90", currency: "EUR", condition: "new", inStock: true, seller: "Lamp Store", rating: "4.7", ratings: "55" },
    ]);
    expect(offers.pages[1]?.products).toEqual([
      { name: "Halo Lamp", brand: "Glow", price: "19.90", currency: "EUR", condition: "new", inStock: true, seller: "Lamp Store", rating: "4.2", ratings: "7" },
      { name: "Halo Lamp", brand: "Glow", price: "11.50", currency: "EUR", condition: "used", inStock: false, seller: "Resale", rating: "4.2", ratings: "7" },
    ]);

    const links = await host.read(ANNA, TAB, { addresses: [page("/results")], what: "links" });
    expect(links.ok).toBe(true);
    if (!links.ok) return;
    expect(links.pages[0]?.links).toEqual([
      { name: "Halo lamp", address: page("/shop?item=1") },
      { name: "Blue lamp", address: "https://example.test/item/2?color=blue" },
    ]);

    const found = await host.read(ANNA, TAB, { addresses: [page("/article")], what: "find", find: "paragraph" });
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    expect(found.pages[0]?.matches?.join(" ")).toContain("First paragraph");
    expect(found.pages[0]?.matches?.join(" ")).not.toContain("Second item");

    const hostile = await host.read(ANNA, TAB, { addresses: [page("/hostile")], what: "text" });
    expect(hostile.ok).toBe(true);
    if (!hostile.ok) return;
    const hostileText = JSON.stringify(hostile.pages[0]);
    expect(hostileText).toContain("Hostile text");
    expect(hostileText).toContain("The real visible paragraph.");
    for (const secret of ["HOSTILE-HIDDEN-SECRET", "HOSTILE-TEXTAREA-SECRET", "HOSTILE-HIDDEN-DIV", "HOSTILE-TEMPLATE-SECRET", "HOSTILE-SCRIPT-SECRET", "HACKED"]) {
      expect(hostileText).not.toContain(secret);
    }

    now = await look();
    await act({ do: "goto", address: page("/article") });
    const current = await host.read(ANNA, TAB, { what: "text" });
    expect(current.ok).toBe(true);
    if (!current.ok) return;
    expect(current.pages[0]?.text).toContain("# A short article");
    expect(current.pages[0]?.requested).toBeUndefined();

    const scopes: (string | undefined)[] = [];
    rules = { permission: async ({ capability, scope }) => (capability === "view" && void scopes.push(scope), scope !== `localhost:${port}`) };
    const denied = await host.read(ANNA, TAB, { addresses: [page("/form"), `http://localhost:${port}/form`], what: "text" });
    expect(denied.ok).toBe(true);
    if (!denied.ok) return;
    expect(denied.pages[0]?.text).toContain("nothing yet");
    expect(denied.pages[1]?.error).toContain("did not allow");
    expect(denied.pages[1]?.text).toBeUndefined();
    expect(scopes).toContain(`localhost:${port}`);
  });

  it("reads lists, waits for results in waves and reads the page behind a consent dialog", async () => {
    const list = await host.read(ANNA, TAB, { addresses: [page("/list")], what: "list" });
    expect(list.ok).toBe(true);
    if (!list.ok) return;
    expect(list.pages[0]?.list?.map((row) => row.name)).toEqual(["Halo Lamp", "Glow Lamp", "Pocket Lamp", "Floor Lamp", "Pendant Lamp"]);
    expect(list.pages[0]?.list?.[0]?.address).toBe(page("/item/1"));
    expect(list.pages[0]?.list?.[0]?.text).toContain("49,95 €");
    expect(list.pages[0]?.list?.[1]?.ad).toBe(true);
    expect(list.pages[0]?.list?.[1]?.name).not.toContain("ALT-SECRET");
    expect(list.pages[0]?.list?.[4]?.address).toBeUndefined();

    const waves = await host.read(ANNA, TAB, { addresses: [page("/waves")], what: "list" });
    expect(waves.ok).toBe(true);
    if (!waves.ok) return;
    expect(waves.pages[0]?.list?.map((row) => row.name)).toEqual(Array.from({ length: 10 }, (_, index) => `Result ${index + 1}`));

    const links = await host.read(ANNA, TAB, { addresses: [page("/waves")], what: "links" });
    expect(links.ok).toBe(true);
    if (!links.ok) return;
    expect(links.pages[0]?.links?.map((link) => link.name)).toEqual(Array.from({ length: 10 }, (_, index) => `Result ${index + 1}`));

    const product = await host.read(ANNA, TAB, { addresses: [page("/waves-product")], what: "product" });
    expect(product.ok).toBe(true);
    if (!product.ok) return;
    expect(product.pages[0]?.products?.map((row) => row.price)).toEqual(["19.90", "21.00", "22.50"]);

    const consent = await host.read(ANNA, TAB, { addresses: [page("/consent")], what: "text" });
    expect(consent.ok).toBe(true);
    if (!consent.ok) return;
    expect(consent.pages[0]?.dialog).toBe("cookies");
    expect(consent.pages[0]?.text).toContain("Halo lamp from 99,95 €");
    for (const secret of ["DIALOG-SECRET-TEXT", "CSS-HIDDEN-CLASS-SECRET", "CSS-HIDDEN-INLINE-SECRET", "HIDDEN-ATTR-SECRET"]) {
      expect(consent.pages[0]?.text).not.toContain(secret);
    }

    const consentList = await host.read(ANNA, TAB, { addresses: [page("/consent")], what: "list" });
    expect(consentList.ok).toBe(true);
    if (!consentList.ok) return;
    expect(consentList.pages[0]?.dialog).toBe("cookies");
    expect(consentList.pages[0]?.list?.map((row) => row.name)).toEqual(["Halo Lamp", "Pocket Lamp", "Floor Lamp"]);
  });

  it("looks again at a forwarding page, follows the front tab and checks a new site like a redirect", async () => {
    const began = Date.now();
    const forwarded = await host.read(ANNA, TAB, { addresses: [page("/forward")], what: "text" });
    expect(forwarded.ok).toBe(true);
    if (!forwarded.ok) return;
    expect(forwarded.pages[0]).toMatchObject({ address: page("/forwarded"), title: "Forwarded page" });
    expect(forwarded.pages[0]?.text).toContain("Real content arrived");
    expect(Date.now() - began).toBeGreaterThanOrEqual(450);
    const fast = await host.read(ANNA, TAB, { addresses: [page("/forward-fast")], what: "text" });
    expect(fast.ok).toBe(true);
    if (!fast.ok) return;
    expect(fast.pages[0]).toMatchObject({ address: page("/forwarded"), title: "Forwarded page" });
    expect(fast.pages[0]?.text).toContain("Real content arrived");

    const forwardedList = await host.read(ANNA, TAB, { addresses: [page("/forward-list")], what: "list" });
    expect(forwardedList.ok).toBe(true);
    if (!forwardedList.ok) return;
    expect(forwardedList.pages[0]?.list?.map((row) => row.name)).toEqual(["Halo Lamp", "Glow Lamp", "Pocket Lamp", "Floor Lamp", "Pendant Lamp"]);

    rules = { permission: async ({ capability, scope }) => capability !== "view" || scope !== `localhost:${port}` };
    const away = await host.read(ANNA, TAB, { addresses: [page("/forward-away")], what: "text" });
    rules = {};
    expect(away.ok).toBe(true);
    if (!away.ok) return;
    expect(away.pages[0]?.error).toContain(`can't see localhost:${port}`);
    expect(away.pages[0]?.text).toBeUndefined();

    const emptyBegan = Date.now();
    const empty = await host.read(ANNA, TAB, { addresses: [page("/empty")], what: "text" });
    expect(empty.ok).toBe(true);
    if (!empty.ok) return;
    expect(empty.pages[0]?.text).toBe("");
    // The wait itself ends after 4 seconds. The rest is room for slow computers.
    expect(Date.now() - emptyBegan).toBeLessThan(8_000);
  }, 30_000);

  it("waits for the document to arrive completely, then reads the settled main text", async () => {
    const pieces = await host.read(ANNA, TAB, { addresses: [page("/pieces")], what: "text" });
    expect(pieces.ok).toBe(true);
    if (!pieces.ok) return;
    expect(pieces.pages[0]?.text).toContain("Ghost lamp");
    expect(pieces.pages[0]?.text).toContain("The end");

    const began = Date.now();
    const late = await host.read(ANNA, TAB, { addresses: [page("/late-content")], what: "text" });
    expect(late.ok).toBe(true);
    if (!late.ok) return;
    expect(late.pages[0]?.text).toContain("Late article");
    expect(Date.now() - began).toBeGreaterThanOrEqual(600);

    const endlessBegan = Date.now();
    const endless = await host.read(ANNA, TAB, { addresses: [page("/endless")], what: "text" });
    expect(endless.ok).toBe(true);
    if (!endless.ok) return;
    expect(endless.pages[0]?.text).toContain("Changing");
    expect(Date.now() - endlessBegan).toBeGreaterThanOrEqual(2_500);
    expect(Date.now() - endlessBegan).toBeLessThan(8_000);
  });

  it("uses computed styles in the isolated world and ignores the page's script patches", async () => {
    const result = await host.read(ANNA, TAB, { addresses: [page("/hidden-style")], what: "text" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const text = result.pages[0]?.text ?? "";
    expect(text).toContain("Visible heading");
    expect(text).toContain("Real visible text.");
    for (const secret of ["GONE-CLASS-SECRET", "GONE-WRAPPER-SECRET", "INVISIBLE-SECRET", "TRANSPARENT-SECRET", "OFFSCREEN-SECRET", "ZERO-SECRET", "TINY-SECRET", "SR-ONLY-SECRET", "PATCHED"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("names a block with the HTTP status and keeps the text that is there", async () => {
    const result = await host.read(ANNA, TAB, { addresses: [page("/forbidden")], what: "text" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages[0]?.challenge).toMatchObject({ kind: "blocked" });
    expect(result.pages[0]?.text).toContain("Blocked article");
    expect(result.pages[0]?.text).toContain("real content");
  });

  it("adds visible price lines for a product without structured data", async () => {
    const result = await host.read(ANNA, TAB, { addresses: [page("/de-shop")], what: "product" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages[0]?.products).toEqual([{}]);
    expect(result.pages[0]?.seenPrices?.join(" ")).toContain("49,95€");
    expect(result.pages[0]?.text).toBeUndefined();
  });

  it("reads offers whose shop is only a logo", async () => {
    const result = await host.read(ANNA, TAB, { addresses: [page("/logo-offers")], what: "list" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages[0]?.list?.map((row) => row.name)).toEqual(["Halo Desk Lamp", "Pocket Lamp", "Floor Lamp"]);
    expect(result.pages[0]?.list?.[0]?.text).toContain("Galaxus");
    expect(result.pages[0]?.list?.[0]?.text).not.toContain("Halo Desk Lamp");
  });

  it("reads /big as text quickly", async () => {
    const began = Date.now();
    const result = await host.read(ANNA, TAB, { addresses: [page("/big")], what: "text" });
    const took = Date.now() - began;
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages[0]?.text).toContain("Lamp 259");
    console.log(`big Chrome: ${took} ms`);
    await go("/big");
    const currentBegan = Date.now();
    const current = await host.read(ANNA, TAB, { what: "text" });
    const currentTook = Date.now() - currentBegan;
    console.log(`big Chrome current: ${currentTook} ms`);
    // Against the read with navigation in the same run, so load on the computer affects both.
    expect(currentTook).toBeLessThan(took * 0.6);
    expect(current.ok).toBe(true);
    if (!current.ok) return;
    expect(current.pages[0]?.text).toContain("Lamp 259");
  });

  it("closes a browser that it started", async () => {
    const other = new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true }, undefined, undefined, false, 60_000));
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
  const shopDriver = new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true }, undefined, undefined, false, 60_000));
  const session = await shopDriver.open("browser-1", "start");
  const { signal } = new AbortController();
  const act = (stateId: string, ...actions: Action[]) => session.act({ stateId, actions, onStep: async () => undefined }, signal);
  try {
    const start = await act((await session.observe({}, signal)).stateId, { do: "goto", address: page("/busy") });
    await startTakeForBrowser(shopDriver.takeTarget("browser-1"), "Go through a shop in one call", "shop", "Search, open and add to cart in one call", "Busy pages with ads that never stop");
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
  const session = await new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true }, undefined, undefined, false, 60_000)).open("browser-1", "start");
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
  const session = await new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true }, undefined, undefined, false, 60_000)).open("browser-1", "start");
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
  const html = await (await fetch(page("/big"))).text();
  const plain = html.replaceAll("<a href=", "<span data-href=").replaceAll("</a>", "</span>");
  const server = createServer((_request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end(plain);
  });
  await new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("No port.");
  const baseline = `http://127.0.0.1:${address.port}/`;
  const session = await new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true }, undefined, undefined, false, 60_000)).open("browser-1", "start");
  const { signal } = new AbortController();
  try {
    const measure = async (url: string, stateId: string) => {
      await session.act({ stateId, actions: [{ do: "goto", address: url }], onStep: async () => undefined }, signal);
      const began = performance.now();
      const seen = await session.observe({ all: "helper" }, signal);
      return { took: performance.now() - began, seen, stateId: seen.stateId };
    };
    let state = (await session.observe({}, signal)).stateId;
    const took: number[] = [];
    const baselineTook: number[] = [];
    const ratios: number[] = [];
    let links: (string | undefined)[] = [];
    let baseSeen = "";
    let bigSeen = "";
    for (let round = 0; round < 3; round += 1) {
      const smallFirst = round % 2 === 0;
      const first = await measure(smallFirst ? baseline : page("/big"), state);
      state = first.stateId;
      const second = await measure(smallFirst ? page("/big") : baseline, state);
      state = second.stateId;
      const big = smallFirst ? second : first;
      const small = smallFirst ? first : second;
      took.push(big.took);
      baselineTook.push(small.took);
      ratios.push(big.took / small.took);
      links = big.seen.elements.filter(({ role }) => role === "link").map(({ address }) => address);
      baseSeen = small.seen.text;
      bigSeen = big.seen.text;
    }
    console.log("big page with links, ms:", took.map(Math.round).join(" "), "baseline, ms:", baselineTook.map(Math.round).join(" "), "ratios:", ratios.map((one) => one.toFixed(2)).join(" "));
    expect(links).toHaveLength(260);
    expect(links[7]).toBe(page("/form?7"));
    expect(baseSeen).toContain("Lamp 259");
    expect(bigSeen).toContain("Lamp 259");
    expect(ratios.toSorted((a, b) => a - b)[1]).toBeLessThan(1.5);
  } finally {
    await session.close();
    server.closeAllConnections();
    server.close();
  }
}, 60_000);
