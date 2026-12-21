import { describe, expect, it } from "vitest";
import { ControlManager, USER_INPUT_HOLD_MS } from "./control.js";

describe("ControlManager", () => {
  it("defaults to shared and changes mode per device", () => {
    let now = 1_000;
    const control = new ControlManager(() => undefined, () => now);
    expect(control.device("SERIAL1")).toEqual({
      serial: "SERIAL1",
      mode: "shared",
      heldByUser: false,
      heldUntil: 0,
    });
    expect(control.setModeFor("SERIAL1", "you").devices).toContainEqual({
      serial: "SERIAL1",
      mode: "you",
      heldByUser: true,
      heldUntil: 0,
    });
    expect(control.setModeFor("SERIAL2", "agents").devices).toContainEqual({
      serial: "SERIAL2",
      mode: "agents",
      heldByUser: false,
      heldUntil: 0,
    });
    expect(control.device("SERIAL1")).toMatchObject({ mode: "you", heldByUser: true });
    expect(control.device("SERIAL2")).toMatchObject({ mode: "agents", heldByUser: false });
    expect(control.setModeFor("SERIAL1", "shared").devices).toContainEqual({
      serial: "SERIAL1",
      mode: "shared",
      heldByUser: false,
      heldUntil: 0,
    });
  });

  it("holds agents for two seconds after the user's last input", () => {
    let now = 1_000;
    const control = new ControlManager(() => undefined, () => now);
    control.noteUserInput("SERIAL1");
    expect(control.holding("SERIAL1")).toBe(true);
    expect(control.heldReason("SERIAL1")).toBe("user-input");
    now += USER_INPUT_HOLD_MS - 1;
    expect(control.holding("SERIAL1")).toBe(true);
    // Another input extends the hold from the new time.
    control.noteUserInput("SERIAL1");
    now += USER_INPUT_HOLD_MS - 1;
    expect(control.holding("SERIAL1")).toBe(true);
    now += 1;
    expect(control.holding("SERIAL1")).toBe(false);
    expect(control.device("SERIAL1")).toMatchObject({ mode: "shared", heldByUser: false, heldUntil: 0 });
  });

  it("keeps a device held in user-only mode regardless of time", () => {
    let now = 1_000;
    const control = new ControlManager(() => undefined, () => now);
    control.setModeFor("SERIAL1", "you");
    now += 60_000;
    expect(control.holding("SERIAL1")).toBe(true);
    expect(control.heldReason("SERIAL1")).toBe("user-only");
    control.setModeFor("SERIAL1", "agents");
    expect(control.holding("SERIAL1")).toBe(false);
    expect(control.device("SERIAL2").mode).toBe("shared");
  });
});
