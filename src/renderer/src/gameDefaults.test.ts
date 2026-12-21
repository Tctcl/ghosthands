import { describe, expect, it } from "vitest";
import { GAME_CONTROL_KINDS, gameControlSchema, type GameControl } from "../../shared/games.js";
import { createDefaultControl } from "./gameDefaults";

describe("createDefaultControl", () => {
  it("creates schema-valid controls for every kind", () => {
    let controls: GameControl[] = [];
    for (const kind of GAME_CONTROL_KINDS) {
      const control = createDefaultControl(kind, controls);
      expect(gameControlSchema.safeParse(control).success).toBe(true);
      controls = [...controls, control];
    }
    expect(new Set(controls.map((control) => control.id)).size).toBe(GAME_CONTROL_KINDS.length);
  });

  it("gives the joystick WASD, both stick axes and gamepad support", () => {
    const joystick = createDefaultControl("joystick", []);
    expect(joystick.kind).toBe("joystick");
    if (joystick.kind !== "joystick") return;
    expect(joystick.bindings.map((binding) => (binding.type === "key" ? binding.code : binding.type))).toEqual([
      "KeyW",
      "KeyA",
      "KeyS",
      "KeyD",
      "gamepad_axis",
      "gamepad_axis",
    ]);
  });

  it("uses the arrow keys when WASD is already bound", () => {
    const first = createDefaultControl("joystick", []);
    const second = createDefaultControl("joystick", [first]);
    expect(second.kind).toBe("joystick");
    if (second.kind !== "joystick") return;
    expect(second.bindings[0]).toEqual({ type: "key", code: "ArrowUp", direction: "up" });
  });
});
