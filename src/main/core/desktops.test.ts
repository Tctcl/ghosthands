import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentAction } from "../../shared/agents.js";
import { createSession, type AgentSession } from "../agents/identity.js";
import { closedApp, parseDesktopKey } from "../drivers/desktop/apps.js";
import { DesktopDriver } from "../drivers/desktop/driver.js";
import { DesktopHelper, type DesktopNode, type DesktopWindow } from "../drivers/desktop/helper.js";
import { Desktops } from "./desktops.js";
import type { AppsEvent } from "../../shared/desktops.js";

const NOTES = "C:\\Apps\\notes.exe";
const window = (change: Partial<DesktopWindow> = {}): DesktopWindow => ({
  window: "100", pid: 10, exe: NOTES, title: "Notes", elevated: false, minimized: false, front: true, width: 800, height: 600, ...change,
});
const node = (key: string, role: string, name: string, change: Partial<DesktopNode> = {}): DesktopNode => ({
  key, role, name, password: false, enabled: true, focused: false, offscreen: false, x: 10, y: 10, width: 80, height: 20, patterns: [], ...change,
});

/** Speaks the helper's protocol and behaves like a small app. */
class FakeHelper {
  windows = [window()];
  nodes = [node("a", "edit", "Title"), node("b", "button", "Save"), node("c", "button", "Send message"), node("d", "edit", "Password", { password: true })];
  covered = false;
  readonly did: string[] = [];
  /** Runs before a request is answered. */
  before: (ask: Record<string, unknown>) => void = () => undefined;
  private readonly input = new PassThrough();
  private readonly output = new PassThrough();
  readonly helper: DesktopHelper;

  constructor() {
    createInterface({ input: this.input }).on("line", (line) => this.answer(JSON.parse(line) as Record<string, unknown>));
    this.helper = new DesktopHelper({ input: this.input, output: this.output, kill: () => undefined });
  }

  user(): void {
    this.output.write('{"event":"user"}\n');
  }

  crash(): void {
    this.output.end();
  }

  private answer(ask: Record<string, unknown>): void {
    this.before(ask);
    const say = (more: object): void => void (this.output.writableEnded || this.output.write(`${JSON.stringify({ id: ask["id"], ...more })}\n`));
    const found = this.nodes.find(({ key }) => key === ask["key"]);
    switch (ask["do"]) {
      case "list":
        return say({ ok: true, result: { windows: this.windows } });
      case "tree":
        return say({ ok: true, result: { nodes: this.nodes, cut: false } });
      case "check":
        if (found === undefined) return say({ ok: false, code: "gone", message: "It is gone." });
        return say({ ok: true, result: { ...found, at: { x: this.nodes.indexOf(found), y: 5 }, reachable: !this.covered } });
      case "picture":
        return say({ ok: true, result: { jpeg: "AAAA", width: 1, height: 1 } });
      case "cursor":
        return say({ ok: true, result: {} });
      default: {
        this.did.push([ask["do"], ask["key"] ?? ask["text"] ?? ask["x"], ...((ask["modifiers"] as string[] | undefined) ?? [])].filter((part) => part !== undefined).join(" "));
        if (ask["do"] === "click") this.nodes = this.nodes.map((item, index) => ({ ...item, focused: index === ask["x"] }));
        if (ask["do"] === "text") this.nodes = this.nodes.map((item) => (item.focused ? { ...item, value: ask["text"] as string } : item));
        return say({ ok: true, result: {} });
      }
    }
  }
}

let running: Desktops | undefined;
afterEach(() => running?.stop());

