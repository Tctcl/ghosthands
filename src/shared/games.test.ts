import { describe, expect, it } from "vitest";
import {
  accumulateMouseLook,
  activationActive,
  formatGameBinding,
  gameControlSchema,
  gameKeyLabel,
  gameProfileSchema,
  gameTouchBatchSchema,
  gameTouchSchema,
  joystickTouchPoint,
  joystickVectorFromBindings,
  mouseLookPoint,
  nextGameControlId,
  parseGameProfileJson,
  serializeGameProfile,
  swipePoint,
  type GameControl,
  type GameProfile,
} from "./games.js";

const point = (x: number, y: number) => ({ x, y });

function sampleProfile(): GameProfile {
  return gameProfileSchema.parse({
    schemaVersion: 1,
    package: "com.example.game",
    name: "Example game",
    controls: [
      {
        id: "move",
        label: "Move",
        kind: "joystick",
        position: point(0.2, 0.75),
        radius: 0.12,
        deadZone: 0.12,
        bindings: [
          { type: "key", code: "KeyW", direction: "up" },
          { type: "key", code: "KeyA", direction: "left" },
          { type: "gamepad_axis", index: 0, role: "x", invert: false },
        ],
      },
      {
        id: "jump",
        label: "Jump",
        kind: "tap",
        position: point(0.8, 0.75),
        bindings: [{ type: "key", code: "Space" }],
      },
      {
        id: "dash",
        label: "Dash",
        kind: "swipe",
        position: point(0.6, 0.8),
        to: point(0.6, 0.6),
        durationMs: 200,
        bindings: [{ type: "gamepad_button", index: 0 }],
      },
      {
        id: "look",
        label: "Look",
        kind: "mouse_look",
        position: point(0.5, 0.5),
        sensitivity: 1.5,
        maxRadius: 0.2,
        bindings: [{ type: "key", code: "KeyM" }],
      },
      {
        id: "shoot",
        label: "Shoot",
        kind: "repeat_tap",
        position: point(0.85, 0.4),
        intervalMs: 100,
        bindings: [{ type: "gamepad_axis", index: 5, direction: "positive" }],
      },
    ],
  });
}

describe("game profile schema", () => {
  it("accepts a profile with every kind of control", () => {
    const profile = sampleProfile();
    expect(profile.controls.map((control) => control.kind)).toEqual([
      "joystick",
      "tap",
      "swipe",
      "mouse_look",
      "repeat_tap",
    ]);
    expect(profile.schemaVersion).toBe(1);
  });

  it("stores an optional preferred orientation and round-trips it", () => {
    const withOrientation = gameProfileSchema.parse({
      ...sampleProfile(),
      orientation: "landscape",
    });
    expect(withOrientation.orientation).toBe("landscape");
    expect(parseGameProfileJson(serializeGameProfile(withOrientation)).orientation).toBe("landscape");
    const withoutOrientation = gameProfileSchema.parse({
      package: "com.example.game",
      name: "No preference",
      controls: [],
    });
    expect(withoutOrientation.orientation).toBeUndefined();
    expect(
      gameProfileSchema.safeParse({
        package: "com.example.game",
        name: "Bad orientation",
        orientation: "sideways",
        controls: [],
      }).success,
    ).toBe(false);
  });

  it("fills in default durations and tuning values", () => {
    const swipe = gameControlSchema.parse({
      id: "s",
      label: "Swipe",
      kind: "swipe",
      position: point(0.5, 0.5),
      to: point(0.5, 0.3),
      bindings: [{ type: "key", code: "KeyQ" }],
    });
    expect(swipe.kind === "swipe" ? swipe.durationMs : 0).toBe(300);
  });

  it("rejects bad packages, points, bindings and duplicate ids", () => {
    expect(gameProfileSchema.safeParse({ package: "not a package", name: "x", controls: [] }).success).toBe(false);
    expect(
      gameControlSchema.safeParse({
        id: "t",
        label: "Tap",
        kind: "tap",
        position: point(1.2, 0.5),
        bindings: [{ type: "key", code: "Space" }],
      }).success,
    ).toBe(false);
    expect(
      gameControlSchema.safeParse({
        id: "t",
        label: "Tap",
        kind: "tap",
        position: point(0.5, 0.5),
        bindings: [],
      }).success,
    ).toBe(false);
    expect(
      gameControlSchema.safeParse({
        id: "t",
        label: "Tap",
        kind: "tap",
        position: point(0.5, 0.5),
        bindings: [{ type: "gamepad_button", index: 32 }],
      }).success,
    ).toBe(false);
    const duplicate = gameProfileSchema.safeParse({
      package: "com.example.game",
      name: "Duplicate",
      controls: [
        { id: "same", label: "A", kind: "tap", position: point(0.5, 0.5), bindings: [{ type: "key", code: "KeyA" }] },
        { id: "same", label: "B", kind: "tap", position: point(0.5, 0.5), bindings: [{ type: "key", code: "KeyB" }] },
      ],
    });
    expect(duplicate.success).toBe(false);
  });

  it("parses and serializes JSON profiles with helpful errors", () => {
    const profile = sampleProfile();
    expect(parseGameProfileJson(serializeGameProfile(profile))).toEqual(profile);
    expect(() => parseGameProfileJson("{ nope")).toThrow(/not valid JSON/);
    expect(() => parseGameProfileJson("{}")).toThrow(/not a game profile/);
    expect(serializeGameProfile(profile).endsWith("\n")).toBe(true);
  });
});

