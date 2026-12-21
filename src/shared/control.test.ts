import { describe, expect, it } from "vitest";
import {
  agentInputAllowed,
  controlFor,
  controlReducer,
  controlSetRequestSchema,
  controlStateSchema,
  EMPTY_CONTROL_STATE,
  HOLD_MS,
  isHeldByUser,
  mergeControlState,
  type ControlState,
  type DeviceControl,
} from "./control.js";

const at = 10_000;

function withDevice(state: ControlState, device: DeviceControl): ControlState {
  return { devices: [...state.devices, device] };
}

describe("control state reducer", () => {
  it("defaults a device to Shared and allows agents", () => {
    const device = controlFor(EMPTY_CONTROL_STATE, "SERIAL1");
    expect(device.mode).toBe("shared");
    expect(isHeldByUser(device, at)).toBe(false);
    expect(agentInputAllowed(EMPTY_CONTROL_STATE, "SERIAL1", at)).toBe(true);
  });

  it("holds agents while the user uses a device in Shared and releases after 2 s idle", () => {
    let state = controlReducer(EMPTY_CONTROL_STATE, { type: "user-input", serial: "SERIAL1", at });
    const device = controlFor(state, "SERIAL1");
    expect(device.mode).toBe("shared");
    expect(device.heldByUser).toBe(true);
    expect(device.heldUntil).toBe(at + HOLD_MS);
    expect(isHeldByUser(device, at + HOLD_MS - 1)).toBe(true);
    expect(agentInputAllowed(state, "SERIAL1", at + HOLD_MS - 1)).toBe(false);

    state = controlReducer(state, { type: "user-idle", serial: "SERIAL1", at: at + HOLD_MS - 1 });
    expect(controlFor(state, "SERIAL1").heldByUser).toBe(true);

    state = controlReducer(state, { type: "user-idle", serial: "SERIAL1", at: at + HOLD_MS });
    expect(controlFor(state, "SERIAL1").heldByUser).toBe(false);
    expect(agentInputAllowed(state, "SERIAL1", at + HOLD_MS)).toBe(true);
  });

  it("extends the Shared hold on each new user input", () => {
    let state = controlReducer(EMPTY_CONTROL_STATE, { type: "user-input", serial: "SERIAL1", at });
    state = controlReducer(state, { type: "user-input", serial: "SERIAL1", at: at + 1_500 });
    expect(controlFor(state, "SERIAL1").heldUntil).toBe(at + 1_500 + HOLD_MS);
    state = controlReducer(state, { type: "user-idle", serial: "SERIAL1", at: at + HOLD_MS });
    expect(controlFor(state, "SERIAL1").heldByUser).toBe(true);
    state = controlReducer(state, { type: "user-idle", serial: "SERIAL1", at: at + 1_500 + HOLD_MS });
    expect(controlFor(state, "SERIAL1").heldByUser).toBe(false);
  });

  it("keeps You only held until the mode changes and ignores user-idle and release-hold", () => {
    let state = controlReducer(EMPTY_CONTROL_STATE, { type: "set-mode", serial: "SERIAL1", mode: "you", at });
    expect(controlFor(state, "SERIAL1").mode).toBe("you");
    expect(controlFor(state, "SERIAL1").heldByUser).toBe(true);
    state = controlReducer(state, { type: "user-idle", serial: "SERIAL1", at: at + 60_000 });
    state = controlReducer(state, { type: "release-hold", serial: "SERIAL1", at: at + 60_000 });
    expect(controlFor(state, "SERIAL1").heldByUser).toBe(true);
    expect(agentInputAllowed(state, "SERIAL1", at + 60_000)).toBe(false);

    state = controlReducer(state, { type: "set-mode", serial: "SERIAL1", mode: "shared", at: at + 60_000 });
    expect(controlFor(state, "SERIAL1").mode).toBe("shared");
    expect(controlFor(state, "SERIAL1").heldByUser).toBe(false);
    expect(agentInputAllowed(state, "SERIAL1", at + 60_000)).toBe(true);
  });

  it("lets an agent act again in Agents mode and blocks input while held", () => {
    let state = controlReducer(EMPTY_CONTROL_STATE, {
      type: "set-mode",
      serial: "SERIAL1",
      mode: "agents",
      at,
    });
    state = controlReducer(state, {
      type: "agent-input",
      serial: "SERIAL1",
      agent: { agentName: "claude-code", slot: 1 },
      at,
    });
    expect(controlFor(state, "SERIAL1").activeAgent?.agentName).toBe("claude-code");

    state = controlReducer(state, { type: "user-input", serial: "SERIAL1", at });
    expect(isHeldByUser(controlFor(state, "SERIAL1"), at + 100)).toBe(true);
    state = controlReducer(state, {
      type: "agent-input",
      serial: "SERIAL1",
      agent: { agentName: "codex", slot: 2 },
      at: at + 100,
    });
    expect(controlFor(state, "SERIAL1").activeAgent?.agentName).toBe("claude-code");

    state = controlReducer(state, { type: "release-hold", serial: "SERIAL1", at: at + 100 });
    expect(controlFor(state, "SERIAL1").heldByUser).toBe(false);
    expect(agentInputAllowed(state, "SERIAL1", at + 100)).toBe(true);
  });

  it("clears a temporary hold when switching back to Shared", () => {
    let state = withDevice(EMPTY_CONTROL_STATE, {
      serial: "SERIAL1",
      mode: "shared",
      heldByUser: true,
      heldUntil: at + HOLD_MS,
      activeAgent: { agentName: "claude-code", slot: 1 },
    });
    state = controlReducer(state, { type: "set-mode", serial: "SERIAL1", mode: "shared", at });
    const device = controlFor(state, "SERIAL1");
    expect(device.heldByUser).toBe(false);
    expect(device.activeAgent).toBeUndefined();
  });

  it("keeps the other devices untouched", () => {
    let state = controlReducer(EMPTY_CONTROL_STATE, { type: "set-mode", serial: "SERIAL1", mode: "you", at });
    state = controlReducer(state, { type: "user-input", serial: "SERIAL2", at });
    expect(controlFor(state, "SERIAL1").mode).toBe("you");
    expect(controlFor(state, "SERIAL2").mode).toBe("shared");
    expect(controlFor(state, "SERIAL2").heldByUser).toBe(true);
  });
});

