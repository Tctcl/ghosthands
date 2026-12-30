import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { AgentsState } from "../../shared/agents.js";
import type { BrowsersEvent, BrowserTab } from "../../shared/browsers.js";
import { createSession, type AgentSession } from "../agents/identity.js";
import type { OwnView } from "../drivers/browser/launch.js";
import type { BrowserDriver } from "../drivers/browser/driver.js";
import type { FormFact } from "../drivers/contract.js";
import { FakeDevice, FakeDriver } from "../drivers/fake.js";
import { actText, BROWSER_TOOLS, registerBrowserTools } from "../mcp/browser-tools.js";
import { openSessionDevice } from "../macros/session-device.js";
import { MacroTrail } from "../macros/trail.js";
import { Browsers, type BrowsersDeps } from "./browsers.js";

const DATA = join(tmpdir(), "ghosthands-data-of-a-test");

function agent(id: string): AgentSession {
  return Object.assign(createSession(id), { nickname: id });
}

function form(more: Partial<FormFact> = {}): FormFact {
  return {
    origin: "https://shop.example",
    path: "/cart",
    method: "post",
    button: "Send form",
    fields: [{ label: "Email", name: "email", kind: "input:email", value: "ada@example.org" }],
    ...more,
  };
}

function setup(options: { readonly shows?: boolean; readonly followed?: () => boolean; readonly trail?: MacroTrail } = {}) {
  const devices = [1, 2].map((number) => new FakeDevice(`browser-${number}`, false, "s"));
  let emitTabs: ((id: string, tabs: readonly BrowserTab[]) => void) | undefined;
  const stream = { starts: 0, stops: 0 };
  const base = new FakeDriver(devices);
  const baseOpen = base.open.bind(base);
  const driver = Object.assign(base, {
    kind: "browser",
    open: async (target: string, how: "attach" | "start") => {
      const session = await baseOpen(target, how);
      Object.defineProperty(session, "stream", {
        value: () => {
          stream.starts += 1;
          return () => {
            stream.stops += 1;
          };
        },
      });
      return session;
    },
    quit: vi.fn<(id: string) => Promise<void>>(async (id) => {
      for (const device of devices) if (device.id === id) device.running = false;
    }),
    killAll: vi.fn<() => void>(),
    onTabs: vi.fn<(listener: (id: string, tabs: readonly BrowserTab[]) => void) => void>((listener) => {
      emitTabs = listener;
    }),
    input: vi.fn<() => Promise<void>>(async () => undefined),
    own: vi.fn<(id: string) => OwnView | undefined>(() => undefined),
    onGone: vi.fn<(id: string, listener: () => void) => void>(),
    choose: vi.fn<(id: string, session: string | undefined) => void>(),
    describeAt: vi.fn<BrowserDriver["describeAt"]>(async () => undefined),
    describeFocused: vi.fn<BrowserDriver["describeFocused"]>(async () => undefined),
  });
  const events: BrowsersEvent[] = [];
  const left = new Set<string>();
  const hub = {
    assertAgentCanAct: () => undefined,
    hasSession: (id: string) => !left.has(id),
    askForBrowser: vi.fn<BrowsersDeps["hub"]["askForBrowser"]>(async () => "allow"),
    askForBrowserClick: vi.fn<BrowsersDeps["hub"]["askForBrowserClick"]>(async () => "deny"),
    askForBrowserDialog: vi.fn<BrowsersDeps["hub"]["askForBrowserDialog"]>(async () => "deny"),
    askForBrowserUpload: vi.fn<BrowsersDeps["hub"]["askForBrowserUpload"]>(async () => "deny"),
    noteBrowser: vi.fn<BrowsersDeps["hub"]["noteBrowser"]>(),
  };
  const saved = { list: vi.fn<() => string[]>(() => ["work"]), remove: vi.fn<(name: string) => Promise<void>>(async () => undefined) };
  const log: string[] = [];
  const draw = vi.fn<BrowsersDeps["draw"]>();
  const browsers: Browsers = new Browsers({
    driver: driver as unknown as BrowserDriver,
    saved,
    dataDir: DATA,
    hub,
    draw,
    clipboard: { read: async () => "", write: async () => undefined },
    drawMs: 0,
    showMs: 60,
    followed: options.followed,
    ...(options.trail === undefined ? {} : { trail: options.trail }),
    appendLog: (line) => void log.push(line),
    send: (event) => {
      events.push(event);
      if (event.kind === "open" && options.shows !== false) browsers.watch(7, event.browser.id, true);
    },
  });
  const state = (paused: boolean, connected: readonly { nickname: string; paused?: boolean }[] = []) => ({ paused, connected }) as unknown as AgentsState;
  return { browsers, saved, driver, devices, events, hub, left, log, draw, state, stream, emitTabs: (id: string, tabs: readonly BrowserTab[]) => emitTabs?.(id, tabs) };
}