function setup(answers: { app?: "allow" | "deny" | "pending"; click?: "allow" | "deny"; turnWaitMs?: number } = {}) {
  const fake = new FakeHelper();
  const asked: string[] = [];
  const clicks: string[] = [];
  const log: string[] = [];
  const events: AppsEvent[] = [];
  const drawn: AgentAction[] = [];
  const noted: Array<{ readonly app: string; readonly name?: string }> = [];
  let time = 0;
  const desktops = new Desktops({
    driver: new DesktopDriver(() => fake.helper, () => ({ exe: "C:\\Ghosthands.exe", pids: new Set([1]) })),
    helper: () => fake.helper,
    hub: {
      assertAgentCanAct: () => undefined,
      hasSession: () => true,
      askForDesktop: async (_agent, capability, app) => {
        asked.push(`${capability} ${app ?? "desktop"}`);
        return app === undefined ? "allow" : (answers.app ?? "allow");
      },
      askForDesktopClick: async (_agent, _app, { kind, label }) => {
        clicks.push(`${kind} ${label}`);
        return answers.click ?? "deny";
      },
      noteDesktop: (_agent, app, _summary, _ok, name) => void noted.push({ app, ...(name === undefined ? {} : { name }) }),
    },
    appendLog: (line) => void log.push(line),
    draw: (action) => void drawn.push(action),
    emit: (event) => void events.push(event),
    showMs: 5,
    drawMs: 0,
    holdMs: 50,
    ...(answers.turnWaitMs === undefined ? {} : { turnWaitMs: answers.turnWaitMs }),
    now: () => time,
  });
  running = desktops;
  return { fake, desktops, asked, clicks, log, events, drawn, noted, pass: (ms: number) => void (time += ms) };
}
const agent = (name: string): AgentSession => Object.assign(createSession(name), { nickname: name });

