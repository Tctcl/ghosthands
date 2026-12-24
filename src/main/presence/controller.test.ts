import { describe, expect, it } from "vitest";
import type { AgentsState } from "../../shared/agents.js";
import type { AudioStateEvent } from "../../shared/audio.js";
import type { CameraModeState } from "../../shared/camera.js";
import { PresenceController, type PresenceEffect } from "./controller.js";

function state(overrides: Partial<AgentsState> = {}): AgentsState {
  return {
    port: 47110,
    listening: true,
    error: undefined,
    paused: false,
    connected: [],
    tokenStored: "plain",
    namedTokens: [],
    permissions: [],
    agentControls: [],
    readOnlyPhones: [],
    agentPermissions: [],
    rooms: [], questions: [],
    ...overrides,
  };
}

function trayText(effects: readonly PresenceEffect[]): string | undefined {
  for (const effect of effects) {
    if (effect.kind === "tray") return effect.presentation.tooltip;
  }
  return undefined;
}

function notificationTitle(effects: readonly PresenceEffect[]): string | undefined {
  for (const effect of effects) {
    if (effect.kind === "notify") return effect.notification.title;
  }
  return undefined;
}

describe("PresenceController", () => {
  it("starts with the plain title and empty tray", () => {
    const controller = new PresenceController();
    const effects = controller.start(state());
    expect(effects).toContainEqual({ kind: "title", title: "Ghosthands" });
    expect(trayText(effects)).toContain("No agents connected");
    expect(trayText(effects)).toContain("No open requests");
  });

  it("updates the tray on pause and disconnect, and resumes", () => {
    const controller = new PresenceController();
    controller.start(state({ connected: [{ nickname: "alice", slot: 1 }] }));
    const paused = controller.agentsState(
      state({ connected: [{ nickname: "alice", slot: 1 }], paused: true }),
    );
    expect(trayText(paused)).toContain("Agents paused");
    expect(controller.tray().menu).toContainEqual({ kind: "action", id: "pause", label: "Resume" });
    expect(controller.paused()).toBe(true);

    const disconnected = controller.agentsState(state({ connected: [], paused: true }));
    expect(trayText(disconnected)).toContain("No agents connected");
    expect(trayText(disconnected)).toContain("No open requests");

    const resumed = controller.agentsState(state({ paused: false }));
    expect(controller.paused()).toBe(false);
    expect(controller.tray().menu).toContainEqual({
      kind: "action",
      id: "pause",
      label: "Pause all agents",
    });
    expect(trayText(resumed)).toContain("No open requests");
  });

  it("flashes and notifies for an unfocused request, then combines after five seconds", () => {
    const controller = new PresenceController();
    controller.start(state());
    const first = controller.permissionOpened(
      { id: "p1", agentName: "alice", deviceName: "Pixel 8" },
      { focused: false, now: 0 },
    );
    expect(first).toContainEqual({ kind: "flash", on: true });
    expect(notificationTitle(first)).toBe("alice wants to use Pixel 8");
    expect(trayText(first)).toContain("1 open request");

    const second = controller.permissionOpened(
      { id: "p2", agentName: "bob", deviceName: "Pixel 8" },
      { focused: false, now: 1_000 },
    );
    expect(second.some((effect) => effect.kind === "flash")).toBe(false);
    expect(notificationTitle(second)).toBeUndefined();
    expect(controller.nextTimerAt(1_000)).toBe(5_000);
    expect(controller.pendingNotifications()).toBe(1);

    controller.permissionOpened(
      { id: "p3", agentName: "carol", deviceName: "Pixel 8" },
      { focused: false, now: 2_000 },
    );
    const due = controller.timer(5_000);
    expect(notificationTitle(due)).toBe("2 requests are waiting");
    expect(controller.pendingNotifications()).toBe(0);
    expect(controller.nextTimerAt(5_000)).toBeUndefined();
  });

  it("does not flash or notify when a window is focused", () => {
    const controller = new PresenceController();
    controller.start(state());
    const effects = controller.permissionOpened(
      { id: "p1", agentName: "alice", deviceName: "Pixel 8" },
      { focused: true, now: 0 },
    );
    expect(effects.some((effect) => effect.kind === "flash" || effect.kind === "notify")).toBe(false);
    expect(trayText(effects)).toContain("1 open request");
  });

  it("stops flashing and clears queued notifications when focus returns", () => {
    const controller = new PresenceController();
    controller.start(state());
    controller.permissionOpened(
      { id: "p1", agentName: "alice", deviceName: "Pixel 8" },
      { focused: false, now: 0 },
    );
    controller.permissionOpened(
      { id: "p2", agentName: "bob", deviceName: "Pixel 8" },
      { focused: false, now: 1_000 },
    );
    expect(controller.isFlashing()).toBe(true);
    expect(controller.focusGained()).toContainEqual({ kind: "flash", on: false });
    expect(controller.isFlashing()).toBe(false);
    expect(controller.nextTimerAt(1_000)).toBeUndefined();
    expect(controller.focusGained()).toEqual([]);
  });

  it("removes answered requests from the tray and pending batch", () => {
    const controller = new PresenceController();
    controller.start(state());
    controller.permissionOpened(
      { id: "p1", agentName: "alice", deviceName: "Pixel 8" },
      { focused: false, now: 0 },
    );
    controller.permissionOpened(
      { id: "p2", agentName: "bob", deviceName: "Pixel 8" },
      { focused: false, now: 1_000 },
    );
    const closed = controller.permissionClosed("p2");
    expect(trayText(closed)).toContain("1 open request");
    expect(controller.pendingNotifications()).toBe(0);
    expect(controller.permissionClosed("missing")).toEqual([]);
  });

  it("updates the title and tray for agent camera and microphone use", () => {
    const controller = new PresenceController();
    controller.start(state({ connected: [{ nickname: "alice", slot: 1 }] }));
    const camera: CameraModeState = {
      running: true,
      startedBy: "alice",
      mic: false,
      phoneSpeaker: false,
    };
    const cameraEffects = controller.cameraState(camera);
    expect(cameraEffects).toContainEqual({
      kind: "title",
      title: "● alice is using the camera — Ghosthands",
    });
    expect(trayText(cameraEffects)).toContain("● alice is using the camera");

    const stopped = controller.cameraState({ running: false, mic: false, phoneSpeaker: false });
    expect(stopped).toContainEqual({ kind: "title", title: "Ghosthands" });

    const audio: AudioStateEvent = {
      phoneMic: { running: true, startedBy: "bob", sink: "CABLE Input" },
      phoneSpeaker: { running: false },
    };
    const audioEffects = controller.audioState(audio);
    expect(audioEffects).toContainEqual({
      kind: "title",
      title: "● bob is using the microphone — Ghosthands",
    });
    expect(trayText(audioEffects)).toContain("● bob is using the microphone");
  });

  it("does not change the title for user-started camera sessions", () => {
    const controller = new PresenceController();
    controller.start(state());
    const effects = controller.cameraState({ running: true, mic: true, phoneSpeaker: false });
    expect(effects.some((effect) => effect.kind === "title")).toBe(false);
    expect(controller.title()).toBe("Ghosthands");
  });

  it("re-emits the title and tray when the main window is recreated", () => {
    const controller = new PresenceController();
    controller.start(state());
    controller.cameraState({
      running: true,
      startedBy: "alice",
      mic: false,
      phoneSpeaker: false,
    });
    expect(controller.windowChanged()).toContainEqual({
      kind: "title",
      title: "● alice is using the camera — Ghosthands",
    });
  });
});
