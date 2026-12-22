import { describe, expect, it, vi } from "vitest";
import type { AudioSetupPlan, AudioStateEvent, PhoneAudioRoute, PhoneMicState, PhoneSpeakerState } from "../../shared/audio.js";
import type { AgentsEvent, PermissionAnswer } from "../../shared/agents.js";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type PhoneAudioControl, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const PLAN: AudioSetupPlan = {
  platform: "linux",
  scanOk: true,
  endpoints: [],
  defaults: {},
  exists: {
    cableInput: false,
    cableOutput: false,
    cableInstalled: false,
    phoneMicSource: false,
    tools: {
      pactl: true,
      pwDump: false,
      pwCat: true,
      pacat: false,
      parec: true,
      windowsAudioHelper: false,
      phoneAudioDex: true,
    },
  },
  cableInUseAsDefault: false,
  cableDefaultRoles: [],
  wouldAdd: [],
  willNotTouch: [],
  notes: [],
  ready: { phoneMic: true, phoneSpeaker: true },
  guideUrl: "https://tctcl.de/apps/ghosthands/docs/camera-and-audio/",
};
const ROUTE: PhoneAudioRoute = {
  kind: "bluetooth",
  playing: true,
  bluetoothActive: true,
  deviceName: "Pixel Buds",
  label: "Playing on Pixel Buds",
};

function setup(options: { answer?: PermissionAnswer } = {}) {
  const events: AgentsEvent[] = [];
  const log: string[] = [];
  let micState: PhoneMicState = { running: false, sink: "Ghosthands phone mic" };
  let speakerState: PhoneSpeakerState = { running: false };
  const control: PhoneAudioControl = {
    plan: vi.fn<() => Promise<AudioSetupPlan>>(async () => PLAN),
    route: vi.fn<(serial: string) => Promise<PhoneAudioRoute>>(async () => ROUTE),
    state: () => ({ phoneMic: micState, phoneSpeaker: speakerState }),
    startPhoneMic: vi.fn<(serial: string, startedBy?: string) => Promise<PhoneMicState>>(
      async (serial, startedBy) => {
        micState = {
          running: true,
          serial,
          ...(startedBy === undefined ? {} : { startedBy }),
          sink: "Ghosthands phone mic",
        };
        return micState;
      },
    ),
    stopPhoneMic: vi.fn<() => Promise<PhoneMicState>>(async () => {
      micState = { running: false, sink: "Ghosthands phone mic" };
      return micState;
    }),
    startPhoneSpeaker: vi.fn<(serial: string, startedBy?: string) => Promise<PhoneSpeakerState>>(
      async (serial, startedBy) => {
        speakerState = {
          running: true,
          serial,
          ...(startedBy === undefined ? {} : { startedBy }),
        };
        return speakerState;
      },
    ),
    stopPhoneSpeaker: vi.fn<() => Promise<PhoneSpeakerState>>(async () => {
      speakerState = { running: false };
      return speakerState;
    }),
  };
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => ({ width: 1080, height: 2400 }),
    waitRunning: async () => undefined,
    input: () => undefined,
    startApp: () => undefined,
    pasteText: () => undefined,
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(DEVICES);
    if (args.includes("dumpsys")) return Buffer.from("device: TYPE_BLUETOOTH_A2DP\n");
    return Buffer.from("");
  });
  let hub: AgentHub;
  hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, options.answer ?? "allow");
    },
    appendLog: (line) => log.push(line),
    screenshotMaxSide: 1280,
    phoneAudio: control,
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return {
    hub,
    agent,
    control,
    events,
    log,
    permissions: () => events.filter((event) => event.kind === "permission").map((event) => event.prompt.capability),
    activity: () => events.filter((event) => event.kind === "activity").map((event) => event.entry.tool),
    stateEvent: (): AudioStateEvent => control.state(),
  };
}