describe("game touch batch schema", () => {
  it("accepts batched multi-touch events and rejects bad pointer ids", () => {
    const batch = [
      { action: "down", x: 100, y: 200, pointerId: 0 },
      { action: "down", x: 300, y: 400, pointerId: 1 },
    ];
    expect(gameTouchBatchSchema.safeParse(batch).success).toBe(true);
    expect(gameTouchSchema.safeParse({ action: "move", x: 100, y: 200, pointerId: 10 }).success).toBe(false);
    const tooMany = Array.from({ length: 65 }, () => ({ action: "down", x: 10, y: 20, pointerId: 0 }));
    expect(gameTouchBatchSchema.safeParse(tooMany).success).toBe(false);
    expect(gameTouchBatchSchema.safeParse("down").success).toBe(false);
  });
});

describe("joystick mapping", () => {
  it("builds and normalizes a vector from WASD keys", () => {
    const bindings = [
      { type: "key" as const, code: "KeyW", direction: "up" as const },
      { type: "key" as const, code: "KeyD", direction: "right" as const },
    ];
    const vector = joystickVectorFromBindings(bindings, new Set(["KeyW", "KeyD"]));
    expect(vector.x).toBeCloseTo(Math.SQRT1_2);
    expect(vector.y).toBeCloseTo(-Math.SQRT1_2);
  });

  it("reads gamepad axes and buttons", () => {
    const bindings = [
      { type: "gamepad_axis" as const, index: 0, role: "x" as const, invert: false },
      { type: "gamepad_axis" as const, index: 1, role: "y" as const, invert: false },
      { type: "gamepad_button" as const, index: 14, direction: "left" as const },
    ];
    const gamepad = {
      axes: [0.5, -0.25],
      buttons: Array.from({ length: 15 }, () => ({ pressed: false, value: 0 })),
    };
    const vector = joystickVectorFromBindings(bindings, new Set(), gamepad);
    expect(vector).toEqual({ x: 0.5, y: -0.25 });
  });

  it("maps a vector to a point inside the joystick circle with a dead zone", () => {
    const video = { width: 1000, height: 2000 };
    const center = point(0.5, 0.5);
    expect(joystickTouchPoint(center, 0.1, { x: 1, y: 0 }, video)).toEqual({ x: 600, y: 1000 });
    expect(joystickTouchPoint(center, 0.1, { x: 4, y: 0 }, video)).toEqual({ x: 600, y: 1000 });
    expect(joystickTouchPoint(center, 0.1, { x: 0.05, y: 0 }, video, 0.1)).toEqual({ x: 500, y: 1000 });
    expect(joystickTouchPoint(center, 0.1, { x: 0.55, y: 0 }, video, 0.1)).toEqual({ x: 550, y: 1000 });
    expect(joystickTouchPoint(point(0.98, 0.5), 0.2, { x: 1, y: 0 }, video)).toEqual({ x: 999, y: 1000 });
  });

  it("detects activation from keys, buttons and axes", () => {
    const gamepad = { axes: [0, -0.9], buttons: [{ pressed: true, value: 1 }] };
    expect(activationActive([{ type: "key", code: "KeyJ" }], new Set(["KeyJ"]))).toBe(true);
    expect(activationActive([{ type: "key", code: "KeyJ" }], new Set())).toBe(false);
    expect(activationActive([{ type: "gamepad_button", index: 0 }], new Set(), gamepad)).toBe(true);
    expect(activationActive([{ type: "gamepad_axis", index: 1, direction: "negative" }], new Set(), gamepad)).toBe(true);
    expect(activationActive([{ type: "gamepad_axis", index: 1, direction: "positive" }], new Set(), gamepad)).toBe(false);
  });
});

