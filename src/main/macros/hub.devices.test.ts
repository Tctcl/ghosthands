import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { MacroStep } from "../../shared/macros.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { WaysStore } from "../adapters/ways.js";
import { AgentHub, type CameraControl, type ScreenControl } from "../agents/hub.js";
import { DEFAULT_PRO_SETTINGS, lensSchema } from "../../shared/pro-camera.js";
import type { CameraModeState, CameraSettings } from "../../shared/camera.js";
import { createSession, type AgentSession } from "../agents/identity.js";
import type { Device } from "../../shared/devices.js";
import type { MacroDevice } from "./device.js";
import { MacroStore, type MacroFiles } from "./store.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n";
const DUMP = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="Search" resource-id="com.example:id/search" class="android.widget.EditText" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,100][500,500]" />
</node></hierarchy>`;
const RISKY = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="Buy now" resource-id="com.example:id/buy" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1100][980,1300]" />
</node></hierarchy>`;

class MemoryFiles implements MacroFiles {
  readonly entries = new Map<string, string>();
  list(): readonly string[] {
    return [...this.entries.keys()];
  }
  read(name: string): string | undefined {
    return this.entries.get(name);
  }
  write(name: string, content: string): void {
    this.entries.set(name, content);
  }
  remove(name: string): void {
    this.entries.delete(name);
  }
}

function setup(options: { xml?: string; answer?: () => boolean; names?: Record<string, string>; camera?: CameraControl } = {}) {
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  const log: string[] = [];
  const startedApps: Array<{ readonly serial: string; readonly name: string }> = [];
  const spoken: string[] = [];
  const reader = { xml: options.xml ?? DUMP };
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => ({ width: 1080, height: 2400 }),
    waitRunning: async () => undefined,
    input: (_serial, input) => inputs.push(input),
    startApp: (serial, name) => startedApps.push({ serial, name }),
    wake: () => undefined,
    pasteText: () => undefined,
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(DEVICES);
    if (args.includes("power")) return Buffer.from(AWAKE);
    if (args.includes("uiautomator")) return Buffer.from(DUMP);
    return Buffer.from("");
  });
  const store = new MacroStore(new MemoryFiles());
  const wayFiles = new MemoryFiles();
  const ways = new WaysStore(wayFiles);
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    tokenStored: () => "plain",
    reader: {
      read: async () => ({ xml: reader.xml, size: { width: 1080, height: 2400 }, events: 1 }),
      stop: async () => undefined,
      running: () => true,
    },
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, options.answer?.() ?? true);
      if (event.kind === "capture") hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8]) });
    },
    appendLog: (line) => log.push(line),
    screenshotMaxSide: 1280,
    sleep: async () => undefined,
    now: () => new Date("2026-01-01T00:00:00Z"),
    macros: store,
    ways,
    ...(options.camera === undefined ? {} : { camera: options.camera }),
    appNames: {
      names: () => options.names ?? { "com.example.notes": "Notes" },
      want: async () => undefined,
    },
    speak: async (text) => {
      spoken.push(text);
    },
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return { hub, agent, events, inputs, log, startedApps, spoken, reader, store };
}

function save(hub: AgentHub, name: string, steps: MacroStep[], createdBy = "user"): void {
  hub.saveMacro(createdBy, name, steps);
}

describe("the user takes over a phone", () => {
  it("stops their own macro at the next step, and a later run works again", async () => {
    const { hub, inputs } = setup();
    save(hub, "Keys", [{ kind: "press", key: "home" }, { kind: "press", key: "back" }]);
    const push = inputs.push.bind(inputs);
    // The user touches the phone while the first key is sent.
    inputs.push = (...sent) => {
      hub.noteUserInput("SERIAL1");
      return push(...sent);
    };
    await expect(hub.runMacroAsUser(undefined, "Keys")).rejects.toThrow("You used this phone yourself");
    const taken = inputs.length;
    expect(taken).toBeGreaterThan(0);
    inputs.push = push;
    expect((await hub.runMacroAsUser(undefined, "Keys")).completed).toBe(true);
    expect(inputs).toHaveLength(taken * 3);
  });
});

