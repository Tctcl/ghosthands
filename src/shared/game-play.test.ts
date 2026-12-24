import { describe, expect, it } from "vitest";
import { planGameMoves } from "./game-play.js";
import { gameProfileSchema } from "./games.js";

const key = [{ type: "key", code: "Space" }];
const profile = gameProfileSchema.parse({
  package: "com.example.game",
  name: "Example",
  orientation: "landscape",
  controls: [
    { id: "jump", label: "Jump", kind: "tap", position: { x: 0.9, y: 0.8 }, bindings: key },
    { id: "fire", label: "Fire", kind: "repeat_tap", position: { x: 0.8, y: 0.5 }, intervalMs: 100, bindings: key },
    { id: "dash", label: "Dash", kind: "swipe", position: { x: 0.2, y: 0.5 }, to: { x: 0.4, y: 0.5 }, durationMs: 160, bindings: key },
    { id: "stick", label: "Left stick", kind: "joystick", position: { x: 0.2, y: 0.8 }, radius: 0.1, bindings: [{ type: "key", code: "KeyW", direction: "up" }] },
    { id: "look", label: "Look", kind: "mouse_look", position: { x: 0.7, y: 0.5 }, maxRadius: 0.2, bindings: key },
  ],
});
const video = { width: 1000, height: 500 };

describe("planGameMoves", () => {
  it("holds the stick with one finger while another jumps", () => {
    const plan = planGameMoves(
      profile,
      [
        { control: "left stick", direction: "up", holdMs: 1000 },
        { control: "Jump", startMs: 400 },
      ],
      video,
    );
    const stick = plan.touches.filter((touch) => touch.move === 0);
    const jump = plan.touches.filter((touch) => touch.move === 1);
    expect(stick[0]).toMatchObject({ at: 0, action: "down", x: 200, y: 400 });
    expect(stick.at(-1)).toMatchObject({ at: 1000, action: "up", x: 200, y: 350 });
    expect(jump).toEqual([
      { at: 400, action: "down", x: 900, y: 400, move: 1, finger: 1 },
      { at: 460, action: "up", x: 900, y: 400, move: 1, finger: 1 },
    ]);
    expect(plan.touches.map((touch) => touch.at)).toEqual(plan.touches.map((touch) => touch.at).toSorted((a, b) => a - b));
    expect(plan.cursors.map((cursor) => cursor.label)).toEqual(["Left stick", "Jump"]);
    expect(plan.durationMs).toBe(1000);
  });

  it("lifts every finger it puts down", () => {
    const plan = planGameMoves(
      profile,
      [
        { control: "Fire", holdMs: 350 },
        { control: "dash" },
        { control: "Look", direction: { x: 1, y: 0 } },
        { control: "stick", direction: "down_left" },
      ],
      video,
    );
    const down = new Set<number>();
    const wrong = plan.touches.filter((touch) => {
      const wasDown = down.has(touch.finger);
      if (touch.action === "down") down.add(touch.finger);
      if (touch.action === "up") down.delete(touch.finger);
      return wasDown === (touch.action === "down");
    });
    expect(wrong).toEqual([]);
    expect(down.size).toBe(0);
    expect(plan.touches.filter((touch) => touch.move === 0 && touch.action === "down")).toHaveLength(4);
    expect(plan.touches.findLast((touch) => touch.move === 2)).toMatchObject({ x: 800, y: 250 });
  });

  it("says what to change", () => {
    expect(() => planGameMoves(profile, [{ control: "Kick" }], video)).toThrow(/It has: Jump, Fire/);
    expect(() => planGameMoves(profile, [{ control: "Left stick" }], video)).toThrow(/Give a direction/);
    expect(() => planGameMoves(profile, [{ control: "Jump", direction: "up" }], video)).toThrow(/has no direction/);
    expect(() => planGameMoves(profile, [{ control: "Jump" }], { width: 500, height: 1000 })).toThrow(/landscape/);
    expect(() => planGameMoves(profile, [{ control: "Jump", startMs: 29_990 }], video)).toThrow(/30 seconds/);
    expect(() => planGameMoves(profile, Array.from({ length: 6 }, () => ({ control: "Jump", holdMs: 100 })), video)).toThrow(
      /Only 5/,
    );
  });
});
