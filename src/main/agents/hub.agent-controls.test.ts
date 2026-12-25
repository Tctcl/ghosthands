import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent, PermissionAnswer } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import { SIGNATURE_LENGTH } from "../../shared/screen-signature.js";
import type { AdbRunner } from "../adb.js";
import { AgentControlStore, type AgentControlFile } from "./agent-controls.js";
import { AgentHub, type ScreenControl } from "./hub.js";
import { GivenPhones } from "./given-phones.js";
import { createSession } from "./identity.js";
import { ReadOnlyPhones } from "./read-only.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\nSERIAL2  device model:Pixel_6\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n";

function memoryFile(initial?: string): AgentControlFile & { text: string | undefined } {
  const file = {
    text: initial,
    read: () => file.text,
    write: (text: string) => {
      file.text = text;
    },
  };
  return file;
}

function setup(
  options: {
    answer?: (id: string) => PermissionAnswer | undefined;
    controls?: AgentControlStore;
    readOnly?: ReadOnlyPhones;
    given?: GivenPhones;
    names?: readonly string[];
    pins?: ReadonlyMap<string, string>;
    respondSignature?: boolean;
  } = {},
) {
  const events: AgentsEvent[] = [];
  const log: string[] = [];
  const inputs: ScreenInput[] = [];
  const ended: string[] = [];
  let answer = options.answer ?? (() => "allow" as const);
  let respondSignature = options.respondSignature ?? true;
  let running = true;
  let sleepHook: (() => void) | undefined;
  const signatureBase = new Uint8Array(SIGNATURE_LENGTH).fill(100);
  const screens: ScreenControl = {
    isRunning: () => running,
    size: () => (running ? { width: 1080, height: 2400 } : undefined),
    waitRunning: async () => {
      running = true;
    },
    input: (_serial, input) => inputs.push(input),
    startApp: () => undefined,
    wake: () => undefined,
    pasteText: () => undefined,
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(DEVICES);
    if (args.includes("power")) return Buffer.from(AWAKE);
    if (args.includes("window")) return Buffer.from("  isKeyguardShowing=false\n");
    return Buffer.from("");
  });
  let hub: AgentHub;
  hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    ...(options.given === undefined ? {} : { givenPhones: options.given }),
    namedTokens: () => (options.names ?? []).map((name, i) => ({ id: name, name, slot: i + 1, created: "" })),
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") {
        const decision = answer(event.prompt.id);
        if (decision !== undefined) hub.answerPermission(event.prompt.id, decision);
      }
      if (event.kind === "signature") {
        if (respondSignature) hub.signatureResult({ id: event.id, ok: true, data: signatureBase.slice() });
      }
      if (event.kind === "capture") {
        hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8]) });
      }
    },
    appendLog: (line) => log.push(line),
    screenshotMaxSide: 1280,
    sleep: async () => {
      sleepHook?.();
    },
    now: () => new Date("2026-01-01T00:00:00Z"),
    ...(options.controls === undefined ? {} : { agentControls: options.controls }),
    ...(options.readOnly === undefined ? {} : { readOnly: options.readOnly }),
    endSession: (session) => ended.push(session.id),
    ...(options.pins === undefined
      ? {}
      : {
          pins: {
            has: (serial: string) => options.pins?.has(serial) === true,
            get: (serial: string) => options.pins?.get(serial),
          },
        }),
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return {
    hub,
    agent,
    events,
    log,
    inputs,
    ended,
    setAnswer: (next: (id: string) => PermissionAnswer | undefined) => {
      answer = next;
    },
    setRespondSignature: (value: boolean) => {
      respondSignature = value;
    },
    setSleepHook: (hook: () => void) => {
      sleepHook = hook;
    },
    permissionEvents: () => events.filter((event) => event.kind === "permission"),
    questionEvents: () => events.filter((event) => event.kind === "question"),
  };
}

function touch(inputs: readonly ScreenInput[]) {
  return inputs.filter((input) => input.kind === "touch");
}

