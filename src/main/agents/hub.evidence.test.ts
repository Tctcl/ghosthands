import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { EvidenceStore } from "./evidence.js";
import { AgentHub, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const DEFAULT_JPEG = new Uint8Array([0xff, 0xd8, 0x10, 0x20, 0x30, 0xff, 0xd9]);

function setup(
  options: {
    captureBytes?: Uint8Array;
    capture?: (event: Extract<AgentsEvent, { kind: "capture" }>) => void;
    captureError?: string;
    captureTimeoutMs?: number;
    evidence?: EvidenceStore;
    devices?: string;
  } = {},
) {
  const events: AgentsEvent[] = [];
  const log: string[] = [];
  const evidence = options.evidence ?? new EvidenceStore();
  const running = true;
  const screens: ScreenControl = {
    isRunning: () => running,
    size: () => ({ width: 1080, height: 2400 }),
    waitRunning: async () => undefined,
    input: (_serial: string, _input: ScreenInput) => undefined,
    startApp: () => undefined,
    pasteText: () => undefined,
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(options.devices ?? DEVICES);
    return Buffer.from("");
  });
  const bytes = options.captureBytes ?? DEFAULT_JPEG;
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, true);
      if (event.kind === "capture") {
        if (options.capture !== undefined) options.capture(event);
        else if (options.captureError !== undefined) {
          hub.captureResult({ id: event.id, ok: false, error: options.captureError });
        } else hub.captureResult({ id: event.id, ok: true, data: bytes });
      }
    },
    appendLog: (line) => log.push(line),
    screenshotMaxSide: 1280,
    sleep: async () => undefined,
    now: () => new Date("2026-12-23T10:00:00.000Z"),
    evidence,
    ...(options.captureTimeoutMs === undefined ? {} : { captureTimeoutMs: options.captureTimeoutMs }),
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return { hub, agent, events, log, evidence };
}

function lastActivity(events: readonly AgentsEvent[]) {
  const activities = events.filter((event) => event.kind === "activity");
  return activities.at(-1)?.entry;
}

