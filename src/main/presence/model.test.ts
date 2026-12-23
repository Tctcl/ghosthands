import { describe, expect, it } from "vitest";
import type { ConnectedAgent } from "../../shared/agents.js";
import type { PhoneMicState } from "../../shared/audio.js";
import type { CameraModeState } from "../../shared/camera.js";
import {
  PresenceTracker,
  agentUsingDevice,
  resolveTrayIconPath,
  trayPresentation,
  windowTitle,
  type PresenceSnapshot,
} from "./model.js";

const IDLE_CAMERA: CameraModeState = { running: false, mic: false, phoneSpeaker: false };
const IDLE_MIC: PhoneMicState = { running: false, sink: "CABLE Input" };

const ALICE: ConnectedAgent = { nickname: "alice", slot: 1 };
const BOB: ConnectedAgent = { nickname: "bob", slot: 2, verified: true };

function snapshot(overrides: Partial<PresenceSnapshot> = {}): PresenceSnapshot {
  return {
    connected: [],
    openRequests: 0,
    paused: false,
    inUse: undefined,
    ...overrides,
  };
}

describe("resolveTrayIconPath", () => {
  it("uses build/icon.png while developing", () => {
    expect(
      resolveTrayIconPath({ packaged: false, resourcesPath: "/res", appPath: "/app" }),
    ).toBe(resolveTrayIconPath({ packaged: false, resourcesPath: "/other", appPath: "/app" }));
    expect(resolveTrayIconPath({ packaged: false, resourcesPath: "/res", appPath: "/app" })).toMatch(
      /build[\\/]icon\.png$/,
    );
  });

  it("uses extraResources tray-icon.png when packaged", () => {
    const resolved = resolveTrayIconPath({ packaged: true, resourcesPath: "/res", appPath: "/app" });
    expect(resolved).toMatch(/res[\\/]tray-icon\.png$/);
  });
});

describe("agentUsingDevice and windowTitle", () => {
  it("leaves the title plain when nobody is using a camera or microphone", () => {
    expect(agentUsingDevice(IDLE_CAMERA, IDLE_MIC)).toBeUndefined();
    expect(windowTitle(undefined)).toBe("Ghosthands");
  });

  it("names the agent using the camera", () => {
    const camera: CameraModeState = {
      running: true,
      startedBy: "alice",
      mic: false,
      phoneSpeaker: false,
      cameraFacing: "back",
    };
    expect(agentUsingDevice(camera, IDLE_MIC)).toEqual({ agentName: "alice", device: "camera" });
    expect(windowTitle(agentUsingDevice(camera, IDLE_MIC))).toBe(
      "● alice is using the camera — Ghosthands",
    );
  });

  it("uses the camera when the same session has the camera and mic on", () => {
    const camera: CameraModeState = {
      running: true,
      startedBy: "alice",
      mic: true,
      phoneSpeaker: false,
    };
    expect(agentUsingDevice(camera, IDLE_MIC)).toEqual({ agentName: "alice", device: "camera" });
  });

  it("names audio-only microphone sessions", () => {
    const camera: CameraModeState = {
      running: true,
      startedBy: "alice",
      mic: true,
      phoneSpeaker: false,
      audioOnly: true,
    };
    expect(agentUsingDevice(camera, IDLE_MIC)).toEqual({ agentName: "alice", device: "microphone" });
    expect(windowTitle(agentUsingDevice(camera, IDLE_MIC))).toBe(
      "● alice is using the microphone — Ghosthands",
    );
  });

  it("ignores audio-only sessions playing phone audio, which use no microphone", () => {
    const camera: CameraModeState = {
      running: true,
      startedBy: "alice",
      mic: false,
      phoneSpeaker: true,
      audioOnly: true,
    };
    expect(agentUsingDevice(camera, IDLE_MIC)).toBeUndefined();
  });

  it("ignores camera and mic sessions the user started", () => {
    const camera: CameraModeState = { running: true, mic: true, phoneSpeaker: false };
    expect(agentUsingDevice(camera, IDLE_MIC)).toBeUndefined();
  });

  it("names the agent using the separate Phone mic", () => {
    const phoneMic: PhoneMicState = { running: true, startedBy: "bob", sink: "CABLE Input" };
    expect(agentUsingDevice(IDLE_CAMERA, phoneMic)).toEqual({
      agentName: "bob",
      device: "microphone",
    });
    expect(windowTitle(agentUsingDevice(IDLE_CAMERA, phoneMic))).toBe(
      "● bob is using the microphone — Ghosthands",
    );
  });

  it("ignores Phone mic the user started", () => {
    expect(agentUsingDevice(IDLE_CAMERA, { running: true, sink: "CABLE Input" })).toBeUndefined();
  });
});