describe("read-only phones", () => {
  function lockedSetup() {
    const readOnly = new ReadOnlyPhones(memoryFile(), () => [
      { hardwareId: "HW1", serials: ["SERIAL1"] },
      { hardwareId: "HW2", serials: ["SERIAL2"] },
    ]);
    readOnly.set("SERIAL1", true);
    return setup({ readOnly, pins: new Map([["SERIAL1", "2468"]]) });
  }

  it("lets an agent look but not touch, without asking the user", async () => {
    const { hub, agent, inputs, permissionEvents } = lockedSetup();
    await expect(hub.tap(agent, "SERIAL1", { x: 1, y: 1 })).rejects.toThrow(/is read-only/);
    await expect(hub.setClipboard(agent, "SERIAL1", "text")).rejects.toThrow(/is read-only/);
    await expect(hub.requireCameraAccess(agent, "SERIAL1", "front_camera")).rejects.toThrow(/is read-only/);
    await expect(hub.requireUserClick(agent, "install_apk", "Install", "control", "SERIAL1")).rejects.toThrow(/is read-only/);
    expect(permissionEvents()).toHaveLength(0);
    expect(inputs).toHaveLength(0);
    await hub.screenshot(agent, "SERIAL1");
    await hub.tap(agent, "SERIAL2", { x: 1, y: 1 });
    expect(hub.state().readOnlyPhones).toContain("SERIAL1");
  });

  it("never holds the user, and stops a running gesture with the finger lifted", async () => {
    const { hub, agent, inputs, setSleepHook } = lockedSetup();
    expect((await hub.unlockAsUser("SERIAL1")).unlocked).toBe(true);
    hub.setPhoneReadOnly("SERIAL1", false);
    inputs.length = 0;
    let calls = 0;
    setSleepHook(() => {
      calls += 1;
      if (calls === 3) hub.setPhoneReadOnly("SERIAL1", true);
    });
    await expect(hub.swipe(agent, "SERIAL1", { x: 0, y: 1000 }, { x: 0, y: 200 }, 64)).rejects.toThrow(/is read-only/);
    const last = touch(inputs).at(-1);
    expect(last?.kind === "touch" ? last.action : undefined).toBe("up");
  });
});