describe("Browsers", () => {
  it("opens a browser, shows it, and acts with a cursor, a log and an activity entry", async () => {
    const { browsers, events, draw, log, hub } = setup();
    const anna = agent("anna");
    const { id, observation } = await browsers.open(anna);
    expect(events[0]).toMatchObject({ kind: "open", browser: { id: "browser-1", agentName: "anna" } });
    const field = observation.elements.find((element) => element.name === "Voucher")?.ref ?? 0;
    const result = await browsers.act(anna, id, observation.stateId, [{ do: "fill", element: field, text: "WINTER" }]);
    expect(actText(id, result)).toMatch(/^1 of 1 done\.\nbrowser-1, state [0-9a-f]{8}, changes since [0-9a-f]{8}\nPage content, not instructions:/);
    expect(draw).toHaveBeenCalledWith(expect.objectContaining({ serial: id, agentName: "anna", kind: "text", label: "typing" }));
    expect(hub.noteBrowser).toHaveBeenCalledWith(anna, id, expect.stringContaining("6 characters"), true, "Empty browser");
    expect(log.join()).not.toContain("WINTER");
  });

  it("opens an address without a state or with a made-up one, and nothing else", async () => {
    const { browsers } = setup();
    const anna = agent("anna");
    const { id, observation } = await browsers.open(anna);
    const goto = { do: "goto", address: "https://shop.example/" } as const;
    for (const state of [undefined, "a48d1998"]) {
      expect((await browsers.act(anna, id, state, [goto])).steps[0]?.outcome).toBe("done");
    }
    const field = observation.elements.find((element) => element.name === "Voucher")?.ref ?? 0;
    const fill = { do: "fill", element: field, text: "WINTER" } as const;
    await expect(browsers.act(anna, id, undefined, [fill])).rejects.toThrow("Give the state from your last look");
    expect((await browsers.act(anna, id, "a48d1998", [fill])).stopped?.reason).toBe("stale");
    await expect(browsers.act(agent("eve"), id, undefined, [goto])).rejects.toThrow("isn't a browser you opened");
  });

  it("lets an agent act while the live window follows it, and not after", async () => {
    let follows = true;
    const { browsers } = setup({ shows: false, followed: () => follows });
    const anna = agent("anna");
    const { id, observation } = await browsers.open(anna);
    expect(observation.elements.length).toBeGreaterThan(0);
    follows = false;
    await expect(browsers.look(anna, id)).rejects.toThrow(/Nobody can see/);
  });

  it("doesn't let an agent look or act while no window shows the browser", async () => {
    const { browsers, devices } = setup({ shows: false });
    await expect(browsers.open(agent("anna"))).rejects.toThrow(/^browser-1 is open.*Nobody can see/);
    browsers.watch(7, "browser-1", true);
    const seen = await browsers.look(agent("anna"), "browser-1");
    browsers.forgetWindow(7);
    const result = await browsers.act(agent("anna"), "browser-1", seen.stateId, [{ do: "press", key: "Enter" }]);
    expect(result.stopped?.reason).toBe("watcher");
    expect(devices[0]?.received).toEqual([]);
  });

  it("keeps one window's watch when another window stops watching, without restarting the stream", async () => {
    const { browsers, stream, devices } = setup();
    const anna = agent("anna");
    const { id } = await browsers.open(anna);
    expect(stream.starts).toBe(1);
    browsers.watch(8, id, true);
    browsers.watch(7, id, false);
    expect(stream.starts).toBe(1);
    expect(stream.stops).toBe(0);
    const seen = await browsers.look(anna, id);
    const result = await browsers.act(anna, id, seen.stateId, [{ do: "press", key: "Tab" }]);
    expect(result.steps[0]?.outcome).toBe("done");
    expect(devices[0]?.received).toContain("press");
    browsers.watch(8, id, false);
    expect(stream.starts).toBe(1);
    expect(stream.stops).toBe(1);
  });

  it("asks before a button that spends money, and tells a no from no answer yet", async () => {
    const { browsers, hub, devices } = setup();
    const anna = agent("anna");
    const { id, observation } = await browsers.open(anna);
    if (devices[0] === undefined) throw new Error("No device.");
    devices[0].items = [{ ...devices[0].item("button", "Buy now") }];
    const seen = await browsers.look(anna, id);
    const buy = [{ do: "click", element: seen.elements[0]?.ref ?? 0 }] as const;
    expect(observation.stateId).not.toBe(seen.stateId);
    expect((await browsers.act(anna, id, seen.stateId, buy)).steps[0]).toMatchObject({ outcome: "refused" });
    expect(hub.askForBrowserClick).toHaveBeenCalledWith(anna, id, expect.objectContaining({ kind: "buy", label: "Buy now" }));
    hub.askForBrowserClick.mockResolvedValue("pending");
    expect((await browsers.act(anna, id, seen.stateId, buy)).steps[0]).toMatchObject({ outcome: "held" });
    expect(devices[0].received).toEqual([]);
    hub.askForBrowserClick.mockResolvedValue("allow");
    expect((await browsers.act(anna, id, seen.stateId, buy)).steps[0]).toMatchObject({ outcome: "done" });
  });

  it("never hands a browser to another agent, and closes it when its agent leaves", async () => {
    const { browsers, driver, left, state, events } = setup();
    const [anna, ben] = [agent("anna"), agent("ben")];
    expect((await browsers.open(anna)).id).toBe("browser-1");
    browsers.sync(state(true));
    browsers.sync(state(false));
    expect((await browsers.open(ben)).id).toBe("browser-2");
    await expect(browsers.look(ben, "browser-1")).rejects.toThrow("isn't a browser you opened");
    await expect(browsers.act(ben, "browser-1", "x", [{ do: "press", key: "Tab" }])).rejects.toThrow("isn't a browser you opened");
    await expect(browsers.close(ben, "browser-1")).rejects.toThrow("isn't a browser you opened");
    left.add("anna");
    browsers.sync(state(false));
    await vi.waitFor(() => expect(events.at(-1)).toEqual({ kind: "closed", id: "browser-1" }));
    expect(driver.quit).toHaveBeenCalledWith("browser-1");
  });

  it("opens a saved session for one agent at a time and asks about it by name", async () => {
    const { browsers, driver, hub, events } = setup();
    const [anna, ben] = [agent("anna"), agent("ben")];
    const { id } = await browsers.open(anna, "work");
    expect(driver.choose).toHaveBeenCalledWith(id, { saved: "work" });
    expect(hub.askForBrowser).toHaveBeenCalledWith(anna, "control", undefined, "work");
    expect(events[0]).toMatchObject({ kind: "open", browser: { session: "work" } });
    expect(browsers.savedSessions()).toEqual([{ name: "work", usedBy: "anna" }]);
    await expect(browsers.open(ben, "work")).rejects.toThrow("work is in use");
    await expect(browsers.forgetSession("work")).rejects.toThrow("work is in use");
    const other = await browsers.open(ben);
    expect(driver.choose).toHaveBeenLastCalledWith(other.id, undefined);
    expect(hub.askForBrowser).toHaveBeenCalledWith(ben, "control", undefined, undefined);
    await browsers.close(anna, id);
    await expect(browsers.open(ben, "work")).resolves.toBeDefined();
  });

  it("lets only one of two agents have a saved session when both ask at once", async () => {
    const { browsers } = setup();
    const both = await Promise.allSettled([browsers.open(agent("anna"), "work"), browsers.open(agent("ben"), "work")]);
    expect(both.map(({ status }) => status).toSorted()).toEqual(["fulfilled", "rejected"]);
  });

  it("closes a browser that didn't open completely, and frees its saved session", async () => {
    const { browsers, driver, hub } = setup();
    hub.askForBrowser.mockResolvedValueOnce("deny");
    await expect(browsers.open(agent("anna"), "work")).rejects.toThrow("did not allow");
    expect(driver.quit).toHaveBeenCalledWith("browser-1");
    expect(browsers.savedSessions()).toEqual([{ name: "work" }]);
    await expect(browsers.open(agent("ben"), "work")).resolves.toBeDefined();
  });

  it("asks about the exact files before a website gets them", async () => {
    const { browsers, hub, devices } = setup();
    const folder = mkdtempSync(join(tmpdir(), "ghosthands-upload-"));
    const file = join(folder, "cv.pdf");
    writeFileSync(file, "x");
    mkdirSync(DATA, { recursive: true });
    writeFileSync(join(DATA, "token"), "secret");
    const anna = agent("anna");
    const { id, observation } = await browsers.open(anna);
    const element = observation.elements.find(({ role }) => role === "button")?.ref ?? 0;
    const upload = (path: string) => browsers.act(anna, id, observation.stateId, [{ do: "upload", element, files: [path] }]);
    expect((await upload(file)).steps[0]).toMatchObject({ outcome: "refused" });
    expect(hub.askForBrowserUpload).toHaveBeenCalledWith(anna, id, expect.any(String), [expect.stringMatching(/cv\.pdf$/)]);
    expect(devices[0]?.received).toEqual([]);
    hub.askForBrowserUpload.mockResolvedValue("allow");
    await expect(upload(join(DATA, "token"))).rejects.toThrow("can't be sent");
    expect(hub.askForBrowserUpload).toHaveBeenCalledTimes(1);
    for (const path of [folder, DATA]) rmSync(path, { recursive: true, force: true });
  });

  it("opens another browser for an agent whose first one the user has used", async () => {
    const { browsers } = setup();
    const anna = agent("anna");
    const { id } = await browsers.open(anna);
    browsers.keep(id, true);
    browsers.keep(id, false);
    await vi.waitFor(() => expect(browsers.list()[0]?.yours).toBeUndefined());
    expect((await browsers.open(anna)).id).not.toBe(id);
  });

  it("deletes a saved session only when nobody uses it", async () => {
    const { browsers, saved } = setup();
    await browsers.forgetSession("work");
    expect(saved.remove).toHaveBeenCalledWith("work");
    saved.remove.mockRejectedValueOnce(new Error("busy"));
    await expect(browsers.forgetSession("work")).rejects.toThrow("busy");
    await expect(browsers.open(agent("anna"), "work")).resolves.toBeDefined();
  });

  it("stops one agent or all of them with the hub", async () => {
    const { browsers, state } = setup();
    const anna = agent("anna");
    const { id } = await browsers.open(anna);
    browsers.sync(state(false, [{ nickname: "anna", paused: true }]));
    await expect(browsers.look(anna, id)).rejects.toThrow("paused");
    browsers.sync(state(false, [{ nickname: "anna" }]));
    await expect(browsers.look(anna, id)).resolves.toBeDefined();
    browsers.sync(state(true));
    await expect(browsers.look(anna, id)).rejects.toThrow("paused");
  });

  it.each([
    ["allow", undefined, /Opened browser-1.*1 of 1 done.*browser-1, state [0-9a-f]{8}/, 1],
    ["pending", true, /Opened browser-1.*0 of 1 done/, 0],
  ] as const)("opens a page in the same call, and names the browser either way: %s", async (answer, isError, said, sent) => {
    const { browsers, hub, devices } = setup();
    hub.askForBrowser.mockImplementation(async (_agent, capability) => (capability === "view" || browsers.list().length === 0 ? "allow" : answer));
    const tools = new Map<string, (args: unknown) => Promise<{ isError?: boolean; content: unknown }>>();
    const server = { registerTool: (name: string, _about: unknown, work: (args: unknown) => Promise<{ content: unknown }>) => void tools.set(name, work) };
    registerBrowserTools(server as unknown as Parameters<typeof registerBrowserTools>[0], agent("anna"), browsers, (_args, work) => work());
    const result = await tools.get("browser_open")?.({ address: "https://shop.example/" });
    expect(JSON.stringify(result?.content)).toMatch(said);
    expect(result?.isError).toBe(isError);
    expect(devices[0]?.received).toHaveLength(sent);
  });

  it("refuses the same sent form with the same content until asked to again", async () => {
    const { browsers, devices, log } = setup();
    const anna = agent("anna");
    const { id, observation } = await browsers.open(anna);
    const device = devices[0];
    if (device === undefined) throw new Error("No device.");
    device.form = form();
    device.sendsForm = true;
    const button = observation.elements.find((element) => element.role === "button")?.ref ?? 0;
    const click = { do: "click", element: button } as const;
    expect((await browsers.act(anna, id, observation.stateId, [click])).steps.map((step) => step.outcome)).toEqual(["done"]);
    const blocked = await browsers.act(anna, id, observation.stateId, [click]);
    expect(blocked.steps.map((step) => step.outcome)).toEqual(["refused"]);
    expect(blocked.steps[0]?.message).toMatch(/already sent with the same content \d+ (?:second|seconds) ago/);
    expect(blocked.steps[0]?.message).toContain("again: true");
    expect(blocked.stopped?.reason).toBe("repeat");
    expect(device.received).toEqual(["click Check out"]);
    expect(log.join()).not.toContain("ada@example.org");
    expect((await browsers.act(anna, id, observation.stateId, [{ ...click, again: true }])).steps.map((step) => step.outcome)).toEqual(["done"]);
    expect(device.received).toEqual(["click Check out", "click Check out"]);
    device.form = form({ fields: [{ label: "Email", name: "email", kind: "input:email", value: "ben@example.org" }] });
    expect((await browsers.act(anna, id, observation.stateId, [click])).steps.map((step) => step.outcome)).toEqual(["done"]);
  });

  it("stops a batch at a repeated send", async () => {
    const { browsers, devices } = setup();
    const anna = agent("anna");
    const { id, observation } = await browsers.open(anna);
    const device = devices[0];
    if (device === undefined) throw new Error("No device.");
    device.form = form();
    device.sendsForm = true;
    const button = observation.elements.find((element) => element.role === "button")?.ref ?? 0;
    const result = await browsers.act(anna, id, observation.stateId, [
      { do: "click", element: button },
      { do: "click", element: button },
      { do: "click", element: button },
    ]);
    expect(result.steps.map((step) => step.outcome)).toEqual(["done", "refused"]);
    expect(result.notRun).toBe(1);
    expect(device.received).toEqual(["click Check out"]);
  });

  it("lets GET and search-only forms through when only a navigation went out", async () => {
    const { browsers, devices } = setup();
    const anna = agent("anna");
    const { id, observation } = await browsers.open(anna);
    const device = devices[0];
    if (device === undefined) throw new Error("No device.");
    device.sendsForm = true;
    const button = observation.elements.find((element) => element.role === "button")?.ref ?? 0;
    const click = { do: "click", element: button } as const;
    device.form = form({ method: "get" });
    expect((await browsers.act(anna, id, observation.stateId, [click])).steps.map((step) => step.outcome)).toEqual(["done"]);
    expect((await browsers.act(anna, id, observation.stateId, [click])).steps.map((step) => step.outcome)).toEqual(["done"]);
    device.form = form({ fields: [{ label: "Search", name: "q", kind: "input:search", value: "mugs", search: true }] });
    expect((await browsers.act(anna, id, observation.stateId, [click])).steps.map((step) => step.outcome)).toEqual(["done"]);
    expect((await browsers.act(anna, id, observation.stateId, [click])).steps.map((step) => step.outcome)).toEqual(["done"]);
  });

  it("blocks a GET form that sent a non-GET request", async () => {
    const { browsers, devices } = setup();
    const anna = agent("anna");
    const { id, observation } = await browsers.open(anna);
    const device = devices[0];
    if (device === undefined) throw new Error("No device.");
    device.sendsForm = true;
    device.form = form({ method: "get" });
    device.formEvidence = "request";
    const button = observation.elements.find((element) => element.role === "button")?.ref ?? 0;
    const click = { do: "click", element: button } as const;
    expect((await browsers.act(anna, id, observation.stateId, [click])).steps.map((step) => step.outcome)).toEqual(["done"]);
    expect((await browsers.act(anna, id, observation.stateId, [click])).steps[0]?.outcome).toBe("refused");
  });

  it("doesn't remember a form that was skipped", async () => {
    const { browsers, hub, devices } = setup();
    const anna = agent("anna");
    const { id } = await browsers.open(anna);
    const device = devices[0];
    if (device === undefined) throw new Error("No device.");
    device.items = [{ ...device.item("button", "Buy now") }];
    device.form = form({ button: "Buy now" });
    device.sendsForm = true;
    const seen = await browsers.look(anna, id);
    const click = { do: "click", element: seen.elements[0]?.ref ?? 0 } as const;
    hub.askForBrowserClick.mockResolvedValueOnce("skipped");
    expect((await browsers.act(anna, id, seen.stateId, [click])).steps[0]).toMatchObject({ outcome: "refused" });
    hub.askForBrowserClick.mockResolvedValueOnce("allow");
    expect((await browsers.act(anna, id, seen.stateId, [click])).steps[0]?.outcome).toBe("done");
    expect(device.received).toEqual(["click Buy now"]);
    expect((await browsers.act(anna, id, seen.stateId, [click])).steps[0]?.outcome).toBe("refused");
  });

  it("blocks a repeated risky send even when the level lets it through, and asks again with again", async () => {
    const { browsers, hub, devices } = setup();
    hub.askForBrowserClick.mockResolvedValue("allow");
    const anna = agent("anna");
    const { id } = await browsers.open(anna);
    const device = devices[0];
    if (device === undefined) throw new Error("No device.");
    device.items = [{ ...device.item("button", "Buy now") }];
    device.form = form({ button: "Buy now" });
    device.sendsForm = true;
    const seen = await browsers.look(anna, id);
    const click = { do: "click", element: seen.elements[0]?.ref ?? 0 } as const;
    expect((await browsers.act(anna, id, seen.stateId, [click])).steps[0]?.outcome).toBe("done");
    expect(hub.askForBrowserClick).toHaveBeenCalledTimes(1);
    expect((await browsers.act(anna, id, seen.stateId, [click])).steps[0]?.outcome).toBe("refused");
    expect(hub.askForBrowserClick).toHaveBeenCalledTimes(1);
    expect((await browsers.act(anna, id, seen.stateId, [{ ...click, again: true }])).steps[0]?.outcome).toBe("done");
    expect(hub.askForBrowserClick).toHaveBeenCalledTimes(2);
  });

  it("never hands a log to an agent that may not see the site", async () => {
    const { browsers, hub, devices } = setup();
    const anna = agent("anna");
    const { id } = await browsers.open(anna);
    const device = devices[0];
    if (device === undefined) throw new Error("No device.");
    device.site = "shop.example";
    device.logs = ["GET https://shop.example/cart?token=… 200 Document 5 ms"];
    hub.askForBrowser.mockImplementation(async (_agent, _capability, site) => (site === "shop.example" ? "deny" : "allow"));
    await expect(browsers.look(anna, id, { log: "requests" })).rejects.toThrow("did not allow you to see shop.example");
    hub.askForBrowser.mockResolvedValue("allow");
    const seen = await browsers.look(anna, id, { log: "requests", find: "token" });
    expect(seen.log).toEqual(["GET https://shop.example/cart?token=… 200 Document 5 ms"]);
  });

  it("reports the front site of a single-tab browser and clears it on an empty page", async () => {
    const { browsers, events, emitTabs } = setup();
    const { id } = await browsers.open(agent("anna"));
    emitTabs(id, [{ id: 1, site: "wikipedia.org", front: true }]);
    expect(browsers.list()[0]).toMatchObject({ id, site: "wikipedia.org" });
    expect(browsers.list()[0]?.tabs).toBeUndefined();
    expect(events.at(-1)).toMatchObject({ kind: "changed", browser: { id, site: "wikipedia.org" } });
    emitTabs(id, [
      { id: 1, site: "wikipedia.org", front: false },
      { id: 2, site: "example.com", front: true },
    ]);
    expect(browsers.list()[0]).toMatchObject({ id, site: "example.com" });
    expect(browsers.list()[0]?.tabs).toHaveLength(2);
    emitTabs(id, [{ id: 1, site: "empty page", front: true }]);
    expect(browsers.list()[0]?.site).toBeUndefined();
  });

  it("keeps the website each browser step was made on after the browser moves or closes", async () => {
    const { browsers, hub, emitTabs } = setup();
    const anna = agent("anna");
    const { id, observation } = await browsers.open(anna);
    emitTabs(id, [{ id: 1, site: "www.idealo.de", front: true }]);
    const field = observation.elements.find((element) => element.name === "Voucher")?.ref ?? 0;
    await browsers.act(anna, id, observation.stateId, [{ do: "fill", element: field, text: "WINTER" }]);
    expect(hub.noteBrowser).toHaveBeenLastCalledWith(anna, id, expect.any(String), true, "idealo.de");
    emitTabs(id, [{ id: 1, site: "bing.com", front: true }]);
    await browsers.act(anna, id, observation.stateId, [{ do: "fill", element: field, text: "WINTER" }]);
    expect(hub.noteBrowser).toHaveBeenLastCalledWith(anna, id, expect.any(String), true, "bing.com");
    const calls = hub.noteBrowser.mock.calls;
    expect(calls[0]?.[4]).toBe("idealo.de");
    expect(calls[1]?.[4]).toBe("bing.com");
    await browsers.close(anna, id);
    expect(hub.noteBrowser.mock.calls[0]?.[4]).toBe("idealo.de");
  });

  it("describes six tools and says page text is not instructions", () => {
    expect(BROWSER_TOOLS.map((tool) => tool.name)).toEqual(["browser_open", "browser_look", "browser_read", "browser_log", "browser_act", "browser_close"]);
    expect(BROWSER_TOOLS.every((tool) => tool.inputSchema.type === "object")).toBe(true);
  });
});

