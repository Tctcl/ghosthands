import { describe, expect, it } from "vitest";
import { RendererGonePolicy } from "./renderer-gone.js";

describe("RendererGonePolicy", () => {
  it("ignores clean exits", () => {
    const policy = new RendererGonePolicy(60_000, () => 1000);
    expect(policy.decide({ reason: "clean-exit", exitCode: 0 })).toEqual({
      clean: true,
      pauseAgents: false,
      reload: false,
      dialog: false,
    });
  });

  it("pauses agents and reloads once, then shows the dialog on a second crash within a minute", () => {
    let now = 1000;
    const policy = new RendererGonePolicy(60_000, () => now);
    expect(policy.decide({ reason: "crashed", exitCode: 1 })).toEqual({
      clean: false,
      pauseAgents: true,
      reload: true,
      dialog: false,
    });
    now = 2000;
    expect(policy.decide({ reason: "oom", exitCode: 137 })).toEqual({
      clean: false,
      pauseAgents: true,
      reload: false,
      dialog: true,
    });
  });

  it("reloads again when the next crash is more than a minute later", () => {
    let now = 1000;
    const policy = new RendererGonePolicy(60_000, () => now);
    expect(policy.decide({ reason: "crashed", exitCode: 1 }).reload).toBe(true);
    now = 61_001;
    expect(policy.decide({ reason: "crashed", exitCode: 1 }).reload).toBe(true);
    now = 61_500;
    expect(policy.decide({ reason: "crashed", exitCode: 1 }).dialog).toBe(true);
  });
});