describe("per-agent pause", () => {
  it("pauses only one agent with its own message while other agents and the user continue", async () => {
    const fixture = setup({ pins: new Map([["SERIAL1", "2468"]]) });
    const other = fixture.hub.openSession(createSession("session-2"), "codex");
    fixture.hub.setAgentPaused("claude-code", true);

    await expect(fixture.hub.tap(fixture.agent, "SERIAL1", { x: 10, y: 10 })).rejects.toThrow(
      "The user paused you in Ghosthands. Wait until they resume.",
    );
    await fixture.hub.tap(other, "SERIAL1", { x: 10, y: 10 });
    const unlocked = await fixture.hub.unlockAsUser("SERIAL1");
    expect(unlocked.unlocked).toBe(true);

    fixture.hub.setAgentPaused("claude-code", false);
    await fixture.hub.tap(fixture.agent, "SERIAL1", { x: 10, y: 10 });
  });

  it("keeps the global pause authoritative and always wins over a per-agent pause", async () => {
    const fixture = setup();
    fixture.hub.setAgentPaused("claude-code", true);
    fixture.hub.setPaused(true);
    await expect(fixture.hub.tap(fixture.agent, "SERIAL1", { x: 10, y: 10 })).rejects.toThrow(
      "The user paused all agents in Ghosthands. Wait until they resume.",
    );
    fixture.hub.setPaused(false);
    await expect(fixture.hub.tap(fixture.agent, "SERIAL1", { x: 10, y: 10 })).rejects.toThrow(
      "The user paused you in Ghosthands. Wait until they resume.",
    );
  });

  it("stops a running gesture, lifts the finger and fails with the per-agent message", async () => {
    const fixture = setup();
    let calls = 0;
    fixture.setSleepHook(() => {
      calls += 1;
      if (calls === 3) fixture.hub.setAgentPaused("claude-code", true);
    });
    await expect(
      fixture.hub.swipe(fixture.agent, "SERIAL1", { x: 0, y: 1000 }, { x: 0, y: 200 }, 64),
    ).rejects.toThrow("The user paused you in Ghosthands. Wait until they resume.");
    const sent = touch(fixture.inputs);
    expect(sent.map((input) => (input.kind === "touch" ? input.action : input.kind))).toEqual(["down", "move", "up"]);
  });

  it("stops a running screen wait at once, even while its signature request is pending", async () => {
    const fixture = setup({ respondSignature: false });
    const waiting = fixture.hub.waitForChange(fixture.agent, "SERIAL1", 5_000);
    await new Promise<void>((resolve) => setImmediate(resolve));
    fixture.hub.setAgentPaused("claude-code", true);
    await expect(waiting).rejects.toThrow("The user paused you in Ghosthands. Wait until they resume.");
  });

  it("stops a running question wait but keeps the question, which continues after resume", async () => {
    const fixture = setup();
    const waiting = fixture.hub.askUser(fixture.agent, { question: "Type the code", timeoutMs: 50_000 });
    const asked = fixture.questionEvents()[0];
    expect(asked?.kind === "question" ? asked.question.id : undefined).toBeDefined();
    fixture.hub.setAgentPaused("claude-code", true);
    await expect(waiting).rejects.toThrow("The user paused you in Ghosthands. Wait until they resume.");
    expect(fixture.hub.state().questions).toHaveLength(1);

    fixture.hub.setAgentPaused("claude-code", false);
    const id = asked?.kind === "question" ? asked.question.id : "";
    const continued = fixture.hub.askUser(fixture.agent, { questionId: id, timeoutMs: 5_000 });
    fixture.hub.answerQuestion(id, { kind: "text", text: "42" });
    await expect(continued).resolves.toMatchObject({ status: "answered", answer: "42" });
  });

  it("persists a pause across reconnect and restart, and applies base limits to suffixed nicknames", async () => {
    const file = memoryFile();
    const first = setup({ controls: new AgentControlStore(file) });
    first.hub.setAgentPaused("claude-code", true);
    first.hub.closeSession(first.agent);

    const again = first.hub.openSession(createSession("session-2"), "claude-code");
    await expect(first.hub.screenshot(again, "SERIAL1")).rejects.toThrow(
      "The user paused you in Ghosthands. Wait until they resume.",
    );

    const restarted = setup({ controls: new AgentControlStore(file) });
    const renamed = restarted.agent;
    await expect(restarted.hub.tap(renamed, "SERIAL1", { x: 10, y: 10 })).rejects.toThrow(
      "The user paused you in Ghosthands. Wait until they resume.",
    );

    restarted.hub.setAgentPaused("claude-code", false);
    restarted.hub.setAgentPhones("claude-code", ["SERIAL1"]);
    restarted.hub.closeSession(renamed);
    const base = restarted.hub.openSession(createSession("session-3"), "claude-code");
    const duplicate = restarted.hub.openSession(createSession("session-4"), "claude-code");
    expect(duplicate.nickname).toBe("claude-code-2");
    expect(await restarted.hub.listDevicesForAgent(duplicate)).toEqual([
      { serial: "SERIAL1", state: "device", model: "Pixel_8" },
    ]);
    await expect(restarted.hub.tap(duplicate, "SERIAL2", { x: 10, y: 10 })).rejects.toThrow(/limited claude-code-2 to chosen phones/);
    restarted.hub.setAgentPaused(base.nickname, true);
    await expect(restarted.hub.screenshot(duplicate, "SERIAL1")).rejects.toThrow(
      "The user paused you in Ghosthands. Wait until they resume.",
    );
  });

  it("blocks renaming while the agent has a pause or phone limit", async () => {
    const fixture = setup();
    fixture.hub.setAgentPhones(fixture.agent.nickname, ["SERIAL1"]);
    expect(() => fixture.hub.setNickname(fixture.agent, "other-name")).toThrow(/limited this agent/);
  });

  it("stores a pause set on a suffixed nickname on its base name so reconnecting as the base cannot escape it", async () => {
    const file = memoryFile();
    const fixture = setup({ controls: new AgentControlStore(file) });
    const duplicate = fixture.hub.openSession(createSession("session-2"), "claude-code");
    expect(duplicate.nickname).toBe("claude-code-2");
    fixture.hub.closeSession(fixture.agent);
    fixture.hub.setAgentPaused(duplicate.nickname, true);
    fixture.hub.closeSession(duplicate);

    const reconnected = fixture.hub.openSession(createSession("session-3"), "claude-code");
    expect(reconnected.nickname).toBe("claude-code");
    await expect(fixture.hub.tap(reconnected, "SERIAL1", { x: 10, y: 10 })).rejects.toThrow(
      "The user paused you in Ghosthands. Wait until they resume.",
    );
  });
});

describe("per-agent phone limits", () => {
  it("hides unchosen phones from list_devices and fails before any permission prompt", async () => {
    const fixture = setup();
    fixture.hub.setAgentPhones("claude-code", ["SERIAL1"]);
    const devices = await fixture.hub.listDevicesForAgent(fixture.agent);
    expect(devices.map((device) => device.serial)).toEqual(["SERIAL1"]);

    const before = fixture.permissionEvents().length;
    await expect(fixture.hub.tap(fixture.agent, "SERIAL2", { x: 10, y: 10 })).rejects.toThrow(
      /limited claude-code to chosen phones/,
    );
    expect(fixture.permissionEvents()).toHaveLength(before);

    await expect(fixture.hub.startCamera(fixture.agent, "SERIAL2", {})).rejects.toThrow(/limited claude-code/);
    await expect(fixture.hub.openRoom(fixture.agent, "SERIAL2", "com.example.app")).rejects.toThrow(/limited claude-code/);
    expect(fixture.permissionEvents()).toHaveLength(before);
  });

  it("blocks broadcast targets and PC-side actions that take a blocked serial before prompting", async () => {
    const fixture = setup();
    fixture.hub.setAgentPhones("claude-code", ["SERIAL1"]);
    const before = fixture.permissionEvents().length;
    const outcome = await fixture.hub.broadcastInput(
      fixture.agent,
      [{ serial: "SERIAL2" }],
      { kind: "tap", point: { x: 0.5, y: 0.5 } },
    );
    expect(outcome.results[0]?.ok).toBe(false);
    expect(outcome.results[0]?.error).toContain("limited claude-code");
    expect(fixture.permissionEvents()).toHaveLength(before);
  });
});