describe("Desktops", () => {
  it("fills a field and clicks a button after asking for the app", async () => {
    const { fake, desktops, asked, log } = setup();
    const anna = agent("anna");
    const [app] = await desktops.apps(anna);
    expect(app).toMatchObject({ id: "app-1", name: "notes" });
    const seen = await desktops.look(anna, "app-1");
    expect(seen.text).toContain("Title");
    const result = await desktops.act(anna, "app-1", seen.stateId, [
      { do: "fill", element: 1, text: "Milk" },
      { do: "click", element: 2 },
    ]);
    expect(result.steps.map(({ outcome }) => outcome)).toEqual(["done", "done"]);
    expect(fake.did.filter((step) => step !== "release")).toEqual(["click 0", "key Home ctrl", "key End ctrl shift", "text Milk", "click 1"]);
    expect(new Set(asked)).toEqual(new Set(["view desktop", `view ${NOTES}`, `control ${NOTES}`]));
    // The text itself is never logged.
    expect(log.join()).not.toContain("Milk");
  });

  it("gives an app a panel once an agent may see it, with pictures only while it is shown", async () => {
    const { fake, desktops, events } = setup();
    const kinds = (): string[] => events.map(({ kind }) => kind);
    const anna = agent("anna");
    await desktops.apps(anna);
    expect(events).toEqual([]);
    await desktops.look(anna, "app-1");
    expect(events).toEqual([{ kind: "open", app: { id: "app-1", name: "notes", title: "Notes", agentName: "anna", slot: anna.slot } }]);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(kinds()).toEqual(["open"]);
    desktops.watch(1, "app-1", true);
    await vi.waitFor(() => expect(kinds()).toContain("picture"));
    desktops.forgetWindow(1);
    fake.windows = [window({ title: "Notes *" })];
    await vi.waitFor(() => expect(desktops.list()[0]?.title).toBe("Notes *"));
    fake.windows = [];
    await vi.waitFor(() => expect(kinds().at(-1)).toBe("closed"));
    expect(desktops.list()).toEqual([]);
  });

  it("keeps the program's name in activity entries after its window title changes", async () => {
    const { fake, desktops, noted } = setup();
    const anna = agent("anna");
    await desktops.apps(anna);
    const seen = await desktops.look(anna, "app-1");
    await desktops.act(anna, "app-1", seen.stateId, [{ do: "click", element: 2 }]);
    expect(noted[0]).toEqual({ app: "app-1", name: "notes" });
    fake.windows = [window({ title: "Saved notes" })];
    await vi.waitFor(() => expect(desktops.list()[0]?.title).toBe("Saved notes"));
    const again = await desktops.look(anna, "app-1", { all: true });
    await desktops.act(anna, "app-1", again.stateId, [{ do: "click", element: 2 }]);
    expect(noted[1]).toEqual({ app: "app-1", name: "notes" });
  });

  it("tells the window where the agent's cursor is, with the app's id, so a panel can show it", async () => {
    const { desktops, drawn } = setup();
    const anna = agent("anna");
    await desktops.apps(anna);
    const seen = await desktops.look(anna, "app-1", { all: true });
    await desktops.act(anna, "app-1", seen.stateId, [
      { do: "fill", element: 1, text: "Milk" },
      { do: "click", element: 2 },
    ]);
    expect(drawn).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ serial: "app-1", agentName: "anna", slot: anna.slot, kind: "text", label: "typing" }),
        expect.objectContaining({ serial: "app-1", agentName: "anna", slot: anna.slot, kind: "tap" }),
      ]),
    );
  });

  it("keeps sending pictures while one window still watches an app", async () => {
    const { desktops, events } = setup();
    const anna = agent("anna");
    await desktops.apps(anna);
    await desktops.look(anna, "app-1");
    await new Promise((resolve) => setTimeout(resolve, 20));
    desktops.watch(1, "app-1", true);
    desktops.watch(2, "app-1", true);
    await vi.waitFor(() => expect(events.some(({ kind }) => kind === "picture")).toBe(true));
    desktops.forgetWindow(1);
    const before = events.filter(({ kind }) => kind === "picture").length;
    await vi.waitFor(() => expect(events.filter(({ kind }) => kind === "picture").length).toBeGreaterThan(before));
    desktops.forgetWindow(2);
    const after = events.filter(({ kind }) => kind === "picture").length;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(events.filter(({ kind }) => kind === "picture").length).toBe(after);
  });

  it("lets go of an app when the user closes its panel, and leaves the app open", async () => {
    const { fake, desktops, events } = setup();
    const anna = agent("anna");
    await desktops.apps(anna);
    const seen = await desktops.look(anna, "app-1");
    await desktops.end("app-1");
    expect(events.at(-1)).toEqual({ kind: "closed", id: "app-1" });
    expect((await desktops.act(anna, "app-1", seen.stateId, [{ do: "click", element: 2 }])).steps[0]?.outcome).not.toBe("done");
    expect(fake.did.filter((step) => step !== "release")).toEqual([]);
    expect(fake.windows).toHaveLength(1);
  });

  it("shows and sends nothing without permission", async () => {
    const { fake, desktops, events } = setup({ app: "deny" });
    const anna = agent("anna");
    await desktops.apps(anna);
    await expect(desktops.look(anna, "app-1")).rejects.toThrow("allow");
    expect(events).toEqual([]);
    expect(fake.did.filter((step) => step !== "release")).toEqual([]);
  });

  it("asks before a button that sends something, also when Enter presses it", async () => {
    const { fake, desktops, clicks } = setup();
    const anna = agent("anna");
    await desktops.apps(anna);
    const seen = await desktops.look(anna, "app-1");
    expect((await desktops.act(anna, "app-1", seen.stateId, [{ do: "click", element: 3 }])).steps[0]?.outcome).toBe("refused");
    fake.nodes = fake.nodes.map((item) => ({ ...item, focused: item.key === "c" }));
    const again = await desktops.look(anna, "app-1");
    expect((await desktops.act(anna, "app-1", again.stateId, [{ do: "press", key: "Enter" }])).steps[0]?.outcome).toBe("refused");
    fake.nodes = fake.nodes.map((item) => ({ ...item, focused: item.key === "a" }));
    const field = await desktops.look(anna, "app-1", { all: true });
    // Enter in the field, or a line break in its text, may send too.
    expect((await desktops.act(anna, "app-1", field.stateId, [{ do: "press", key: "Enter" }])).steps[0]?.outcome).toBe("refused");
    expect((await desktops.act(anna, "app-1", field.stateId, [{ do: "fill", element: 1, text: "Hi\n" }])).steps[0]?.outcome).toBe("refused");
    expect(clicks).toHaveLength(4);
    expect(fake.did.filter((step) => step !== "release")).toEqual([]);
  });

  it("asks by everything in the window, not only by what a search showed", async () => {
    const { fake, desktops, clicks } = setup();
    fake.nodes = [node("a", "edit", "Amount", { focused: true }), node("b", "text", "Delete your account?"), node("c", "button", "Yes"), node("d", "button", "Buy now"), node("e", "edit", "Delete account")];
    const anna = agent("anna");
    await desktops.apps(anna);
    const yes = await desktops.look(anna, "app-1", { find: "Yes" });
    expect(yes.elements).toHaveLength(1);
    expect((await desktops.act(anna, "app-1", yes.stateId, [{ do: "click", element: yes.elements[0]?.ref ?? 0 }])).steps[0]?.outcome).toBe("refused");
    const none = await desktops.look(anna, "app-1", { find: "zzz" });
    expect((await desktops.act(anna, "app-1", none.stateId, [{ do: "press", key: "Enter" }])).steps[0]?.outcome).toBe("refused");
    const all = await desktops.look(anna, "app-1", { all: true });
    expect((await desktops.act(anna, "app-1", all.stateId, [{ do: "click", element: all.elements.find(({ name }) => name === "Delete account")?.ref ?? 0 }])).steps[0]?.outcome).toBe("refused");
    expect(clicks).toEqual(["delete_account Yes", "delete_account Delete your account?", "delete_account Delete account"]);
    expect(fake.did.filter((step) => step !== "release")).toEqual([]);
  });

  it("never pastes from a menu, by click or by Enter", async () => {
    const { fake, desktops } = setup();
    fake.nodes = [node("a", "menuitem", "&Paste\tCtrl+V"), node("b", "menuitem", "Einfügen", { focused: true }), node("c", "menuitem", "Pastels")];
    const anna = agent("anna");
    await desktops.apps(anna);
    const seen = await desktops.look(anna, "app-1", { all: true });
    const act = async (action: Parameters<Desktops["act"]>[3][number]) => (await desktops.act(anna, "app-1", seen.stateId, [action])).steps[0]?.outcome;
    expect([await act({ do: "click", element: 1 }), await act({ do: "click", element: 2 }), await act({ do: "press", key: "Enter" })]).toEqual(["refused", "refused", "refused"]);
    expect(fake.did.filter((step) => step !== "release")).toEqual([]);
    expect(await act({ do: "click", element: 3 })).toBe("done");
  });

  it("sends nothing when the element changed, is covered, or another window is in front", async () => {
    const { fake, desktops } = setup();
    const anna = agent("anna");
    await desktops.apps(anna);
    const click = async (change: () => void): Promise<string | undefined> => {
      const seen = await desktops.look(anna, "app-1", { all: true });
      change();
      return (await desktops.act(anna, "app-1", seen.stateId, [{ do: "click", element: 2 }])).steps[0]?.outcome;
    };
    expect(await click(() => void (fake.covered = true))).toBe("stale");
    fake.covered = false;
    expect(await click(() => void (fake.nodes = fake.nodes.map((item) => (item.key === "b" ? { ...item, name: "Delete all" } : item))))).toBe("stale");
    expect(await click(() => void (fake.windows = [window({ window: "101", title: "Sure?" }), window({ front: false })]))).toBe("stale");
    expect(fake.did.filter((step) => step !== "release")).toEqual([]);
  });

  it("types nothing when another field got the focus", async () => {
    const { fake, desktops } = setup();
    const anna = agent("anna");
    await desktops.apps(anna);
    const seen = await desktops.look(anna, "app-1");
    let clicked = false;
    fake.before = (ask) => {
      if (ask["do"] === "click") clicked = true;
      else if (clicked) fake.nodes = fake.nodes.map((item) => ({ ...item, focused: item.key === "d" }));
    };
    const result = await desktops.act(anna, "app-1", seen.stateId, [{ do: "fill", element: 1, text: "Milk" }]);
    expect(result.steps[0]?.outcome).not.toBe("done");
    expect(fake.did.join()).not.toContain("Milk");
  });

  it("lets go when the user moves the mouse, and goes on afterwards", async () => {
    const { fake, desktops } = setup();
    const anna = agent("anna");
    await desktops.apps(anna);
    const seen = await desktops.look(anna, "app-1");
    fake.user();
    await vi.waitFor(() => expect(fake.did).toContain("release"));
    expect((await desktops.act(anna, "app-1", seen.stateId, [{ do: "click", element: 2 }])).steps.map(({ outcome }) => outcome)).not.toContain("done");
    expect(fake.did.join()).not.toContain("click");
    await new Promise((resolve) => void setTimeout(resolve, 80));
    const later = await desktops.look(anna, "app-1");
    expect((await desktops.act(anna, "app-1", later.stateId, [{ do: "click", element: 2 }])).steps[0]?.outcome).toBe("done");
  });

  it("lets one agent at a time use the mouse and keyboard", async () => {
    const { desktops, pass } = setup();
    const anna = agent("anna");
    const ben = agent("ben");
    await desktops.apps(anna);
    const seen = await desktops.look(anna, "app-1");
    await desktops.act(anna, "app-1", seen.stateId, [{ do: "click", element: 2 }]);
    await expect(desktops.act(ben, "app-1", "x", [{ do: "click", element: 2 }])).rejects.toThrow("Another agent");
    pass(61_000);
    await expect(desktops.act(ben, "app-1", "x", [{ do: "click", element: 2 }])).resolves.toBeDefined();
  });

  it("doesn't say done when the helper stops in the middle", async () => {
    const { fake, desktops } = setup();
    const anna = agent("anna");
    await desktops.apps(anna);
    const seen = await desktops.look(anna, "app-1");
    fake.before = (ask) => {
      if (ask["do"] === "click") fake.crash();
    };
    const result = await desktops.act(anna, "app-1", seen.stateId, [{ do: "click", element: 2 }]);
    expect(["done", "refused"]).not.toContain(result.steps[0]?.outcome);
  });

  it("never lists closed apps", async () => {
    const { fake, desktops } = setup();
    fake.windows = [window({ pid: 11, exe: "C:\\x\\KeePassXC.exe" }), window({ pid: 12, elevated: true }), window({ pid: 1 }), window()];
    expect(await desktops.apps(agent("anna"))).toHaveLength(1);
  });
});

