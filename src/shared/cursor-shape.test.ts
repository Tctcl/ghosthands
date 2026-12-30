import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AGENT_COLORS, CURSOR_FACE_SHAPES, CURSOR_HAT_SHAPES, GHOST_SHAPES, ON_AGENT_COLOR } from "./cursor-shape.js";
import { CURSOR_FACES, CURSOR_HATS } from "./cursors.js";

describe("cursor shape tokens", () => {
  it("matches --agent-1 to --agent-6 and --on-agent in the dark theme", () => {
    const css = readFileSync(new URL("../renderer/src/styles/tokens.css", import.meta.url), "utf8");
    const dark = /:root,\s*\[data-theme="dark"\][^{]*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    const tokens = new Map<string, string>();
    for (const match of dark.matchAll(/(--agent-\d|--on-agent):\s*(#[0-9a-fA-F]{6})/g)) {
      if (match[1] !== undefined && match[2] !== undefined) tokens.set(match[1], match[2].toLowerCase());
    }
    expect(AGENT_COLORS).toEqual([1, 2, 3, 4, 5, 6].map((slot) => tokens.get(`--agent-${slot}`)));
    expect(ON_AGENT_COLOR).toBe(tokens.get("--on-agent"));
  });

  it("has a face and a hat for every name", () => {
    expect(Object.keys(CURSOR_FACE_SHAPES)).toEqual([...CURSOR_FACES]);
    expect(Object.keys(CURSOR_HAT_SHAPES)).toEqual([...CURSOR_HATS]);
    expect(GHOST_SHAPES.length).toBeGreaterThan(0);
    expect(CURSOR_HAT_SHAPES.none).toEqual([]);
  });
});