describe("phone macro steps through the hub", () => {
  it("opens a package or finds an app by its visible name", async () => {
    const { hub, startedApps } = setup({ names: { "com.example.notes": "Notes", "com.other.notes": "Other" } });
    save(hub, "Open Notes", [{ kind: "open", what: "notes" }]);
    const opened = await hub.runMacroAsUser(undefined, "Open Notes");
    expect(opened.completed).toBe(true);
    expect(startedApps).toEqual([{ serial: "SERIAL1", name: "com.example.notes" }]);
    save(hub, "Open package", [{ kind: "open", what: "com.example.app" }]);
    await hub.runMacroAsUser(undefined, "Open package");
    expect(startedApps.at(-1)).toEqual({ serial: "SERIAL1", name: "com.example.app" });
  });

  it("presses names in MACRO_KEYS, scrolls and fills fields", async () => {
    const { hub, inputs } = setup();
    save(hub, "Press", [{ kind: "press", key: "search" }, { kind: "scroll", direction: "down", amount: 1 }]);
    const pressed = await hub.runMacroAsUser(undefined, "Press");
    expect(pressed.completed).toBe(true);
    expect(inputs).toContainEqual({ kind: "key", keycode: 84, ctrl: false });
    expect(inputs.some((input) => input.kind === "touch")).toBe(true);

    inputs.length = 0;
    save(hub, "Fill", [{ kind: "fill", target: { resourceId: "com.example:id/search" }, text: "Ada" }]);
    const filled = await hub.runMacroAsUser(undefined, "Fill");
    expect(filled.completed).toBe(true);
    expect(inputs).toContainEqual({ kind: "text", text: "Ada" });
    expect(inputs).toContainEqual({ kind: "key", keycode: 29, ctrl: true });
    expect(inputs).toContainEqual({ kind: "key", keycode: 67, ctrl: false });
  });

  it("reads an element's name from its description when it has no text, and maps roles for agents", async () => {
    const { hub, inputs } = setup({
      xml: `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="" resource-id="" class="android.widget.ImageButton" package="com.example" content-desc="Settings" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[960,80][1060,180]" />
</node></hierarchy>`,
    });
    save(hub, "Settings", [{ kind: "tap", target: { role: "button", name: "Settings" } }]);
    const result = await hub.runMacroAsUser(undefined, "Settings");
    expect(result.completed).toBe(true);
    expect(inputs.some((input) => input.kind === "touch")).toBe(true);
  });

  it("runs a nested macro on the same phone", async () => {
    const { hub, inputs } = setup();
    save(hub, "Inner", [{ kind: "tap", position: { x: 0.5, y: 0.5 } }]);
    save(hub, "Outer", [{ kind: "macro", macro: "Inner" }]);
    const result = await hub.runMacroAsUser(undefined, "Outer");
    expect(result.completed).toBe(true);
    expect(inputs.some((input) => input.kind === "touch")).toBe(true);
  });

  it("fails a goal that has no known way without starting a recording", async () => {
    const { hub } = setup();
    save(hub, "Goal", [{ kind: "goal", goal: "open settings", doneWhen: "Settings" }]);
    const result = await hub.runMacroAsUser(undefined, "Goal");
    expect(result.completed).toBe(false);
    expect(result.failedStep?.error).toBe("Ghosthands doesn't know a way to do this yet. Let an agent do it once.");
  });

  it("asks the user about a risky tap in a macro an agent made, but not in the user's own macro", async () => {
    const own = setup({ xml: RISKY });
    save(own.hub, "Buy", [{ kind: "tap", target: { text: "Buy now" } }], "user");
    const ownResult = await own.hub.runMacroAsUser(undefined, "Buy");
    expect(ownResult.completed).toBe(true);
    expect(own.events.some((event) => event.kind === "permission")).toBe(false);

    const other = setup({ xml: RISKY });
    save(other.hub, "Buy", [{ kind: "tap", target: { text: "Buy now" } }], "claude-code");
    const otherResult = await other.hub.runMacroAsUser(undefined, "Buy");
    expect(otherResult.completed).toBe(true);
    expect(
      other.events.some(
        (event) => event.kind === "permission" && event.prompt.capability === "control" && event.prompt.agentName === "you",
      ),
    ).toBe(true);
  });

  it("starts the camera for a photo step and stops it afterwards only when it started it", async () => {
    const lens = lensSchema.parse({
      id: "0",
      facing: "back",
      automatic: false,
      equivalentMm: 24,
      aperture: 1.8,
      zoom: [1, 1],
      nearestFocus: 0,
      focusPoint: false,
      whiteBalance: ["auto"],
      kelvin: false,
      stabilization: ["off"],
      processing: ["off"],
      torchLevels: 0,
      raw: false,
      video: [{ width: 1920, height: 1080, maxFps: 30 }],
      photo: [{ width: 1920, height: 1080 }],
    });
    let state: CameraModeState = { running: false, mic: false, phoneSpeaker: false };
    const started: CameraSettings[] = [];
    let stops = 0;
    let photos = 0;
    const camera: CameraControl = {
      state: () => state,
      start: async (settings) => {
        started.push(settings);
        state = {
          running: true,
          serial: settings.serial,
          mic: false,
          phoneSpeaker: false,
          cameraFacing: "back",
          pro: { lenses: [lens], settings: DEFAULT_PRO_SETTINGS },
        };
      },
      stop: () => {
        stops += 1;
        state = { running: false, mic: false, phoneSpeaker: false };
      },
      photo: async () => {
        photos += 1;
        return { files: ["/tmp/photo.jpg"], taken: [], settings: DEFAULT_PRO_SETTINGS };
      },
    };
    const first = setup({ camera });
    save(first.hub, "Photo", [{ kind: "photo", camera: "back" }]);
    const outcome = await first.hub.runMacroAsUser(undefined, "Photo");
    expect(outcome.completed).toBe(true);
    expect(started).toHaveLength(1);
    expect(photos).toBe(1);
    expect(stops).toBe(1);

    state = {
      running: true,
      serial: "SERIAL1",
      mic: false,
      phoneSpeaker: false,
      cameraFacing: "back",
      pro: { lenses: [lens], settings: DEFAULT_PRO_SETTINGS },
    };
    const second = setup({ camera });
    save(second.hub, "Photo", [{ kind: "photo", camera: "back" }]);
    const again = await second.hub.runMacroAsUser(undefined, "Photo");
    expect(again.completed).toBe(true);
    expect(stops).toBe(1);
  });

  it("opens a phone for an agent only with its real session, permission and phone rule", async () => {
    const { hub, agent, events } = setup();
    const choice = { slot: "phone", device: "SERIAL1" };
    const slot = { id: "phone", kind: "phone" as const };
    const actor = { kind: "agent" as const, name: "claude-code", riskAllowed: false };
    await expect(hub.openPhoneMacroDevice(choice, slot, actor)).rejects.toThrow(/session/);
    const device = await hub.openPhoneMacroDevice(choice, slot, actor, new AbortController().signal, agent);
    expect(device.kind).toBe("phone");
    expect(
      events.some(
        (event) =>
          event.kind === "permission" &&
          event.prompt.capability === "control" &&
          event.prompt.agentName === "claude-code",
      ),
    ).toBe(true);
    hub.setAgentPhones(agent.nickname, ["OTHER"]);
    await expect(
      hub.openPhoneMacroDevice(choice, slot, actor, new AbortController().signal, agent),
    ).rejects.toThrow(/limited claude-code/);
  });

  it("asks before Enter in a macro that isn't the user's own, and asks once per run before a photo", async () => {
    const entered = setup({
      xml: `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="Buy now" resource-id="com.example:id/buy" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="true" scrollable="false" bounds="[100,1100][980,1300]" />
</node></hierarchy>`,
    });
    save(entered.hub, "Enter", [{ kind: "press", key: "enter" }], "claude-code");
    const pressed = await entered.hub.runMacroAsUser(undefined, "Enter");
    expect(pressed.completed).toBe(true);
    expect(
      entered.events.some(
        (event) => event.kind === "permission" && event.prompt.capability === "control" && event.prompt.agentName === "you",
      ),
    ).toBe(true);

    const own = setup({ xml: RISKY });
    save(own.hub, "Enter own", [{ kind: "press", key: "enter" }], "user");
    const ownResult = await own.hub.runMacroAsUser(undefined, "Enter own");
    expect(ownResult.completed).toBe(true);
    expect(own.events.some((event) => event.kind === "permission")).toBe(false);

    const lens = lensSchema.parse({
      id: "0",
      facing: "back",
      automatic: false,
      equivalentMm: 24,
      aperture: 1.8,
      zoom: [1, 1],
      nearestFocus: 0,
      focusPoint: false,
      whiteBalance: ["auto"],
      kelvin: false,
      stabilization: ["off"],
      processing: ["off"],
      torchLevels: 0,
      raw: false,
      video: [{ width: 1920, height: 1080, maxFps: 30 }],
      photo: [{ width: 1920, height: 1080 }],
    });
    let state: CameraModeState = { running: false, mic: false, phoneSpeaker: false };
    let starts = 0;
    let stops = 0;
    let photos = 0;
    const camera: CameraControl = {
      state: () => state,
      start: async (settings) => {
        starts += 1;
        state = {
          running: true,
          serial: settings.serial,
          mic: false,
          phoneSpeaker: false,
          cameraFacing: "back",
          pro: { lenses: [lens], settings: DEFAULT_PRO_SETTINGS },
        };
      },
      stop: () => {
        stops += 1;
        state = { running: false, mic: false, phoneSpeaker: false };
      },
      photo: async () => {
        photos += 1;
        return { files: ["/tmp/photo.jpg"], taken: [], settings: DEFAULT_PRO_SETTINGS };
      },
    };
    const photo = setup({ camera });
    save(photo.hub, "Photos", [{ kind: "photo", camera: "back" }, { kind: "photo", camera: "back" }], "claude-code");
    const taken = await photo.hub.runMacroAsUser(undefined, "Photos");
    expect(taken.completed).toBe(true);
    expect(starts).toBe(2);
    expect(stops).toBe(2);
    expect(photos).toBe(2);
    expect(
      photo.events.filter(
        (event) => event.kind === "permission" && event.prompt.capability === "back_camera",
      ),
    ).toHaveLength(1);
  });

  it("gives each user phone device its own copy of the risk setting", async () => {
    const { hub, events } = setup({ xml: RISKY });
    const user: AgentSession = { id: "user", nickname: "you", slot: 1 };
    const internal = hub as unknown as {
      phoneDeviceFor(
        agent: AgentSession,
        device: Device,
        display: string,
        label: string,
        riskAllowed: boolean,
        perActionLock: boolean,
      ): MacroDevice;
    };
    const device: Device = { serial: "SERIAL1", state: "device", model: "Pixel_8" };
    const risky = internal.phoneDeviceFor(user, device, "main", "macro", false, false);
    internal.phoneDeviceFor(user, device, "main", "macro", true, false);
    const look = await risky.look(new AbortController().signal);
    const element = look.elements.find((item) => item.name === "Buy now");
    if (element === undefined) throw new Error("Buy now is missing.");
    await risky.click(look, element, undefined, new AbortController().signal);
    expect(
      events.some(
        (event) => event.kind === "permission" && event.prompt.capability === "control" && event.prompt.agentName === "you",
      ),
    ).toBe(true);
  });

  it("refuses a macro that puts two phone slots on the same phone and points to devices", async () => {
    const { hub } = setup();
    hub.saveMacro("user", "Two phones", [{ kind: "wait", ms: 1 }], {
      devices: [{ id: "one", kind: "phone" }, { id: "two", kind: "phone" }],
    });
    await expect(hub.runMacroAsUser(undefined, "Two phones")).rejects.toThrow(/more than one phone.*devices/);
  });

  it("records who changed steps, without repeats, and keeps the creator", () => {
    const { hub } = setup();
    const saved = hub.saveMacro("user", "Notes", [{ kind: "wait", ms: 10 }], {
      about: "Does a thing",
      devices: [{ id: "phone", kind: "phone" }],
    });
    expect(saved.about).toBe("Does a thing");
    const once = hub.updateMacro(saved.id, { steps: [{ kind: "wait", ms: 20 }] }, "claude-code");
    expect(once.changedBy).toEqual(["claude-code"]);
    const twice = hub.updateMacro(saved.id, { steps: [{ kind: "wait", ms: 30 }] }, "claude-code");
    expect(twice.changedBy).toEqual(["claude-code"]);
    const user = hub.updateMacro(saved.id, { steps: [{ kind: "wait", ms: 40 }] }, "user");
    expect(user.changedBy).toEqual(["claude-code", "user"]);
  });
});