it("keeps agents out of apps that would give them more than an app", () => {
  const own = { exe: "C:\\Ghosthands.exe", pids: new Set([1]) };
  const no = (exe: string, change: Partial<DesktopWindow> = {}): string | undefined => closedApp(window({ exe, ...change }), own);
  for (const exe of ["C:\\W\\WindowsTerminal.exe", "C:\\W\\cmd.exe", "C:\\B\\chrome.exe", "C:\\P\\1Password.exe", "C:\\W\\regedit.exe", "c:\\ghosthands.EXE", ""]) expect(no(exe)).toBeDefined();
  expect(no(NOTES, { elevated: true })).toBeDefined();
  expect(no(NOTES)).toBeUndefined();
});

it("reads keys and refuses the ones that paste or leave the window", () => {
  expect(parseDesktopKey("ctrl+shift+s")).toEqual({ key: "S", modifiers: ["ctrl", "shift"] });
  expect(parseDesktopKey("enter")).toEqual({ key: "Enter", modifiers: [] });
  for (const key of ["Ctrl+V", "Shift+Insert", "Alt+Tab", "Alt+F4", "Ctrl+Escape", "Ctrl+Alt+Delete"]) expect(parseDesktopKey(key) ?? {}).not.toHaveProperty("key");
  expect(parseDesktopKey("Win+R")).toBeUndefined();
});