describe("AgentHub audio actions", () => {
  it("asks for audio permission before starting Phone mic and records who started it", async () => {
    const fixture = setup();
    const result = await fixture.hub.startPhoneMic(fixture.agent, "SERIAL1");
    expect(fixture.permissions()).toEqual(["mic"]);
    expect(fixture.control.startPhoneMic).toHaveBeenCalledWith("SERIAL1", "claude-code");
    expect(result.device.serial).toBe("SERIAL1");
    expect(result.phoneMic).toMatchObject({ running: true, startedBy: "claude-code" });
    expect(fixture.activity()).toEqual(["start_phone_mic"]);
    expect(JSON.parse(fixture.log[0] ?? "{}")).toMatchObject({ tool: "start_phone_mic", ok: true });
  });

  it("asks for device audio permission before starting and stopping Phone speaker", async () => {
    const fixture = setup();
    const started = await fixture.hub.startPhoneSpeaker(fixture.agent, "SERIAL1");
    expect(fixture.permissions()).toEqual(["device_audio"]);
    expect(started.phoneSpeaker).toMatchObject({ running: true, startedBy: "claude-code" });
    const stopped = await fixture.hub.stopPhoneSpeaker(fixture.agent, "SERIAL1");
    expect(stopped.stopped).toBe(true);
    expect(fixture.permissions()).toEqual(["device_audio"]);
    expect(fixture.activity()).toEqual(["start_phone_speaker", "stop_phone_speaker"]);

    const idle = setup();
    expect((await idle.hub.stopPhoneSpeaker(idle.agent, "SERIAL1")).stopped).toBe(false);
    expect(idle.permissions()).toEqual([]);
  });

  it("reports the audio route and status only after audio permission", async () => {
    const fixture = setup();
    const route = await fixture.hub.audioRoute(fixture.agent, "SERIAL1");
    expect(route.route.label).toBe("Playing on Pixel Buds");
    expect(fixture.permissions()).toEqual(["device_audio"]);

    const status = await fixture.hub.audioStatus(fixture.agent, "SERIAL1");
    expect(status.plan).toEqual(PLAN);
    expect(status.route?.label).toBe("Playing on Pixel Buds");
    expect(status.device.serial).toBe("SERIAL1");
  });

  it("asks for audio permission on the PC before the setup plan", async () => {
    const fixture = setup();
    const plan = await fixture.hub.audioSetupPlan(fixture.agent);
    expect(plan).toEqual(PLAN);
    expect(fixture.permissions()).toEqual(["device_audio"]);
    const event = fixture.events.find((item) => item.kind === "permission");
    expect(event?.kind === "permission" ? event.prompt.serial : undefined).toBe("pc");
  });

  it("refuses Phone mic when the user denies microphone permission", async () => {
    const fixture = setup({ answer: "deny" });
    await expect(fixture.hub.startPhoneMic(fixture.agent, "SERIAL1")).rejects.toThrow(/did not allow/);
    expect(fixture.control.startPhoneMic).not.toHaveBeenCalled();
  });

  it("blocks audio actions while paused, even with saved permissions", async () => {
    const fixture = setup();
    fixture.hub.setPaused(true);
    await expect(fixture.hub.startPhoneSpeaker(fixture.agent, "SERIAL1")).rejects.toThrow(/paused/);
    expect(fixture.control.startPhoneSpeaker).not.toHaveBeenCalled();
  });

  it("stops Phone mic only after microphone permission and is idempotent when idle", async () => {
    const fixture = setup();
    const idle = await fixture.hub.stopPhoneMic(fixture.agent, "SERIAL1");
    expect(idle.stopped).toBe(false);
    expect(fixture.permissions()).toEqual([]);
    await fixture.hub.startPhoneMic(fixture.agent, "SERIAL1");
    const stopped = await fixture.hub.stopPhoneMic(fixture.agent, "SERIAL1");
    expect(stopped.stopped).toBe(true);
    expect(stopped.phoneMic.running).toBe(false);
  });
});
