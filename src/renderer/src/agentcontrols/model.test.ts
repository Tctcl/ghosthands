import { describe, expect, it } from "vitest";
import type { AgentControl, ConnectedAgent } from "../../../shared/agents.js";
import { controlCandidates, inactiveAgentControls, permissionScopeLabel } from "./model";

describe("agent control helpers", () => {
  it("finds base candidates for suffixed duplicate nicknames", () => {
    expect(controlCandidates("claude-code")).toEqual(["claude-code"]);
    expect(controlCandidates("claude-code-2")).toEqual(["claude-code", "claude-code-2"]);
    expect(controlCandidates("claude-code-2-3")).toEqual(["claude-code", "claude-code-2", "claude-code-2-3"]);
  });

  it("lists stored controls that are not active on a connected agent", () => {
    const controls: AgentControl[] = [
      { nickname: "claude-code", paused: true, phones: null },
      { nickname: "nightly-check", paused: false, phones: ["SERIAL1"] },
      { nickname: "codex", paused: false, phones: null },
    ];
    const connected: ConnectedAgent[] = [{ nickname: "claude-code-2", slot: 1 }];
    expect(inactiveAgentControls(controls, connected)).toEqual([
      { nickname: "nightly-check", paused: false, phones: ["SERIAL1"] },
    ]);
    expect(inactiveAgentControls(controls, [])).toEqual([
      { nickname: "claude-code", paused: true, phones: null },
      { nickname: "nightly-check", paused: false, phones: ["SERIAL1"] },
    ]);
  });

  it("labels permission answers plainly", () => {
    expect(permissionScopeLabel("session")).toBe("Until I quit");
    expect(permissionScopeLabel("always")).toBe("Always");
    expect(permissionScopeLabel("denied")).toBe("Denied");
  });
});