describe("user macros and agents in Desktops", () => {
  const USER = { kind: "user" as const, name: "user", riskAllowed: false };
  const USER_SESSION: import("../agents/identity.js").AgentSession = { id: "user", nickname: "you", slot: 1 };

  it("lets a user's macro use every app shown in Ghosthands without a permission question", async () => {
    const { desktops, asked } = setup();
    const anna = agent("anna");
    await desktops.apps(anna);
    await desktops.look(anna, "app-1");
    asked.length = 0;
    const seen = await desktops.macroObserve(USER, USER_SESSION, "app-1");
    expect(seen.ok).toBe(true);
    if (!seen.ok) throw new Error("No look.");
    const result = await desktops.macroAct(USER, USER_SESSION, "app-1", seen.observation.stateId, [{ do: "fill", element: 1, text: "Milk" }]);
    expect(result.steps[0]?.outcome).toBe("done");
    expect(asked).toEqual([]);
  });

  it("only lets a user's macro use apps that are shown in Ghosthands", async () => {
    const { desktops, fake, asked } = setup();
    const seen = await desktops.macroObserve(USER, USER_SESSION, "app-1");
    expect(seen).toMatchObject({ ok: false, outcome: "refused", reason: "permission" });
    const result = await desktops.macroAct(USER, USER_SESSION, "app-1", "state", [{ do: "click", element: 2 }]);
    expect(result.steps[0]?.outcome).toBe("refused");
    expect(asked).toEqual([]);
    expect(fake.did).toEqual([]);
  });

  it("keeps every permission check for an agent's macro", async () => {
    const { desktops, asked, fake } = setup({ app: "deny" });
    const anna = agent("anna");
    const AGENT = { kind: "agent" as const, name: "anna", riskAllowed: true };
    const seen = await desktops.macroObserve(AGENT, anna, "app-1");
    expect(seen.ok).toBe(false);
    expect(asked).toContain(`view ${NOTES}`);
    expect(fake.did).toEqual([]);
  });

  it("still asks a user's macro about risky buttons unless riskAllowed is set", async () => {
    const { desktops, clicks, fake } = setup();
    const anna = agent("anna");
    await desktops.look(anna, "app-1");
    clicks.length = 0;
    const seen = await desktops.macroObserve(USER, USER_SESSION, "app-1");
    if (!seen.ok) throw new Error("No look.");
    const click = [{ do: "click" as const, element: 3 }];
    const refused = await desktops.macroAct(USER, USER_SESSION, "app-1", seen.observation.stateId, click);
    expect(refused.steps[0]?.outcome).toBe("refused");
    expect(clicks).toEqual(["message Send message"]);
    clicks.length = 0;
    const allowed = await desktops.macroAct({ ...USER, riskAllowed: true }, USER_SESSION, "app-1", seen.observation.stateId, click);
    expect(allowed.steps[0]?.outcome).toBe("done");
    expect(clicks).toEqual([]);
    expect(fake.did.some((step) => step.startsWith("click"))).toBe(true);
  });

  it("brings a shown program to the front, and fails with plain words for one it cannot", async () => {
    const { desktops, fake } = setup();
    const anna = agent("anna");
    await desktops.look(anna, "app-1");
    const activated = await desktops.macroActivate(USER, USER_SESSION, "notes");
    expect(activated).toEqual({ id: "app-1", name: "notes" });
    expect(fake.did.some((step) => step.startsWith("front"))).toBe(true);
    await expect(desktops.macroActivate(USER, USER_SESSION, "Notepad")).rejects.toThrow("isn't open in Ghosthands");
    fake.helper.end();
    await expect(desktops.macroActivate(USER, USER_SESSION, "notes")).rejects.toThrow("desktop helper isn't running");
  });

  it("keeps riskAllowed separate for two user macros at the same time", async () => {
    const { desktops, fake, clicks } = setup();
    fake.windows = [window(), window({ window: "101", pid: 11 })];
    const anna = agent("anna");
    await desktops.apps(anna);
    const [first, second] = await desktops.apps(anna);
    if (first === undefined || second === undefined) throw new Error("No apps.");
    await desktops.look(anna, first.id);
    await desktops.look(anna, second.id);
    const seen1 = await desktops.macroObserve({ ...USER, riskAllowed: true }, USER_SESSION, first.id);
    const seen2 = await desktops.macroObserve(USER, USER_SESSION, second.id);
    if (!seen1.ok || !seen2.ok) throw new Error("No look.");
    clicks.length = 0;
    const risky2 = await desktops.macroAct(USER, USER_SESSION, second.id, seen2.observation.stateId, [{ do: "click", element: 3 }]);
    expect(risky2.steps[0]?.outcome).toBe("refused");
    expect(clicks).toEqual(["message Send message"]);
    clicks.length = 0;
    const risky1 = await desktops.macroAct({ ...USER, riskAllowed: true }, USER_SESSION, first.id, seen1.observation.stateId, [{ do: "click", element: 3 }]);
    expect(risky1.steps[0]?.outcome).toBe("done");
    expect(clicks).toEqual([]);
  });

  it("gives a user's macro the turn, tells agents, waits for a running action, and gives the turn back on release", async () => {
    const { fake, desktops } = setup({ turnWaitMs: 40 });
    const anna = agent("anna");
    await desktops.look(anna, "app-1");
    let release: (() => void) | undefined;
    const resetRelease = (): void => {
      release = undefined;
    };
    const originalClick = fake.helper.click.bind(fake.helper);
    fake.helper.click = () => new Promise<void>((resolve) => { release = resolve; });
    const agentAction = desktops.act(anna, "app-1", (await desktops.look(anna, "app-1")).stateId, [{ do: "click", element: 2 }]);
    await vi.waitFor(() => expect(release).toBeDefined());
    await expect(desktops.macroAct(USER, USER_SESSION, "app-1", (await desktops.look(anna, "app-1")).stateId, [{ do: "click", element: 2 }])).rejects.toThrow("Another action is still using the mouse and keyboard");
    release?.();
    resetRelease();
    await expect(agentAction).resolves.toBeDefined();

    const state = await desktops.look(anna, "app-1");
    const seen = await desktops.macroObserve(USER, USER_SESSION, "app-1");
    if (!seen.ok) throw new Error("No look.");
    const userAction = desktops.macroAct(USER, USER_SESSION, "app-1", seen.observation.stateId, [{ do: "click", element: 2 }]);
    await vi.waitFor(() => expect(release).toBeDefined());
    await expect(desktops.act(anna, "app-1", state.stateId, [{ do: "click", element: 2 }])).rejects.toThrow("user's macro is using the mouse and keyboard");
    release?.();
    await expect(userAction).resolves.toBeDefined();
    desktops.macroRelease(USER, USER_SESSION, "app-1");
    fake.helper.click = originalClick;
    const after = await desktops.look(anna, "app-1");
    await expect(desktops.act(anna, "app-1", after.stateId, [{ do: "click", element: 2 }])).resolves.toBeDefined();
  });

  it("does not need an open panel for an agent's macro check, but does for the user", () => {
    const { desktops } = setup();
    const anna = agent("anna");
    const AGENT = { kind: "agent" as const, name: "anna", riskAllowed: false };
    expect(() => desktops.macroCheck(AGENT, anna, "app-1")).not.toThrow();
    expect(() => desktops.macroCheck(USER, USER_SESSION, "app-1")).toThrow("isn't open in Ghosthands");
  });
});
