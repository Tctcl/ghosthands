import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { CameraFacing, CameraModeState, CameraSettings } from "../../shared/camera.js";
import { gameProfileSchema } from "../../shared/games.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { MacroStore } from "../macros/store.js";
import { soundBytes } from "../media/sound.js";
import { AgentHub, type CameraControl, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";

const GAME = gameProfileSchema.parse({
  package: "com.example.game",
  name: "Example",
  controls: [
    { id: "jump", label: "Jump", kind: "tap", position: { x: 0.9, y: 0.5 }, bindings: [{ type: "key", code: "Space" }] },
    { id: "stick", label: "Stick", kind: "joystick", position: { x: 0.2, y: 0.5 }, bindings: [{ type: "key", code: "KeyW", direction: "up" }] },
  ],
});

function setup(options: { allow?: boolean; open?: string; camera?: CameraControl; onSleep?: (hub: AgentHub) => void } = {}) {
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  const files = new Map<string, string>();
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => ({ width: 1000, height: 2000 }),
    waitRunning: async () => undefined,
    input: (_serial, input) => inputs.push(input),
    startApp: () => undefined,
    wake: () => undefined,
    pasteText: () => undefined,
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from("List of devices attached\nSERIAL1  device model:Pixel_8\n");
    if (args.includes("power")) return Buffer.from("  mWakefulness=Awake\n");
    if (args.includes("window")) {
      return Buffer.from(`  mCurrentFocus=Window{1 u0 ${options.open ?? "com.example.game"}/.Main}\n`);
    }
    return Buffer.from("");
  });
  const hub: AgentHub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    tokenStored: () => "plain",
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, options.allow ?? true);
      if (event.kind === "capture") hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8]) });
    },
    appendLog: () => undefined,
    screenshotMaxSide: 4000,
    sleep: async () => options.onSleep?.(hub),
    now: () => new Date("2026-01-01T00:00:00Z"),
    macros: new MacroStore({
      list: () => [...files.keys()],
      read: (name) => files.get(name),
      write: (name, content) => void files.set(name, content),
      remove: (name) => void files.delete(name),
    }),
    games: { list: () => [GAME], get: (name) => (name === GAME.package ? GAME : undefined) },
    camera: options.camera,
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  const touches = () => inputs.filter((input) => input.kind === "touch");
  const actions = () => events.filter((event) => event.kind === "action").map((event) => event.action);
  return { hub, agent, events, touches, actions };
}

describe("game controls for agents", () => {
  it("lists controls without their positions", () => {
    expect(setup().hub.listGameProfiles()).toEqual([
      {
        name: "Example",
        package: "com.example.game",
        controls: [
          { id: "jump", label: "Jump", kind: "tap" },
          { id: "stick", label: "Stick", kind: "joystick" },
        ],
      },
    ]);
  });

  it("holds the stick while jumping and draws both fingers", async () => {
    const { hub, agent, touches, actions } = setup();
    const played = await hub.playGame(agent, undefined, [
      { control: "Stick", direction: "up", holdMs: 600 },
      { control: "Jump", startMs: 200 },
    ]);
    expect(played).toMatchObject({ package: "com.example.game", durationMs: 600 });
    const all = touches();
    expect(new Set(all.map((touch) => touch.pointerId)).size).toBe(2);
    expect(all.filter((touch) => touch.action === "down")).toHaveLength(2);
    expect(all.filter((touch) => touch.action === "up")).toHaveLength(2);
    expect(all.at(-1)).toMatchObject({ action: "up", x: 200 });
    expect(actions().map((action) => [action.agentName, action.label])).toEqual([
      ["claude-code", "Stick"],
      ["claude-code", "Jump"],
    ]);
  });

  it("lifts every finger when the user pauses", async () => {
    let naps = 0;
    const { hub, agent, touches } = setup({
      onSleep: (current) => {
        naps += 1;
        if (naps === 8) current.setPaused(true);
      },
    });
    await expect(hub.playGame(agent, undefined, [{ control: "Stick", direction: "left", holdMs: 5000 }])).rejects.toThrow(
      /paused/,
    );
    expect(touches().at(-1)).toMatchObject({ action: "up" });
  });

  it("touches nothing when another app is in front or permission is denied", async () => {
    const other = setup({ open: "com.example.bank" });
    await expect(other.hub.playGame(other.agent, undefined, [{ control: "Jump" }], GAME.package)).rejects.toThrow(
      /com\.example\.bank is/,
    );
    expect(other.touches()).toEqual([]);
    const denied = setup({ allow: false });
    await expect(denied.hub.playGame(denied.agent, undefined, [{ control: "Jump" }])).rejects.toThrow(/did not allow/);
    expect(denied.touches()).toEqual([]);
  });

  it("runs game steps in a macro", async () => {
    const { hub, agent, touches, actions } = setup();
    hub.saveMacro("claude-code", "Combo", [
      { kind: "game", package: GAME.package, moves: [{ control: "Jump" }] },
      { kind: "wait", ms: 100 },
      { kind: "game", package: GAME.package, moves: [{ control: "Stick", direction: "right" }] },
    ]);
    const result = await hub.runMacro(agent, undefined, "Combo", {});
    expect(result).toMatchObject({ completed: true, stepsRun: 3 });
    expect(touches().filter((touch) => touch.action === "up")).toHaveLength(2);
    expect(actions().map((action) => action.label)).toEqual(["Combo: Jump", "Combo: Stick"]);
  });
});