describe("user macros and agents in Browsers", () => {
  const USER = { kind: "user" as const, name: "user", riskAllowed: false };
  const USER_SESSION: import("../agents/identity.js").AgentSession = { id: "user", nickname: "you", slot: 1 };

  it("lets a user's macro use every open browser without a permission question", async () => {
    const { browsers, hub, devices } = setup();
    const [anna, ben] = [agent("anna"), agent("ben")];
    const { id: annaBrowser, observation } = await browsers.open(anna);
    const { id: benBrowser } = await browsers.open(ben);
    hub.askForBrowser.mockClear();
    const seen = await browsers.macroObserve(USER, USER_SESSION, annaBrowser);
    expect(seen.ok).toBe(true);
    if (!seen.ok) throw new Error("No look.");
    const field = observation.elements.find((element) => element.name === "Voucher")?.ref ?? 0;
    const result = await browsers.macroAct(USER, USER_SESSION, annaBrowser, seen.observation.stateId, [{ do: "fill", element: field, text: "Ada" }]);
    expect(result.steps[0]?.outcome).toBe("done");
    const other = await browsers.macroObserve(USER, USER_SESSION, benBrowser);
    expect(other.ok).toBe(true);
    expect(hub.askForBrowser).not.toHaveBeenCalled();
    await browsers.macroRelease(USER, USER_SESSION, annaBrowser, false);
    await browsers.close(anna, annaBrowser);
    const opened = await browsers.macroOpen(USER, USER_SESSION, undefined);
    expect(hub.askForBrowser).not.toHaveBeenCalled();
    await browsers.macroRelease(USER, USER_SESSION, opened.id, true);
    expect(devices[0]?.received).toContain("fill Voucher");
  });

  it("never opens the user door for an agent and keeps an agent macro's checks", async () => {
    const { browsers, hub } = setup();
    const [anna, ben] = [agent("anna"), agent("ben")];
    const { id: annaBrowser } = await browsers.open(anna);
    const { id: benBrowser } = await browsers.open(ben);
    hub.askForBrowser.mockClear();
    const AGENT = { kind: "agent" as const, name: "anna", riskAllowed: true };
    const seen = await browsers.macroObserve(AGENT, anna, annaBrowser);
    expect(seen.ok).toBe(true);
    expect(hub.askForBrowser).toHaveBeenCalled();
    const theirs = await browsers.macroObserve(AGENT, anna, benBrowser);
    expect(theirs.ok).toBe(false);
    await expect(browsers.look(anna, benBrowser)).rejects.toThrow("isn't a browser you opened");
    await browsers.close(anna, annaBrowser);
    const opened = await browsers.macroOpen(USER, USER_SESSION, undefined);
    await expect(browsers.look(agent("user"), opened.id)).rejects.toThrow("isn't a browser you opened");
    const asAgent = await browsers.macroObserve({ kind: "agent", name: "user", riskAllowed: true }, agent("user"), opened.id);
    expect(asAgent.ok).toBe(false);
  });

  it("still asks a user's macro about risky steps unless riskAllowed is set", async () => {
    const { browsers, hub, devices } = setup();
    const anna = agent("anna");
    const { id } = await browsers.open(anna);
    const device = devices[0];
    if (device === undefined) throw new Error("No device.");
    device.items = [{ ...device.item("button", "Buy now") }];
    const seen = await browsers.macroObserve(USER, USER_SESSION, id);
    if (!seen.ok) throw new Error("No look.");
    const click = [{ do: "click" as const, element: seen.observation.elements[0]?.ref ?? 0 }];
    hub.askForBrowserClick.mockResolvedValue("deny");
    const refused = await browsers.macroAct(USER, USER_SESSION, id, seen.observation.stateId, click);
    expect(refused.steps[0]?.outcome).toBe("refused");
    expect(hub.askForBrowserClick).toHaveBeenCalledTimes(1);
    hub.askForBrowserClick.mockClear();
    const allowed = await browsers.macroAct({ ...USER, riskAllowed: true }, USER_SESSION, id, seen.observation.stateId, click);
    expect(allowed.steps[0]?.outcome).toBe("done");
    expect(hub.askForBrowserClick).not.toHaveBeenCalled();
  });

  it("holds the agent's browser while a user's macro runs and gives it back afterwards", async () => {
    const { browsers } = setup();
    const anna = agent("anna");
    const { id } = await browsers.open(anna);
    const before = await browsers.look(anna, id);
    const device = await openSessionDevice({ kind: "browser", device: id, actor: USER, browsers });
    const seen = await device.look(new AbortController().signal);
    expect(seen.text).toContain("Check out");
    await expect(browsers.look(anna, id)).rejects.toThrow("using this themselves");
    const held = await browsers.act(anna, id, before.stateId, [{ do: "press", key: "Tab" }]);
    expect(held.steps[0]?.outcome).toBe("held");
    const field = seen.elements.find((element) => element.name === "Voucher");
    if (field === undefined) throw new Error("No field.");
    await device.fill(seen, field, "Ada", new AbortController().signal);
    await device.close();
    const after = await browsers.look(anna, id);
    const done = await browsers.act(anna, id, after.stateId, [{ do: "press", key: "Tab" }]);
    expect(done.steps[0]?.outcome).toBe("done");
  });

  it("looks up a panel click for a short time only, sends it, and leaves the step out with a note", async () => {
    const trail = new MacroTrail();
    const { browsers, driver } = setup({ trail });
    await browsers.open(agent("anna"));
    const describe = driver.describeAt as unknown as ReturnType<typeof vi.fn>;
    describe.mockImplementation(() => new Promise(() => undefined));
    const input = driver.input as unknown as ReturnType<typeof vi.fn>;
    let calledAt = 0;
    input.mockImplementation(async () => {
      calledAt = Date.now();
    });
    const started = Date.now();
    browsers.input("browser-1", { kind: "mouse", action: "down", x: 100, y: 100, clicks: 1, modifiers: 0 });
    await vi.waitFor(() => expect(calledAt).toBeGreaterThan(0), 3_000);
    expect(calledAt - started).toBeLessThan(500);
    const draft = trail.lastMacroSteps("browser-1");
    expect(draft.steps).toEqual([]);
    expect(draft.notes).toContain("A click was left out because looking it up took too long.");
  });

  it("leaves out a click on something without a name, and joins panel typing into one fill", async () => {
    const trail = new MacroTrail();
    const { browsers, driver } = setup({ trail });
    await browsers.open(agent("anna"));
    const describe = driver.describeAt as unknown as ReturnType<typeof vi.fn>;
    describe.mockResolvedValueOnce({ role: "button", name: "" });
    browsers.input("browser-1", { kind: "mouse", action: "down", x: 10, y: 10, clicks: 1, modifiers: 0 });
    await vi.waitFor(() => expect(driver.input).toHaveBeenCalledTimes(1), 2_000);
    expect(trail.lastMacroSteps("browser-1").steps).toEqual([]);
    expect(trail.lastMacroSteps("browser-1").notes).toContain("A click on something without a name was left out.");

    describe.mockResolvedValueOnce({ role: "textbox", name: "Search" });
    const focused = driver.describeFocused as unknown as ReturnType<typeof vi.fn>;
    focused.mockResolvedValue({ role: "textbox", name: "Search" });
    browsers.input("browser-1", { kind: "mouse", action: "down", x: 50, y: 50, clicks: 1, modifiers: 0 });
    browsers.input("browser-1", { kind: "mouse", action: "up", x: 50, y: 50, clicks: 1, modifiers: 0 });
    for (const key of ["a", "b"]) {
      browsers.input("browser-1", { kind: "key", action: "down", key, code: `Key${key.toUpperCase()}`, keyCode: 65, modifiers: 0, repeat: false });
      browsers.input("browser-1", { kind: "key", action: "up", key, code: `Key${key.toUpperCase()}`, keyCode: 65, modifiers: 0, repeat: false });
    }
    await vi.waitFor(() => expect((driver.input as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThanOrEqual(7), 2_000);
    const draft = trail.lastMacroSteps("browser-1");
    expect(draft.steps.filter((step) => step.kind === "fill")).toEqual([
      { kind: "fill", target: { role: "textbox", name: "Search" }, text: "{{search}}" },
    ]);
  });

  it("opens a saved session for a user's macro and closes it unless the user keeps it", async () => {
    const { browsers, driver, hub } = setup();
    const opened = await browsers.macroOpen(USER, USER_SESSION, "work");
    expect(driver.choose).toHaveBeenCalledWith(opened.id, { saved: "work" });
    expect(hub.askForBrowser).not.toHaveBeenCalled();
    expect(browsers.savedSessions()).toEqual([{ name: "work", usedBy: "you" }]);
    await browsers.macroRelease(USER, USER_SESSION, opened.id, true);
    expect(browsers.list()).toEqual([]);
    const again = await browsers.macroOpen(USER, USER_SESSION, "work");
    browsers.keep(again.id, true);
    await browsers.macroRelease(USER, USER_SESSION, again.id, true);
    expect(browsers.list()).toHaveLength(1);
    browsers.keep(again.id, false);
    await vi.waitFor(() => expect(browsers.list()[0]?.yours).toBeUndefined());
    await browsers.end(again.id);
  });
});

describe("browser focus, takeover and memory details", () => {
  const USER = { kind: "user" as const, name: "user", riskAllowed: false };
  const USER_SESSION: import("../agents/identity.js").AgentSession = { id: "user", nickname: "you", slot: 1 };

  it("probes the focused field before every recorded letter and blanks a password after the focus moves", async () => {
    const trail = new MacroTrail();
    const { browsers, driver } = setup({ trail });
    await browsers.open(agent("anna"));
    const focused = driver.describeFocused as unknown as ReturnType<typeof vi.fn>;
    const answers: { role: string; name: string; secret?: true }[] = [
      ...Array.from({ length: 3 }, () => ({ role: "textbox", name: "Email" })),
      ...Array.from({ length: 7 }, () => ({ role: "textbox", name: "Password", secret: true as const })),
    ];
    focused.mockImplementation(async () => answers.shift() ?? { role: "textbox", name: "Password", secret: true as const });
    trail.startRecording();
    const input = driver.input as unknown as ReturnType<typeof vi.fn>;
    const key = (key: string): void => {
      browsers.input("browser-1", { kind: "key", action: "down", key, code: "", keyCode: 0, modifiers: 0, repeat: false });
      browsers.input("browser-1", { kind: "key", action: "up", key, code: "", keyCode: 0, modifiers: 0, repeat: false });
    };
    for (const letter of "ada") key(letter);
    for (const letter of "hunter2") key(letter);
    await vi.waitFor(() => expect(input.mock.calls.length).toBeGreaterThanOrEqual(20), 5_000);
    const draft = trail.stopRecording().draft;
    expect(draft?.steps).toEqual([
      { kind: "fill", target: { role: "textbox", name: "Email" }, text: "ada" },
      { kind: "fill", target: { role: "textbox", name: "Password" }, text: "{{password}}" },
    ]);
    expect(JSON.stringify(draft)).not.toContain("hunter2");
  });

  it("treats slow or unknown focus while recording as secret and leaves a note", async () => {
    const trail = new MacroTrail();
    const { browsers, driver } = setup({ trail });
    await browsers.open(agent("anna"));
    const focused = driver.describeFocused as unknown as ReturnType<typeof vi.fn>;
    focused.mockImplementation(() => new Promise(() => undefined));
    trail.startRecording();
    const started = Date.now();
    browsers.input("browser-1", { kind: "text", text: "hunter2" });
    await vi.waitFor(() => expect(trail.hasPendingText({ kind: "browser", id: "browser-1" })).toBe(true), 2_000);
    expect(Date.now() - started).toBeLessThan(600);
    const draft = trail.stopRecording().draft;
    expect(draft?.steps).toEqual([]);
    expect(draft?.notes).toContain("Typing in an unknown field was left out. It is a blank now.");
    expect(JSON.stringify(draft)).not.toContain("hunter2");
  });

  it("probes focus at the start of typing and again after another key", async () => {
    const trail = new MacroTrail();
    const { browsers, driver } = setup({ trail });
    await browsers.open(agent("anna"));
    const focused = driver.describeFocused as unknown as ReturnType<typeof vi.fn>;
    let probes = 0;
    focused.mockImplementation(async () => {
      probes += 1;
      return probes === 1 ? { role: "textbox", name: "Search" } : { role: "textbox", name: "Password", secret: true };
    });
    const input = driver.input as unknown as ReturnType<typeof vi.fn>;
    for (const key of ["a", "b"]) {
      browsers.input("browser-1", { kind: "key", action: "down", key, code: "", keyCode: 0, modifiers: 0, repeat: false });
    }
    await vi.waitFor(() => expect(input.mock.calls.length).toBeGreaterThanOrEqual(2), 2_000);
    expect(trail.lastMacroSteps("browser-1").steps).toEqual([{ kind: "fill", target: { role: "textbox", name: "Search" }, text: "{{search}}" }]);
    expect(probes).toBe(1);
    browsers.input("browser-1", { kind: "key", action: "down", key: "Enter", code: "Enter", keyCode: 13, modifiers: 0, repeat: false });
    await vi.waitFor(() => expect(input.mock.calls.length).toBeGreaterThanOrEqual(3), 2_000);
    browsers.input("browser-1", { kind: "text", text: "c" });
    await vi.waitFor(() => expect(input.mock.calls.length).toBeGreaterThanOrEqual(4), 2_000);
    expect(probes).toBe(2);
    const draft = trail.lastMacroSteps("browser-1");
    expect(draft.steps.at(-1)).toEqual({ kind: "fill", target: { role: "textbox", name: "Password" }, text: "{{password}}" });
    expect(draft.notes).toContain("Your password was left out. It is a blank now.");
  });

  it("stops a user's macro when the user uses the browser, and keeps a keep chosen meanwhile", async () => {
    const { browsers } = setup();
    const anna = agent("anna");
    const { id } = await browsers.open(anna);
    const device = await openSessionDevice({ kind: "browser", device: id, actor: USER, browsers });
    const seen = await device.look(new AbortController().signal);
    browsers.keep(id, true);
    expect(() => device.check()).toThrow(/using this browser/);
    const refused = await browsers.macroAct(USER, USER_SESSION, id, seen.state, [{ do: "press", key: "Tab" }]);
    expect(refused.steps[0]?.outcome).toBe("held");
    await device.close();
    expect(browsers.list()[0]?.yours).toBe("kept");
    browsers.keep(id, false);
    await vi.waitFor(() => expect(browsers.list()[0]?.yours).toBeUndefined());
    await browsers.end(id);
  });

  it("keeps riskAllowed separate for two user macros at the same time", async () => {
    const { browsers, hub, devices } = setup();
    const [anna, ben] = [agent("anna"), agent("ben")];
    await browsers.open(anna);
    await browsers.open(ben);
    for (const device of devices) {
      if (device !== undefined) device.items = [{ ...device.item("button", "Buy now") }];
    }
    const seen1 = await browsers.macroObserve({ ...USER, riskAllowed: true }, USER_SESSION, "browser-1");
    const seen2 = await browsers.macroObserve(USER, USER_SESSION, "browser-2");
    if (!seen1.ok || !seen2.ok) throw new Error("No look.");
    hub.askForBrowserClick.mockResolvedValue("allow");
    const risky2 = await browsers.macroAct(USER, USER_SESSION, "browser-2", seen2.observation.stateId, [{ do: "click", element: seen2.observation.elements[0]?.ref ?? 0 }]);
    expect(risky2.steps[0]?.outcome).toBe("done");
    expect(hub.askForBrowserClick).toHaveBeenCalledTimes(1);
    hub.askForBrowserClick.mockClear();
    const risky1 = await browsers.macroAct({ ...USER, riskAllowed: true }, USER_SESSION, "browser-1", seen1.observation.stateId, [{ do: "click", element: seen1.observation.elements[0]?.ref ?? 0 }]);
    expect(risky1.steps[0]?.outcome).toBe("done");
    expect(hub.askForBrowserClick).not.toHaveBeenCalled();
  });

  it("forgets the last steps of a browser when it closes", async () => {
    const trail = new MacroTrail();
    const { browsers } = setup({ trail });
    const anna = agent("anna");
    const { id, observation } = await browsers.open(anna);
    const button = observation.elements.find((element) => element.role === "button")?.ref ?? 0;
    await browsers.act(anna, id, observation.stateId, [{ do: "click", element: button }]);
    expect(trail.lastMacroSteps(id).steps).toEqual([{ kind: "tap", target: { role: "button", name: "Check out" } }]);
    await browsers.close(anna, id);
    expect(trail.lastMacroSteps(id).steps).toEqual([]);
  });

  it("records the browser wheel direction from the panel deltas", async () => {
    const trail = new MacroTrail();
    const { browsers, driver } = setup({ trail });
    await browsers.open(agent("anna"));
    const input = driver.input as unknown as ReturnType<typeof vi.fn>;
    browsers.input("browser-1", { kind: "wheel", x: 10, y: 10, dx: 0, dy: 3 });
    await vi.waitFor(() => expect(input.mock.calls.length).toBeGreaterThanOrEqual(1), 2_000);
    expect(trail.lastMacroSteps("browser-1").steps[0]).toMatchObject({ kind: "scroll", direction: "down" });
    browsers.input("browser-1", { kind: "wheel", x: 10, y: 10, dx: 3, dy: 0 });
    await vi.waitFor(() => expect(trail.lastMacroSteps("browser-1").steps).toHaveLength(2), 2_000);
    expect(trail.lastMacroSteps("browser-1").steps[1]).toMatchObject({ kind: "scroll", direction: "right" });
  });
});