describe("trayPresentation", () => {
  it("shows connected agents, open requests and the menu actions", () => {
    const view = trayPresentation(snapshot({ connected: [ALICE, BOB], openRequests: 2 }));
    expect(view.tooltip).toContain("2 agents connected: alice, bob");
    expect(view.tooltip).toContain("2 open requests");
    const labels = view.menu.map((item) => (item.kind === "separator" ? "---" : item.label));
    expect(labels).toEqual([
      "2 agents connected: alice, bob",
      "2 open requests",
      "---",
      "Pause all agents",
      "Open Ghosthands",
      "---",
      "Quit",
    ]);
  });

  it("shows empty state and singular wording", () => {
    const empty = trayPresentation(snapshot());
    expect(empty.tooltip).toContain("No agents connected");
    expect(empty.tooltip).toContain("No open requests");
    const one = trayPresentation(snapshot({ connected: [ALICE], openRequests: 1 }));
    expect(one.tooltip).toContain("1 agent connected: alice");
    expect(one.tooltip).toContain("1 open request");
  });

  it("changes Pause all agents to Resume and marks paused in the tooltip", () => {
    const view = trayPresentation(snapshot({ paused: true }));
    expect(view.tooltip).toContain("Agents paused");
    const pause = view.menu.find((item) => item.kind === "action" && item.id === "pause");
    expect(pause).toEqual({ kind: "action", id: "pause", label: "Resume" });
  });

  it("shows an agent using a camera in the tooltip and menu", () => {
    const view = trayPresentation(
      snapshot({ inUse: { agentName: "alice", device: "camera" } }),
    );
    expect(view.tooltip).toContain("● alice is using the camera");
    expect(view.menu).toContainEqual({ kind: "label", label: "● alice is using the camera" });
  });
});

describe("PresenceTracker", () => {
  it("follows pause, connected agents and open requests", () => {
    const tracker = new PresenceTracker();
    tracker.setAgentsState({ connected: [ALICE], paused: false });
    expect(tracker.snapshot()).toMatchObject({ paused: false, openRequests: 0 });
    expect(tracker.addRequest({ id: "p1", agentName: "alice", deviceName: "Pixel 8" })).toBe(true);
    expect(tracker.addRequest({ id: "p1", agentName: "alice", deviceName: "Pixel 8" })).toBe(false);
    expect(tracker.snapshot().openRequests).toBe(1);

    tracker.setAgentsState({ connected: [], paused: true });
    expect(tracker.snapshot()).toMatchObject({
      connected: [],
      paused: true,
      openRequests: 1,
    });
    expect(tracker.tray().tooltip).toContain("No agents connected");
    expect(tracker.tray().tooltip).toContain("Agents paused");

    expect(tracker.removeRequest("p1")).toBe(true);
    expect(tracker.snapshot().openRequests).toBe(0);
  });

  it("updates the title when a camera or mic session starts and stops", () => {
    const tracker = new PresenceTracker();
    expect(tracker.title()).toBe("Ghosthands");
    tracker.setCameraState({ running: true, startedBy: "alice", mic: false, phoneSpeaker: false });
    expect(tracker.title()).toBe("● alice is using the camera — Ghosthands");
    tracker.setCameraState(IDLE_CAMERA);
    expect(tracker.title()).toBe("Ghosthands");
    tracker.setAudioState({
      phoneMic: { running: true, startedBy: "bob", sink: "CABLE Input" },
      phoneSpeaker: { running: false },
    });
    expect(tracker.title()).toBe("● bob is using the microphone — Ghosthands");
  });
});