describe("permissions and disconnect in the hub", () => {
  it("lists session, denied and always answers with device names and removes each so the next call asks again", async () => {
    let mode: PermissionAnswer = "allow";
    const fixture = setup({ answer: () => mode });
    await fixture.hub.tap(fixture.agent, "SERIAL1", { x: 10, y: 10 });
    expect(fixture.hub.state().agentPermissions).toContainEqual({
      agentName: "claude-code",
      serial: "SERIAL1",
      deviceName: "Pixel 8",
      capability: "control",
      scope: "session",
    });
    expect(fixture.permissionEvents()).toHaveLength(1);
    fixture.hub.removeAgentPermission({
      agentName: "claude-code",
      serial: "SERIAL1",
      capability: "control",
      scope: "session",
    });

    mode = "deny";
    await expect(fixture.hub.tap(fixture.agent, "SERIAL1", { x: 10, y: 10 })).rejects.toThrow(/did not allow/);
    expect(fixture.permissionEvents()).toHaveLength(2);
    expect(fixture.hub.state().agentPermissions).toContainEqual({
      agentName: "claude-code",
      serial: "SERIAL1",
      deviceName: "Pixel 8",
      capability: "control",
      scope: "denied",
    });
    fixture.hub.removeAgentPermission({
      agentName: "claude-code",
      serial: "SERIAL1",
      capability: "control",
      scope: "denied",
    });

    mode = "always";
    await fixture.hub.screenshot(fixture.agent, "SERIAL1");
    const state = fixture.hub.state();
    const always = state.agentPermissions.find((entry) => entry.scope === "always");
    expect(always).toMatchObject({
      agentName: "claude-code",
      serial: "SERIAL1",
      deviceName: "Pixel 8",
      capability: "view",
      scope: "always",
    });
    expect(always?.id).toBeDefined();
    if (always?.id === undefined) return;
    fixture.hub.removeAgentPermission({
      agentName: "claude-code",
      serial: "SERIAL1",
      capability: "view",
      scope: "always",
      id: always.id,
    });

    mode = "deny";
    await expect(fixture.hub.screenshot(fixture.agent, "SERIAL1")).rejects.toThrow(/did not allow/);
    expect(fixture.permissionEvents()).toHaveLength(4);
    expect(fixture.hub.state().agentPermissions).toContainEqual({
      agentName: "claude-code",
      serial: "SERIAL1",
      deviceName: "Pixel 8",
      capability: "view",
      scope: "denied",
    });
  });

  it("disconnects an agent: ends its session, prompts and questions, forgets session permissions and keeps always grants", async () => {
    const fixture = setup({ answer: () => undefined });
    fixture.setAnswer(() => "always");
    await fixture.hub.tap(fixture.agent, "SERIAL1", { x: 10, y: 10 });
    fixture.setAnswer(() => undefined);

    const pendingRequest = fixture.hub.getClipboard(fixture.agent, "SERIAL1");
    await new Promise<void>((resolve) => setImmediate(resolve));
    const pendingPrompt = fixture.permissionEvents().at(-1);
    expect(pendingPrompt?.kind === "permission" ? pendingPrompt.prompt.id : undefined).toBeDefined();

    const pendingQuestion = fixture.hub.askUser(fixture.agent, { question: "Need a code?", timeoutMs: 50_000 });
    const question = fixture.questionEvents()[0];
    const questionId = question?.kind === "question" ? question.question.id : "";

    fixture.hub.disconnectAgent("claude-code");

    expect(fixture.hub.state().connected).toEqual([]);
    expect(fixture.ended).toEqual(["session-1"]);
    expect(fixture.hub.state().questions).toEqual([]);
    expect(fixture.events.some((event) => event.kind === "questionDone" && event.id === questionId)).toBe(true);
    const promptId = pendingPrompt?.kind === "permission" ? pendingPrompt.prompt.id : "";
    expect(fixture.events.some((event) => event.kind === "permissionDone" && event.id === promptId)).toBe(true);
    await expect(pendingRequest).rejects.toThrow(/did not allow/);
    await expect(pendingQuestion).rejects.toThrow(/session ended/);
    expect(
      fixture.hub
        .state()
        .agentPermissions.filter((entry) => entry.agentName === "claude-code" && entry.scope !== "always"),
    ).toEqual([]);
    expect(fixture.hub.state().agentPermissions.some((entry) => entry.scope === "always")).toBe(true);

    expect(fixture.hub.hasSession("session-1")).toBe(false);
    const reconnected = fixture.hub.openSession(createSession("session-1b"), "claude-code");
    fixture.setAnswer(() => "deny");
    await expect(fixture.hub.getClipboard(reconnected, "SERIAL1")).rejects.toThrow(/did not allow/);
  });

  it("does not expose a way for an agent action to change these controls", async () => {
    const fixture = setup();
    fixture.hub.setAgentPaused("claude-code", true);
    const stateBefore = JSON.stringify(fixture.hub.state().agentControls);
    expect(() => fixture.hub.setNickname(fixture.agent, "renamed")).toThrow(/limited this agent|paused/);
    expect(JSON.stringify(fixture.hub.state().agentControls)).toBe(stateBefore);
  });
});