describe("control schemas", () => {
  it("accepts valid set requests and rejects malformed ones", () => {
    expect(controlSetRequestSchema.safeParse({ serial: "192.168.1.20:5555", mode: "you" }).success).toBe(true);
    expect(controlSetRequestSchema.safeParse({ serial: "SERIAL1", mode: "shared" }).success).toBe(true);
    expect(controlSetRequestSchema.safeParse({ serial: "SERIAL1", mode: "agents" }).success).toBe(true);
    for (const bad of [
      { serial: "", mode: "shared" },
      { serial: "bad serial", mode: "shared" },
      { serial: "SERIAL1", mode: "user" },
      { serial: "SERIAL1" },
      { serial: "SERIAL1", mode: "shared", extra: true },
    ]) {
      expect(controlSetRequestSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("validates state snapshots and merges remote modes while keeping local holds", () => {
    const local = withDevice(EMPTY_CONTROL_STATE, {
      serial: "SERIAL1",
      mode: "shared",
      heldByUser: true,
      heldUntil: at + HOLD_MS,
    });
    const remote: ControlState = {
      devices: [{ serial: "SERIAL1", mode: "shared", heldByUser: false, heldUntil: 0 }],
    };
    expect(controlStateSchema.safeParse(local).success).toBe(true);
    const merged = mergeControlState(local, remote);
    expect(controlFor(merged, "SERIAL1").heldByUser).toBe(true);
    expect(controlFor(merged, "SERIAL1").heldUntil).toBe(at + HOLD_MS);

    const changed = mergeControlState(local, {
      devices: [{ serial: "SERIAL1", mode: "you", heldByUser: true, heldUntil: 0 }],
    });
    expect(controlFor(changed, "SERIAL1").mode).toBe("you");

    const otherHold = controlReducer(
      { devices: [local.devices[0] as DeviceControl] },
      { type: "user-input", serial: "SERIAL2", at },
    );
    const mergedOther = mergeControlState(otherHold, remote);
    expect(controlFor(mergedOther, "SERIAL1").heldByUser).toBe(true);
    expect(controlFor(mergedOther, "SERIAL2").heldByUser).toBe(true);
  });
});