describe("Activity pictures in the hub", () => {
  it("keeps the exact JPEG returned by screenshot and links it to the activity entry id", async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xaa, 0xbb, 0xcc, 0xff, 0xd9]);
    const { hub, agent, events, log, evidence } = setup({ captureBytes: bytes });
    const shot = await hub.screenshot(agent, undefined);
    expect(shot.jpeg).toEqual(bytes);

    const entry = lastActivity(events);
    expect(entry?.tool).toBe("screenshot");
    expect(entry?.ok).toBe(true);
    expect(entry?.hasPicture).toBe(true);
    expect(entry?.id).toEqual(expect.any(String));
    const id = entry?.id;
    expect(id).toBeDefined();
    if (id === undefined) return;

    const stored = evidence.get(id);
    expect(stored?.jpeg).toEqual(bytes);
    expect(stored).toMatchObject({
      id,
      agentName: "claude-code",
      slot: 1,
      actor: "agent",
      serial: "SERIAL1",
      deviceName: "Pixel 8",
      time: "2026-12-23T10:00:00.000Z",
    });
    expect(evidence.count).toBe(1);

    const line = log.at(-1) ?? "";
    expect(JSON.parse(line)).toMatchObject({ id, tool: "screenshot", ok: true, hasPicture: true });
    expect(line).not.toContain(Buffer.from(bytes).toString("base64"));
    expect(line).not.toContain("jpeg");
  });

  it("keeps a picture for a script screenshot too", async () => {
    const { hub, events, evidence } = setup();
    const script = hub.openSession(createSession("script:nightly-1"), "nightly-check");
    await hub.screenshot(script, undefined);
    const entry = lastActivity(events);
    expect(entry?.actor).toBe("script");
    expect(entry?.hasPicture).toBe(true);
    const id = entry?.id;
    expect(id).toBeDefined();
    if (id === undefined) return;
    expect(evidence.get(id)?.actor).toBe("script");
    expect(evidence.get(id)?.agentName).toBe("nightly-check");
  });

  it("keeps one picture per screenshot and only screenshots have pictures", async () => {
    const { hub, agent, events, evidence } = setup();
    await hub.screenshot(agent, undefined);
    await hub.tap(agent, undefined, { x: 10, y: 10 });
    await hub.screenshot(agent, undefined);
    const entries = events.filter((event) => event.kind === "activity").map((event) => event.entry);
    expect(entries).toHaveLength(3);
    expect(entries.filter((entry) => entry.hasPicture === true)).toHaveLength(2);
    expect(entries.find((entry) => entry.tool === "tap")?.hasPicture).toBeUndefined();
    expect(evidence.count).toBe(2);
  });

  it("keeps nothing while agents are paused", async () => {
    const { hub, agent, events, evidence } = setup();
    hub.setPaused(true);
    await expect(hub.screenshot(agent, undefined)).rejects.toThrow(/paused/);
    expect(evidence.count).toBe(0);
    expect(lastActivity(events)).toBeUndefined();
  });

  it("keeps nothing when the device is disconnected", async () => {
    const { hub, agent, evidence } = setup();
    await expect(hub.screenshot(agent, "GONE")).rejects.toThrow(/No device GONE/);
    expect(evidence.count).toBe(0);

    const empty = setup({ devices: "List of devices attached\n" });
    await expect(empty.hub.screenshot(empty.agent, undefined)).rejects.toThrow(/No .*device is connected/);
    expect(empty.evidence.count).toBe(0);
  });

  it("keeps nothing when the window reports a capture failure", async () => {
    const { hub, agent, events, log, evidence } = setup({
      captureError: "The screen is closed.",
    });
    await expect(hub.screenshot(agent, undefined)).rejects.toThrow(/The screen is closed/);
    expect(evidence.count).toBe(0);
    const entry = lastActivity(events);
    expect(entry?.tool).toBe("screenshot");
    expect(entry?.ok).toBe(false);
    expect(entry?.hasPicture).toBeUndefined();
    expect(JSON.parse(log.at(-1) ?? "{}")).toMatchObject({ tool: "screenshot", ok: false });
  });

  it("keeps nothing when the capture times out", async () => {
    const { hub, agent, events, evidence } = setup({
      capture: () => undefined,
      captureTimeoutMs: 10,
    });
    await expect(hub.screenshot(agent, undefined)).rejects.toThrow(/didn't return a screenshot in time/);
    expect(evidence.count).toBe(0);
    const entry = lastActivity(events);
    expect(entry?.tool).toBe("screenshot");
    expect(entry?.ok).toBe(false);
    expect(entry?.hasPicture).toBeUndefined();
  });

  it("keeps nothing when the setting is off and resumes when it is on", async () => {
    const evidence = new EvidenceStore();
    const { hub, agent, events } = setup({ evidence });
    evidence.setKeep(false);
    const first = await hub.screenshot(agent, undefined);
    expect(first.jpeg).toEqual(DEFAULT_JPEG);
    expect(lastActivity(events)?.hasPicture).toBeUndefined();
    expect(evidence.count).toBe(0);

    evidence.setKeep(true);
    await hub.screenshot(agent, undefined);
    expect(lastActivity(events)?.hasPicture).toBe(true);
    expect(evidence.count).toBe(1);
  });

  it("marks no picture when a single screenshot is larger than the store limit", async () => {
    const evidence = new EvidenceStore({ maxBytes: 4 });
    const { hub, agent, events } = setup({ evidence });
    const shot = await hub.screenshot(agent, undefined);
    expect(shot.jpeg).toEqual(DEFAULT_JPEG);
    expect(lastActivity(events)?.hasPicture).toBeUndefined();
    expect(evidence.count).toBe(0);
  });
});