describe("mouse look accumulation", () => {
  it("adds relative moves scaled by sensitivity", () => {
    const first = accumulateMouseLook({ offsetX: 0, offsetY: 0 }, { dx: 10, dy: -5 }, { sensitivity: 2, maxRadius: 100 });
    expect(first.recentered).toBe(false);
    expect(first.state).toEqual({ offsetX: 20, offsetY: -10 });
    const second = accumulateMouseLook(first.state, { dx: 5, dy: 5 }, { sensitivity: 2, maxRadius: 100 });
    expect(second.state).toEqual({ offsetX: 30, offsetY: 0 });
  });

  it("re-centres when the drag would pass the max radius", () => {
    const step = accumulateMouseLook({ offsetX: 80, offsetY: 0 }, { dx: 25, dy: 0 }, { sensitivity: 1, maxRadius: 100 });
    expect(step.recentered).toBe(true);
    expect(step.state).toEqual({ offsetX: 0, offsetY: 0 });
  });

  it("maps the offset from the anchor to video pixels and clamps", () => {
    const video = { width: 1080, height: 2400 };
    expect(mouseLookPoint(point(0.5, 0.5), { offsetX: 40, offsetY: -80 }, video)).toEqual({ x: 580, y: 1120 });
    expect(mouseLookPoint(point(0.99, 0.01), { offsetX: 1000, offsetY: -1000 }, video)).toEqual({ x: 1079, y: 0 });
  });
});

describe("swipe mapping and labels", () => {
  it("interpolates a swipe between two points", () => {
    const video = { width: 1000, height: 2000 };
    expect(swipePoint(point(0.1, 0.9), point(0.9, 0.1), 0, video)).toEqual({ x: 100, y: 1800 });
    expect(swipePoint(point(0.1, 0.9), point(0.9, 0.1), 0.5, video)).toEqual({ x: 500, y: 1000 });
    expect(swipePoint(point(0.1, 0.9), point(0.9, 0.1), 2, video)).toEqual({ x: 900, y: 200 });
  });

  it("formats key and gamepad bindings", () => {
    expect(gameKeyLabel("KeyW")).toBe("W");
    expect(gameKeyLabel("Digit1")).toBe("1");
    expect(gameKeyLabel("ArrowUp")).toBe("Up");
    expect(formatGameBinding({ type: "key", code: "Space" })).toBe("Space");
    expect(formatGameBinding({ type: "key", code: "KeyW", direction: "up" })).toBe("W (up)");
    expect(formatGameBinding({ type: "gamepad_button", index: 2 })).toBe("Gamepad button 2");
    expect(formatGameBinding({ type: "gamepad_axis", index: 0, role: "x", invert: false })).toBe(
      "Gamepad axis 0 (X)",
    );
    expect(formatGameBinding({ type: "gamepad_axis", index: 1, direction: "negative" })).toBe("Gamepad axis 1 -");
  });

  it("picks a free control id", () => {
    const controls: GameControl[] = [];
    expect(nextGameControlId(controls, "tap")).toBe("tap-1");
    const profile = sampleProfile();
    expect(nextGameControlId(profile.controls, "tap")).toBe("tap-1");
    expect(nextGameControlId(profile.controls, "joystick")).toBe("joystick-1");
  });
});