describe("a phone of its own", () => {
  const named = (hub: AgentHub, id: string, name: string) => hub.openSession(createSession(id, { kind: "named", id: name, name, slot: 2 }));
  const prepare = () => {
    const asked: string[] = [];
    const given = new GivenPhones(memoryFile(), () => []);
    const s = setup({ given, names: ["codex", "claude-code"], answer: (id) => (asked.push(id), "deny") });
    return { ...s, given, asked };
  };

  it("is used without asking and without a serial", async () => {
    const { hub, asked, inputs } = prepare();
    hub.givePhone("SERIAL2", "codex");
    const codex = named(hub, "a", "codex");
    expect((await hub.tap(codex, undefined, { x: 5, y: 5 })).serial).toBe("SERIAL2");
    expect(inputs).toHaveLength(2);
    expect(asked).toEqual([]);
    await expect(hub.tap(codex, "SERIAL1", { x: 5, y: 5 })).rejects.toThrow(/phone of its own/);
  });

  it("is closed to every other agent, also one that picks the same name", async () => {
    const { hub, inputs } = prepare();
    hub.givePhone("SERIAL2", "codex");
    const other = named(hub, "a", "claude-code");
    await expect(hub.tap(other, "SERIAL2", { x: 5, y: 5 })).rejects.toThrow(/belongs to codex/);
    const fake = hub.openSession(createSession("b"), "codex");
    expect(fake.nickname).toBe("codex-2");
    hub.setNickname(fake, "codex");
    expect(fake.nickname).toBe("codex-2");
    await expect(hub.tap(fake, "SERIAL2", { x: 5, y: 5 })).rejects.toThrow(/belongs to codex/);
    expect(inputs).toEqual([]);
  });

  it("asks again after it was taken back", async () => {
    const { hub, asked } = prepare();
    hub.givePhone("SERIAL2", "codex");
    const codex = named(hub, "a", "codex");
    await hub.tap(codex, undefined, { x: 5, y: 5 });
    hub.givePhone("SERIAL2", null);
    await expect(hub.tap(codex, "SERIAL2", { x: 5, y: 5 })).rejects.toThrow(/denied|declined|allow/i);
    expect(asked).toHaveLength(1);
  });

  it("tells another agent that phones are there, but not for it", async () => {
    const { hub } = prepare();
    hub.givePhone("SERIAL1", "codex");
    hub.givePhone("SERIAL2", "codex");
    const other = named(hub, "a", "claude-code");
    expect(await hub.listDevicesForAgent(other)).toEqual([]);
    expect(await hub.emptyDeviceList(other)).toMatch(/none that you may use/);
    await expect(hub.tap(other, undefined, { x: 5, y: 5 })).rejects.toThrow(/none that you may use/);
  });

  it("can only go to an agent with a token of its own", () => {
    const { hub, given } = prepare();
    hub.givePhone("SERIAL2", "somebody");
    expect(given.list()).toEqual([]);
  });

  it("says so when the phone is away", async () => {
    const { hub } = prepare();
    hub.givePhone("SERIAL9", "codex");
    await expect(hub.tap(named(hub, "a", "codex"), undefined, { x: 5, y: 5 })).rejects.toThrow(/own phone isn't connected/);
  });
});