function fakeCamera(initial: Partial<CameraModeState> = {}, live: readonly CameraFacing[] = []) {
  let state: CameraModeState = { running: false, mic: false, phoneSpeaker: false, ...initial };
  const listeners = new Set<(serial: string, pcm: Uint8Array) => void>();
  const started: CameraSettings[] = [];
  const camera: CameraControl = {
    state: () => state,
    isLive: (_serial, facing) => live.includes(facing),
    picture: async () => ({ jpeg: new Uint8Array([0xff, 0xd8]), width: 640, height: 480 }),
    onSound: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    start: async (settings) => {
      started.push(settings);
      state = { running: true, serial: settings.serial, mic: settings.mic, phoneSpeaker: settings.phoneSpeaker, audioOnly: true };
    },
    stop: () => {
      state = { running: false, mic: false, phoneSpeaker: false };
    },
  };
  const sound = (serial: string, seconds: number) => {
    for (const listener of listeners) listener(serial, new Uint8Array(soundBytes(seconds)).fill(1));
  };
  return { camera, started, listeners, sound, running: () => state.running };
}

describe("camera pictures and sound for agents", () => {
  it("takes a picture of a running camera after asking for that camera", async () => {
    const { hub, agent, events } = setup({ camera: fakeCamera({ running: true, serial: "SERIAL1" }, ["front"]).camera });
    await expect(hub.cameraPicture(agent, undefined)).resolves.toMatchObject({ facing: "front", width: 640 });
    expect(events.filter((event) => event.kind === "permission").map((event) => event.prompt.capability)).toEqual(["front_camera"]);
    expect(events.some((event) => event.kind === "activity" && event.entry.tool === "camera_picture")).toBe(true);
    await expect(hub.cameraPicture(agent, undefined, "back")).rejects.toThrow(/start_camera first/);
  });

  it("starts audio-only mode to listen, and stops it afterwards", async () => {
    const fake = fakeCamera();
    const { hub, agent, actions, events } = setup({ camera: fake.camera, onSleep: () => (fake.sound("OTHER", 1), fake.sound("SERIAL1", 0.5)) });
    const clip = await hub.listen(agent, undefined, { seconds: 2 });
    expect(fake.started).toMatchObject([{ audioOnly: true, mic: true, phoneSpeaker: false }]);
    expect(clip.seconds).toBe(2);
    expect(clip.wav.length).toBe(44 + 2 * 32_000);
    expect(fake.running()).toBe(false);
    expect(fake.listeners.size).toBe(0);
    expect(actions().map((action) => action.label)).toEqual(["Listening to the microphone"]);
    const shown = events.filter((event) => event.kind === "state").map((event) => event.state.soundUses?.length);
    expect(shown).toContain(1);
    expect(shown.at(-1)).toBe(0);
  });

  it("leaves the user's own session running, also when paused", async () => {
    const fake = fakeCamera({ running: true, serial: "SERIAL1", mic: true });
    const { hub, agent } = setup({ camera: fake.camera, onSleep: (current) => current.setPaused(true) });
    await expect(hub.listen(agent, undefined)).rejects.toThrow(/paused/);
    expect(fake.started).toEqual([]);
    expect(fake.running()).toBe(true);
    expect(fake.listeners.size).toBe(0);
  });

  it("explains silence and refusals", async () => {
    const silent = fakeCamera();
    const first = setup({ camera: silent.camera });
    await expect(first.hub.listen(first.agent, undefined)).rejects.toThrow(/sent no sound/);
    expect(silent.running()).toBe(false);
    const denied = fakeCamera();
    const second = setup({ camera: denied.camera, allow: false });
    await expect(second.hub.listen(second.agent, undefined)).rejects.toThrow(/did not allow/);
    expect(denied.started).toEqual([]);
  });
});
