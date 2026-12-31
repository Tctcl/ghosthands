import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import { checkRecording, type Recording } from "../../shared/flows/recording.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import type { GameProfileFiles } from "../games/store.js";
import { WaysStore } from "../adapters/ways.js";
import { AgentHub, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n";
const SIZE = { width: 1000, height: 2000 };
const APP = "com.example.settings";

interface NodeSpec {
  readonly text?: string;
  readonly desc?: string;
  readonly id?: string;
  readonly cls?: string;
  readonly clickable?: boolean;
  readonly checkable?: boolean;
  readonly checked?: boolean;
  readonly focused?: boolean;
  readonly password?: boolean;
  readonly packageName?: string;
  readonly bounds: readonly [number, number, number, number];
}

function escapeAttr(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

function el(spec: NodeSpec): string {
  const [left, top, right, bottom] = spec.bounds;
  const checkable = spec.checkable ?? spec.checked !== undefined;
  const attrs = [
    `text="${escapeAttr(spec.text ?? "")}"`,
    `resource-id="${escapeAttr(spec.id === undefined ? "" : `${spec.packageName ?? APP}:id/${spec.id}`)}"`,
    `class="android.widget.${spec.cls ?? "TextView"}"`,
    `package="${spec.packageName ?? APP}"`,
    `content-desc="${escapeAttr(spec.desc ?? "")}"`,
    `clickable="${String(spec.clickable ?? false)}"`,
    `long-clickable="false"`,
    `scrollable="false"`,
    `checkable="${String(checkable)}"`,
    `checked="${String(spec.checked ?? false)}"`,
    `focused="${String(spec.focused ?? false)}"`,
    `password="${String(spec.password ?? false)}"`,
    `enabled="true"`,
    `visible-to-user="true"`,
    `bounds="[${left},${top}][${right},${bottom}]"`,
  ];
  return `<node ${attrs.join(" ")} />`;
}

function screen(...nodes: readonly string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?><hierarchy rotation="0">${nodes.join("")}</hierarchy>`;
}

function button(text: string, id: string, top = 500, packageName = APP): string {
  return el({ text, id, cls: "Button", clickable: true, packageName, bounds: [100, top, 900, top + 100] });
}

function textNode(text: string, id: string, top = 300, packageName = APP): string {
  return el({ text, id, cls: "TextView", packageName, bounds: [100, top, 900, top + 80] });
}

function switchRow(checked: boolean): string {
  return [
    el({ id: "row_dark", cls: "LinearLayout", clickable: true, bounds: [0, 400, 1000, 500] }),
    el({ text: "Dark theme", cls: "TextView", bounds: [50, 425, 600, 475] }),
    el({ id: "switch_dark", cls: "Switch", clickable: true, checked, bounds: [800, 425, 950, 475] }),
  ].join("");
}

function fieldScreen(password = false, focused = true, id = password ? "password_field" : "note_field"): string {
  return screen(
    textNode("Write note", "title", 300),
    el({
      id,
      cls: "EditText",
      focused,
      password,
      bounds: [100, 500, 900, 600],
    }),
  );
}

const HOME = screen(textNode("Settings", "title", 300), button("Open display", "open_display"));
const DISPLAY = screen(textNode("Dark theme", "title", 300), button("More", "more"));
const SENT = screen(textNode("Message sent", "sent", 300));
const NOTE_READY = screen(textNode("Note ready", "ready", 300));

function filesFor(files: Map<string, string>): GameProfileFiles {
  return {
    list: () => [...files.keys()],
    read: (name) => files.get(name),
    write: (name, content) => void files.set(name, content),
    remove: (name) => void files.delete(name),
  };
}

function setup(options: { xml?: string; open?: string; recordRuns?: () => ((recording: Recording) => void) | undefined } = {}) {
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  const startedApps: Array<{ readonly serial: string; readonly name: string }> = [];
  const files = new Map<string, string>();
  const ways = new WaysStore(filesFor(files));
  const reader = { xml: options.xml ?? HOME, reads: 0 };
  let inputHook: ((input: ScreenInput, call: number) => void) | undefined;
  let sleepHook: ((ms: number, call: number) => void) | undefined;
  let readHook: (() => void) | undefined;
  let startAppHook: ((name: string) => void) | undefined;
  let inputCalls = 0;
  let sleepCalls = 0;
  let time = Date.parse("2026-01-01T00:00:00Z");
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => SIZE,
    waitRunning: async () => undefined,
    input: (_serial, input) => {
      inputs.push(input);
      inputCalls += 1;
      inputHook?.(input, inputCalls);
    },
    startApp: (serial, name) => {
      startedApps.push({ serial, name });
      startAppHook?.(name);
    },
    wake: () => undefined,
    pasteText: () => undefined,
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(DEVICES);
    if (args.includes("power")) return Buffer.from(AWAKE);
    if (args.includes("window")) {
      return Buffer.from(`  mCurrentFocus=Window{1 u0 ${options.open ?? APP}/.Main}\n`);
    }
    return Buffer.from("");
  });
  const hub = new AgentHub({
    screens,
    runAdb,
    reader: {
      read: async () => {
        readHook?.();
        return { xml: reader.xml, size: SIZE, events: ++reader.reads };
      },
      stop: async () => undefined,
      running: () => true,
    },
    port: 47110,
    tokenStored: () => "plain",
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, true);
      if (event.kind === "capture") hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8]) });
    },
    appendLog: () => undefined,
    screenshotMaxSide: 2000,
    sleep: async (ms) => {
      sleepCalls += 1;
      sleepHook?.(ms, sleepCalls);
    },
    now: () => new Date(time),
    ways,
    recordRuns: options.recordRuns,
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  const touchDowns = (): ScreenInput[] =>
    inputs.filter((input) => input.kind === "touch" && input.action === "down");
  const setInputHook = (hook: ((input: ScreenInput, call: number) => void) | undefined) => {
    inputHook = hook;
  };
  const setSleepHook = (hook: ((ms: number, call: number) => void) | undefined) => {
    sleepHook = hook;
  };
  const setReadHook = (hook: (() => void) | undefined) => {
    readHook = hook;
  };
  const setStartAppHook = (hook: ((name: string) => void) | undefined) => {
    startAppHook = hook;
  };
  const advanceTime = (ms: number) => {
    time += ms;
  };
  return {
    hub,
    agent,
    events,
    inputs,
    files,
    ways,
    reader,
    startedApps,
    touchDowns,
    setInputHook,
    setSleepHook,
    setReadHook,
    setStartAppHook,
    advanceTime,
    sleepCalls: () => sleepCalls,
  };
}

function tapAtButton(x: number, y: number, onTap: () => void): (input: ScreenInput) => void {
  return (input) => {
    if (input.kind !== "touch" || input.action !== "down") return;
    if (input.x < x - 50 || input.x > x + 50 || input.y < y - 50 || input.y > y + 50) return;
    onTap();
  };
}

function chainScreen(at: number, done = false): string {
  return screen(
    textNode(`Step ${at}`, "step", 300),
    button("Next", "next", 500),
    ...(done ? [textNode("Goal done", "goal", 800)] : []),
  );
}

const OPEN_GOAL = { goal: "open display settings", doneWhen: { text: "Dark theme" } };

async function learnOpenDisplay(fixture: ReturnType<typeof setup>): Promise<void> {
  fixture.setInputHook(
    tapAtButton(500, 550, () => {
      fixture.reader.xml = DISPLAY;
    }),
  );
  const first = await fixture.hub.achieve(fixture.agent, "SERIAL1", OPEN_GOAL);
  expect(first).toMatchObject({ state: "do_it", steps: 0, learned: false });
  await fixture.hub.tap(fixture.agent, "SERIAL1", { x: 500, y: 550 });
  const second = await fixture.hub.achieve(fixture.agent, "SERIAL1", OPEN_GOAL);
  expect(second).toMatchObject({ state: "done", steps: 1, learned: true });
}

describe("achieve without a model", () => {
  it("learns a way from the agent's own steps and replays it", async () => {
    const fixture = setup();
    await learnOpenDisplay(fixture);
    expect(fixture.ways.list()).toHaveLength(1);
    expect(fixture.ways.list()[0]?.steps).toHaveLength(1);

    fixture.reader.xml = HOME;
    fixture.inputs.length = 0;
    const replayed = await fixture.hub.achieve(fixture.agent, "SERIAL1", OPEN_GOAL);
    expect(replayed).toMatchObject({ state: "done", steps: 1, learned: false });
    expect(replayed.text).toContain("Dark theme");
    expect(fixture.touchDowns()).toHaveLength(1);
    expect(fixture.startedApps).toEqual([]);
  });

  it("returns done in 0 steps when a switch is already in the wanted state", async () => {
    const fixture = setup({
      xml: screen(
        textNode("Settings", "title", 300),
        ...switchRow(true).split(/(?=<node)/).filter((part) => part.startsWith("<node")),
      ),
    });
    const result = await fixture.hub.achieve(fixture.agent, "SERIAL1", {
      goal: "dark theme is on",
      doneWhen: { text: "Dark theme", checked: true },
    });
    expect(result).toMatchObject({ state: "done", steps: 0, learned: false });
    expect(fixture.touchDowns()).toEqual([]);
  });

  it("only replays a switch tap when its state is still the same", async () => {
    const fixture = setup({
      xml: screen(textNode("Settings", "title", 300), ...switchRow(false).split(/(?=<node)/).filter((part) => part.startsWith("<node"))),
    });
    fixture.setInputHook(
      tapAtButton(500, 450, () => {
        fixture.reader.xml = screen(
          textNode("Saved", "saved", 300),
          ...switchRow(true).split(/(?=<node)/).filter((part) => part.startsWith("<node")),
        );
      }),
    );
    const goal = { goal: "turn on dark theme", doneWhen: { text: "Saved" } };
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({ state: "do_it" });
    await fixture.hub.tap(fixture.agent, "SERIAL1", { x: 500, y: 450 });
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({
      state: "done",
      learned: true,
      steps: 1,
    });
    fixture.reader.xml = screen(
      textNode("Settings", "title", 300),
      ...switchRow(true).split(/(?=<node)/).filter((part) => part.startsWith("<node")),
    );
    fixture.inputs.length = 0;
    const replayed = await fixture.hub.achieve(fixture.agent, "SERIAL1", goal);
    expect(replayed).toMatchObject({ state: "stuck", steps: 0, learned: false });
    expect(replayed.reason).toMatch(/different state/);
    expect(fixture.touchDowns()).toEqual([]);
  });

  it("doesn't take the moment between two pages for another app", async () => {
    const fixture = setup();
    await learnOpenDisplay(fixture);
    fixture.reader.xml = HOME;
    let reads = 0;
    fixture.setInputHook(
      tapAtButton(500, 550, () => {
        fixture.reader.xml = screen(textNode("11:22", "clock", 10, "com.android.systemui"));
        fixture.setReadHook(() => {
          if (++reads === 3) fixture.reader.xml = DISPLAY;
        });
      }),
    );
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", OPEN_GOAL)).toMatchObject({ state: "done", steps: 1 });
  });

  it("goes back to the way's first page when the app opens on another, but not past a draft", async () => {
    const fixture = setup();
    await learnOpenDisplay(fixture);
    const back = (input: ScreenInput): boolean => input.kind === "key" && input.keycode === 4;
    const open = tapAtButton(500, 550, () => {
      fixture.reader.xml = DISPLAY;
    });
    fixture.setInputHook((input) => {
      if (back(input)) fixture.reader.xml = HOME;
      else open(input);
    });
    fixture.inputs.length = 0;
    fixture.reader.xml = screen(textNode("Sound", "title", 300), button("Volume", "volume"));
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", OPEN_GOAL)).toMatchObject({ state: "done", steps: 1 });
    expect(fixture.inputs.some(back)).toBe(true);

    fixture.inputs.length = 0;
    fixture.reader.xml = screen(
      textNode("Note", "title", 300),
      el({ id: "note", cls: "EditText", text: "Dear Ada", bounds: [100, 500, 900, 600] }),
    );
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", OPEN_GOAL)).toMatchObject({ state: "stuck", steps: 0 });
    expect(fixture.inputs.some(back)).toBe(false);
  });

  it("opens a page through a row with a switch, whatever the switch says", async () => {
    const rows = (checked: boolean): string => screen(textNode("Settings", "title", 300), switchRow(checked));
    const fixture = setup({ xml: rows(false) });
    fixture.setInputHook(
      tapAtButton(500, 450, () => {
        fixture.reader.xml = screen(textNode("Schedule", "title", 300), button("More", "more"));
      }),
    );
    const goal = { goal: "open the schedule", doneWhen: { text: "Schedule" } };
    await fixture.hub.achieve(fixture.agent, "SERIAL1", goal);
    await fixture.hub.tap(fixture.agent, "SERIAL1", { x: 500, y: 450 });
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({ state: "done", learned: true });
    fixture.reader.xml = rows(true);
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({ state: "done", steps: 1 });
  });

  it("hands back when the target is missing", async () => {
    const fixture = setup();
    await learnOpenDisplay(fixture);
    fixture.reader.xml = screen(textNode("Another page", "title", 300), button("Other", "other"));
    fixture.inputs.length = 0;
    const result = await fixture.hub.achieve(fixture.agent, "SERIAL1", OPEN_GOAL);
    expect(result).toMatchObject({ state: "stuck", steps: 0, learned: false });
    expect(result.reason).toMatch(/isn't on this screen/);
    expect(fixture.touchDowns().filter((input) => input.kind === "touch" && input.y < 1000)).toEqual([]);
  });

  it("types by value key and never stores typed text in clear", async () => {
    const fixture = setup({ xml: fieldScreen() });
    fixture.setInputHook((input) => {
      if (input.kind === "text") fixture.reader.xml = NOTE_READY;
    });
    const goal = { goal: "write a note", doneWhen: { text: "Note ready" }, values: { note: "old secret" } };
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({ state: "do_it" });
    await fixture.hub.typeText(fixture.agent, "SERIAL1", "old secret");
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({
      state: "done",
      learned: true,
      steps: 1,
    });
    const saved = fixture.files.get("ways.json") ?? "";
    expect(saved).toContain('"value":"note"');
    expect(saved).not.toContain("old secret");
    expect(saved).not.toContain("Write note");

    fixture.reader.xml = fieldScreen();
    fixture.inputs.length = 0;
    const replayed = await fixture.hub.achieve(fixture.agent, "SERIAL1", {
      goal: "write a note",
      doneWhen: { text: "Note ready" },
      values: { note: "new secret" },
    });
    expect(replayed).toMatchObject({ state: "done", steps: 1, learned: false });
    expect(
      fixture.inputs.some((input) => input.kind === "text" && input.text === "new secret"),
    ).toBe(true);
    const after = fixture.files.get("ways.json") ?? "";
    expect(after).not.toContain("new secret");
    expect(after).not.toContain("old secret");
    expect(after).toContain('"value":"note"');
    expect(after).toContain('"field":{"id":"com.example.settings:id/note_field","kind":"android.widget.EditText"}');

    fixture.reader.xml = fieldScreen();
    fixture.inputs.length = 0;
    const multiline = await fixture.hub.achieve(fixture.agent, "SERIAL1", {
      goal: "write a note",
      doneWhen: { text: "Note ready" },
      values: { note: "new\nsecret" },
    });
    expect(multiline).toMatchObject({ state: "stuck", steps: 0, learned: false });
    expect(multiline.reason).toBe("The next step sends or changes something. Do it yourself.");
    expect(fixture.inputs.some((input) => input.kind === "text")).toBe(false);
  });

  it("says why when the typed text isn't one of the values", async () => {
    const fixture = setup({ xml: fieldScreen() });
    fixture.setInputHook((input) => {
      if (input.kind === "text") fixture.reader.xml = NOTE_READY;
    });
    const goal = { goal: "write a note", doneWhen: { text: "Note ready" }, values: { note: "allowed" } };
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({ state: "do_it" });
    await fixture.hub.typeText(fixture.agent, "SERIAL1", "something else");
    const result = await fixture.hub.achieve(fixture.agent, "SERIAL1", goal);
    expect(result).toMatchObject({ state: "done", learned: false });
    expect(result.reason).toMatch(/isn't one of the values/);
    expect(fixture.ways.list()).toEqual([]);
  });

  it("ends the way before a Send button and hands back there on replay", async () => {
    const fixture = setup({ xml: HOME });
    const chat = screen(textNode("Message", "body", 300), button("Send", "send_btn"));
    fixture.setInputHook((input) => {
      if (input.kind !== "touch" || input.action !== "down") return;
      if (input.x >= 100 && input.x <= 900 && input.y >= 500 && input.y <= 600) {
        fixture.reader.xml = fixture.reader.xml === HOME ? chat : SENT;
      }
    });
    const goal = { goal: "send a message", doneWhen: { text: "Message sent" } };
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({ state: "do_it" });
    await fixture.hub.tap(fixture.agent, "SERIAL1", { x: 500, y: 550 });
    await fixture.hub.tap(fixture.agent, "SERIAL1", { x: 500, y: 550 });
    expect(fixture.reader.xml).toBe(SENT);
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({
      state: "done",
      learned: true,
      steps: 1,
    });
    const way = fixture.ways.list()[0];
    expect(way?.handsBack).toBe(true);
    expect(way?.steps).toHaveLength(1);

    fixture.reader.xml = HOME;
    fixture.inputs.length = 0;
    const replayed = await fixture.hub.achieve(fixture.agent, "SERIAL1", goal);
    expect(replayed).toMatchObject({ state: "stuck", steps: 1, learned: false });
    expect(replayed.reason).toBe("The next step sends or changes something. Do it yourself.");
    expect(fixture.touchDowns()).toHaveLength(1);
  });

  it("ends the way before Enter in a chat or form field", async () => {
    const fixture = setup({ xml: fieldScreen() });
    fixture.setInputHook((input) => {
      if (input.kind === "key" && input.keycode === 66) fixture.reader.xml = SENT;
    });
    const goal = { goal: "send a note", doneWhen: { text: "Message sent" } };
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({ state: "do_it" });
    await fixture.hub.key(fixture.agent, "SERIAL1", "enter");
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({
      state: "done",
      learned: true,
      steps: 0,
    });
    expect(fixture.ways.list()[0]?.handsBack).toBe(true);
    fixture.reader.xml = fieldScreen();
    fixture.inputs.length = 0;
    const replayed = await fixture.hub.achieve(fixture.agent, "SERIAL1", goal);
    expect(replayed).toMatchObject({ state: "stuck", steps: 0, learned: false });
    expect(replayed.reason).toBe("The next step sends or changes something. Do it yourself.");
    expect(fixture.inputs.some((input) => input.kind === "key")).toBe(false);
  });

  it("stops a replay when the agents are paused", async () => {
    const fixture = setup();
    await learnOpenDisplay(fixture);
    fixture.reader.xml = HOME;
    fixture.inputs.length = 0;
    let paused = false;
    fixture.setInputHook((input) => {
      if (paused || input.kind !== "touch" || input.action !== "down") return;
      paused = true;
      fixture.hub.setPaused(true);
    });
    await expect(fixture.hub.achieve(fixture.agent, "SERIAL1", OPEN_GOAL)).rejects.toThrow(/paused/);
    expect(fixture.inputs.at(-1)).toMatchObject({ kind: "touch", action: "up" });
    expect(fixture.touchDowns()).toHaveLength(1);
  });

  it("marks a recording unlearnable when the user acts on the device", async () => {
    const fixture = setup({ xml: HOME });
    fixture.setInputHook(
      tapAtButton(500, 550, () => {
        fixture.reader.xml = DISPLAY;
      }),
    );
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", OPEN_GOAL)).toMatchObject({ state: "do_it" });
    fixture.hub.noteUserInput("SERIAL1");
    fixture.advanceTime(3000);
    await fixture.hub.tap(fixture.agent, "SERIAL1", { x: 500, y: 550 });
    const result = await fixture.hub.achieve(fixture.agent, "SERIAL1", OPEN_GOAL);
    expect(result).toMatchObject({ state: "done", learned: false });
    expect(result.reason).toMatch(/user used the device/);
    expect(fixture.ways.list()).toEqual([]);
  });

  it("does not save a way longer than 12 steps", async () => {
    const fixture = setup();
    let position = 0;
    fixture.reader.xml = chainScreen(0);
    fixture.setInputHook((input) => {
      if (input.kind !== "touch" || input.action !== "down") return;
      if (input.x < 100 || input.x > 900 || input.y < 500 || input.y > 600) return;
      position += 1;
      fixture.reader.xml = chainScreen(position, position >= 13);
    });
    const goal = { goal: "go forward", doneWhen: { text: "Goal done" } };
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({ state: "do_it" });
    for (let index = 0; index < 13; index++) {
      await fixture.hub.tap(fixture.agent, "SERIAL1", { x: 500, y: 550 });
    }
    const result = await fixture.hub.achieve(fixture.agent, "SERIAL1", goal);
    expect(result).toMatchObject({ state: "done", learned: false });
    expect(result.reason).toMatch(/more than 12 steps/);
    expect(fixture.ways.list()).toEqual([]);
  });

  it("stores no clear goal, screen or typed text", async () => {
    const fixture = setup({
      xml: screen(textNode("Settings", "title", 300), ...switchRow(false).split(/(?=<node)/).filter((part) => part.startsWith("<node"))),
    });
    fixture.setInputHook(
      tapAtButton(500, 450, () => {
        fixture.reader.xml = screen(
          textNode("Settings", "title", 300),
          ...switchRow(true).split(/(?=<node)/).filter((part) => part.startsWith("<node")),
        );
      }),
    );
    const goal = {
      goal: "turn on dark mode",
      doneWhen: { text: "Dark theme", checked: true },
      values: { message: "private words" },
    };
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({ state: "do_it" });
    await fixture.hub.tap(fixture.agent, "SERIAL1", { x: 500, y: 450 });
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({
      state: "done",
      learned: true,
    });
    const saved = fixture.files.get("ways.json") ?? "";
    expect(saved).toMatch(/[0-9a-f]{12}/);
    for (const clear of ["turn on dark mode", "Dark theme", "Settings", "private words"]) {
      expect(saved).not.toContain(clear);
    }
  });

  it("starts a new recording when a way gets stuck and replaces it when the agent finishes", async () => {
    const HOME_START = screen(textNode("Start", "title", 300), button("Start", "start", 500));
    const PAGE_OLD = screen(textNode("Page", "page", 300), button("Old finish", "old_finish", 500));
    const PAGE_NEW = screen(textNode("Page", "page", 300), button("New finish", "new_finish", 500));
    const ALL_DONE = screen(textNode("All done", "done", 300));
    const fixture = setup({ xml: HOME_START });
    fixture.setInputHook((input) => {
      if (input.kind !== "touch" || input.action !== "down") return;
      if (input.x < 100 || input.x > 900 || input.y < 500 || input.y > 600) return;
      if (fixture.reader.xml === HOME_START) fixture.reader.xml = PAGE_OLD;
      else if (fixture.reader.xml === PAGE_OLD) fixture.reader.xml = ALL_DONE;
    });
    const goal = { goal: "finish the thing", doneWhen: { text: "All done" } };
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({ state: "do_it" });
    await fixture.hub.tap(fixture.agent, "SERIAL1", { x: 500, y: 550 });
    await fixture.hub.tap(fixture.agent, "SERIAL1", { x: 500, y: 550 });
    expect(fixture.reader.xml).toBe(ALL_DONE);
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({
      state: "done",
      learned: true,
      steps: 2,
    });

    fixture.reader.xml = HOME_START;
    fixture.setInputHook((input) => {
      if (input.kind !== "touch" || input.action !== "down") return;
      if (input.x < 100 || input.x > 900 || input.y < 500 || input.y > 600) return;
      if (fixture.reader.xml === HOME_START) fixture.reader.xml = PAGE_NEW;
      else if (fixture.reader.xml === PAGE_NEW) fixture.reader.xml = ALL_DONE;
    });
    const stuck = await fixture.hub.achieve(fixture.agent, "SERIAL1", goal);
    expect(stuck).toMatchObject({ state: "stuck", steps: 1, learned: false });
    expect(stuck.reason).toMatch(/isn't on this screen/);
    expect(stuck.reason).toMatch(/new recording started/);
    expect(fixture.ways.list()).toHaveLength(1);

    fixture.reader.xml = HOME_START;
    fixture.inputs.length = 0;
    const again = await fixture.hub.achieve(fixture.agent, "SERIAL1", goal);
    expect(again).toMatchObject({ state: "stuck", steps: 1, learned: false });
    expect(again.reason).toMatch(/new recording started/);

    expect(fixture.reader.xml).toBe(PAGE_NEW);
    await fixture.hub.tap(fixture.agent, "SERIAL1", { x: 500, y: 550 });
    expect(fixture.reader.xml).toBe(ALL_DONE);
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({
      state: "done",
      learned: true,
      steps: 2,
    });
    const replaced = fixture.ways.list();
    expect(replaced).toHaveLength(1);
    expect(replaced[0]?.steps[1]).toMatchObject({
      kind: "tap",
      target: { id: `${APP}:id/new_finish` },
    });

    fixture.reader.xml = HOME_START;
    fixture.inputs.length = 0;
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({
      state: "done",
      steps: 2,
      learned: false,
    });
    expect(fixture.touchDowns()).toHaveLength(2);
  });

  it("does not learn typing without a focused text field, and looks again for focus on replay", async () => {
    const unfocused = fieldScreen(false, false);
    const fixture = setup({ xml: unfocused });
    fixture.setInputHook((input) => {
      if (input.kind === "text") fixture.reader.xml = NOTE_READY;
    });
    const goal = { goal: "write a note", doneWhen: { text: "Note ready" }, values: { note: "hello" } };
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({ state: "do_it" });
    await fixture.hub.typeText(fixture.agent, "SERIAL1", "hello");
    const notLearned = await fixture.hub.achieve(fixture.agent, "SERIAL1", goal);
    expect(notLearned).toMatchObject({ state: "done", learned: false });
    expect(notLearned.reason).toMatch(/No focused text field/);
    expect(fixture.ways.list()).toEqual([]);

    const late = setup({ xml: fieldScreen() });
    late.setInputHook((input) => {
      if (input.kind === "text") late.reader.xml = NOTE_READY;
    });
    expect(await late.hub.achieve(late.agent, "SERIAL1", goal)).toMatchObject({ state: "do_it" });
    await late.hub.typeText(late.agent, "SERIAL1", "hello");
    expect(await late.hub.achieve(late.agent, "SERIAL1", goal)).toMatchObject({
      state: "done",
      learned: true,
      steps: 1,
    });
    late.reader.xml = unfocused;
    late.inputs.length = 0;
    let reads = 0;
    let focused = false;
    late.setReadHook(() => {
      reads += 1;
      if (!focused && reads >= 2) {
        focused = true;
        late.reader.xml = fieldScreen();
      }
    });
    const replayed = await late.hub.achieve(late.agent, "SERIAL1", {
      goal: "write a note",
      doneWhen: { text: "Note ready" },
      values: { note: "again" },
    });
    expect(replayed).toMatchObject({ state: "done", steps: 1, learned: false });
    expect(late.inputs.some((input) => input.kind === "text" && input.text === "again")).toBe(true);

    late.setReadHook(undefined);
    late.reader.xml = fieldScreen(false, true, "other_field");
    late.inputs.length = 0;
    const wrongField = await late.hub.achieve(late.agent, "SERIAL1", {
      goal: "write a note",
      doneWhen: { text: "Note ready" },
      values: { note: "again" },
    });
    expect(wrongField).toMatchObject({ state: "stuck", steps: 0, learned: false });
    expect(wrongField.reason).toMatch(/text field for step 1 isn't focused/);
    expect(late.inputs.some((input) => input.kind === "text")).toBe(false);
  });

  it("ends with handsBack when recording or replaying a value with a line break", async () => {
    const fixture = setup({ xml: fieldScreen() });
    fixture.setInputHook((input) => {
      if (input.kind === "text") fixture.reader.xml = NOTE_READY;
    });
    const goal = { goal: "write a note", doneWhen: { text: "Note ready" }, values: { note: "hello\nbye" } };
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({ state: "do_it" });
    await fixture.hub.typeText(fixture.agent, "SERIAL1", "hello\nbye");
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({
      state: "done",
      learned: true,
      steps: 0,
    });
    const way = fixture.ways.list()[0];
    expect(way?.handsBack).toBe(true);
    expect(way?.steps).toEqual([]);
    expect(fixture.files.get("ways.json") ?? "").not.toContain("hello");
    fixture.reader.xml = fieldScreen();
    fixture.inputs.length = 0;
    const replayed = await fixture.hub.achieve(fixture.agent, "SERIAL1", goal);
    expect(replayed).toMatchObject({ state: "stuck", steps: 0, learned: false });
    expect(replayed.reason).toBe("The next step sends or changes something. Do it yourself.");
    expect(fixture.inputs.some((input) => input.kind === "text")).toBe(false);
  });

  it("belongs to the app launched while recording and drops steps before it", async () => {
    const LAUNCHER = "com.android.launcher3";
    const launcher = screen(textNode("Home", "home", 300, LAUNCHER), button("Open app", "icon", 500, LAUNCHER));
    const fixture = setup({ xml: launcher, open: LAUNCHER });
    fixture.setStartAppHook((name) => {
      if (name === APP) fixture.reader.xml = HOME;
    });
    fixture.setInputHook((input) => {
      if (input.kind !== "touch" || input.action !== "down") return;
      if (input.x < 100 || input.x > 900 || input.y < 500 || input.y > 600) return;
      if (fixture.reader.xml === HOME) fixture.reader.xml = DISPLAY;
    });
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", OPEN_GOAL)).toMatchObject({ state: "do_it" });
    await fixture.hub.tap(fixture.agent, "SERIAL1", { x: 500, y: 550 });
    await fixture.hub.launchApp(fixture.agent, "SERIAL1", APP);
    expect(fixture.reader.xml).toBe(HOME);
    await fixture.hub.tap(fixture.agent, "SERIAL1", { x: 500, y: 550 });
    expect(fixture.reader.xml).toBe(DISPLAY);
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", OPEN_GOAL)).toMatchObject({
      state: "done",
      learned: true,
      steps: 1,
    });
    const way = fixture.ways.list()[0];
    expect(way?.package).toBe(APP);
    expect(way?.steps).toHaveLength(1);
    expect(way?.steps[0]).toMatchObject({ kind: "tap", target: { id: `${APP}:id/open_display` } });

    fixture.reader.xml = launcher;
    fixture.inputs.length = 0;
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", OPEN_GOAL)).toMatchObject({
      state: "done",
      steps: 1,
      learned: false,
    });
    expect(fixture.startedApps.map((started) => started.name)).toContain(APP);
    expect(fixture.touchDowns()).toHaveLength(1);
  });

  it("stops when another app comes to the front during replay, before the next step", async () => {
    const LAUNCHER = "com.android.launcher3";
    const launcher = screen(textNode("Home", "home", 300, LAUNCHER), button("Open app", "icon", 500, LAUNCHER));
    const START_FIELD = screen(textNode("Start", "title", 300), button("Start", "start_field", 500));
    const ALL_DONE = screen(textNode("All done", "done", 300));
    const fixture = setup({ xml: START_FIELD });
    fixture.setInputHook((input) => {
      if (input.kind === "text") {
        fixture.reader.xml = ALL_DONE;
        return;
      }
      if (input.kind !== "touch" || input.action !== "down") return;
      if (input.x < 100 || input.x > 900 || input.y < 500 || input.y > 600) return;
      if (fixture.reader.xml === START_FIELD) fixture.reader.xml = fieldScreen();
    });
    const goal = { goal: "write a note", doneWhen: { text: "All done" }, values: { note: "hello" } };
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({ state: "do_it" });
    await fixture.hub.tap(fixture.agent, "SERIAL1", { x: 500, y: 550 });
    expect(fixture.reader.xml).toBe(fieldScreen());
    await fixture.hub.typeText(fixture.agent, "SERIAL1", "hello");
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({
      state: "done",
      learned: true,
      steps: 2,
    });

    fixture.reader.xml = START_FIELD;
    fixture.inputs.length = 0;
    fixture.setInputHook((input) => {
      if (input.kind !== "touch" || input.action !== "down") return;
      if (input.x < 100 || input.x > 900 || input.y < 500 || input.y > 600) return;
      if (fixture.reader.xml === START_FIELD) fixture.reader.xml = launcher;
    });
    const result = await fixture.hub.achieve(fixture.agent, "SERIAL1", goal);
    expect(result).toMatchObject({ state: "stuck", steps: 1, learned: false });
    expect(result.reason).toMatch(/Another app came to the front/);
    expect(result.reason).toMatch(/new recording started/);
    expect(fixture.touchDowns()).toHaveLength(1);
    expect(fixture.inputs.some((input) => input.kind === "text")).toBe(false);
  });

  it("deleting an app's map also deletes its remembered ways", async () => {
    const fixture = setup();
    await learnOpenDisplay(fixture);
    expect(fixture.ways.list()).toHaveLength(1);
    expect(fixture.hub.forgetMap(APP)).toBe(true);
    expect(fixture.ways.list()).toEqual([]);
  });
});

describe("recording a repeated way", () => {
  function recorded(xml?: string) {
    const runs: Recording[] = [];
    const fixture = setup({ ...(xml === undefined ? {} : { xml }), recordRuns: () => (run) => void runs.push(run) });
    return { runs, fixture };
  }

  it("records what was read and done, and only for a way that is repeated", async () => {
    const { runs, fixture } = recorded();
    await learnOpenDisplay(fixture);
    expect(runs).toEqual([]);
    fixture.reader.xml = HOME;
    await fixture.hub.achieve(fixture.agent, "SERIAL1", OPEN_GOAL);
    expect(runs).toHaveLength(1);
    const run = runs[0];
    expect(checkRecording(run)).toMatchObject({ ok: true });
    expect(run?.result).toMatchObject({ state: "done", steps: 1 });
    expect(run?.device).toEqual({ name: "Pixel_8", ...SIZE });
    expect(run?.events.map((event) => [event.round, event.piece, event.status])).toEqual([
      [1, "read_screen", "ok"],
      [1, "check_done", "no"],
      [1, "act", "ok"],
      [2, "read_screen", "ok"],
      [2, "check_done", "yes"],
    ]);
    expect(run?.events[2]?.data).toEqual({ kind: "tap", text: "Tap Open display", x: 500, y: 550 });
  });

  it("does the same with recording off, and when saving fails", async () => {
    for (const recordRuns of [() => undefined, () => () => { throw new Error("disk full"); }]) {
      const fixture = setup({ recordRuns });
      await learnOpenDisplay(fixture);
      fixture.reader.xml = HOME;
      expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", OPEN_GOAL)).toMatchObject({ state: "done", steps: 1 });
    }
  });

  it("never holds typed values, drafts or passwords", async () => {
    const { runs, fixture } = recorded(fieldScreen());
    fixture.setInputHook((input) => {
      if (input.kind === "text") fixture.reader.xml = NOTE_READY;
    });
    const goal = { goal: "write hunter22 as a note", doneWhen: { text: "Note ready" }, values: { note: "hunter22" } };
    await fixture.hub.achieve(fixture.agent, "SERIAL1", goal);
    await fixture.hub.typeText(fixture.agent, "SERIAL1", "hunter22");
    await fixture.hub.achieve(fixture.agent, "SERIAL1", goal);
    fixture.setInputHook((input) => {
      if (input.kind === "text") fixture.reader.xml = screen(textNode("Note ready", "ready", 300), textNode("Saved: HUNTER22", "saved", 700));
    });
    fixture.reader.xml = screen(
      textNode("Write note", "title", 300),
      el({ id: "note_field", cls: "EditText", focused: true, text: "Dear Ada", bounds: [100, 500, 900, 600] }),
      textNode(`Preview: ${"long ".repeat(60)}Dear   Ada`, "preview", 700),
      el({ id: "password_field", cls: "EditText", password: true, text: "s3cret", bounds: [100, 800, 900, 900] }),
    );
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", goal)).toMatchObject({ state: "done" });
    const text = JSON.stringify(runs);
    expect(runs).toHaveLength(1);
    expect(text).toContain("Write note");
    expect(text).toContain('Type the value \\"note\\"');
    for (const secret of [/hunter22/i, /Dear/, /s3cret/]) expect(text).not.toMatch(secret);
  });

  it("records why a way got stuck, was handed back or was paused", async () => {
    const { runs, fixture } = recorded();
    await learnOpenDisplay(fixture);
    fixture.reader.xml = HOME;
    let paused = false;
    fixture.setInputHook((input) => {
      if (paused || input.kind !== "touch" || input.action !== "down") return;
      paused = true;
      fixture.hub.setPaused(true);
    });
    await expect(fixture.hub.achieve(fixture.agent, "SERIAL1", OPEN_GOAL)).rejects.toThrow(/paused/);
    expect(runs[0]?.result.state).toBe("cancelled");
    fixture.hub.setPaused(false);
    fixture.reader.xml = screen(textNode("Another page", "title", 300), button("Other", "other"));
    expect(await fixture.hub.achieve(fixture.agent, "SERIAL1", OPEN_GOAL)).toMatchObject({ state: "stuck" });
    expect(runs[1]?.result.state).toBe("stuck");
    expect(runs[1]?.events.at(-1)).toMatchObject({ piece: "hand_back", status: "stuck" });
    for (const run of runs) expect(checkRecording(run)).toMatchObject({ ok: true });
  });
});
