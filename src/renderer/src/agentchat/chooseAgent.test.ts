import { describe, expect, it } from "vitest";
import type { AcpAgentId, AcpAgentInfo } from "../../../shared/acp.js";
import { agentAvailability, agentBlockedTitle, agentInstallLabel, agentStatusLabel, chatAgentFor } from "./chooseAgent";

function agent(id: AcpAgentId, installed: boolean, supported = true): AcpAgentInfo {
  return { id, name: id, installed, supported, command: id, args: [], installHelpUrl: "https://example.com" };
}

describe("chatAgentFor", () => {
  it("uses OpenCode or the first installed agent when nobody chose one", () => {
    expect(chatAgentFor([agent("gemini", true), agent("opencode", true)], null)?.id).toBe("opencode");
    expect(chatAgentFor([agent("opencode", false), agent("codex", true, false), agent("gemini", true)], null)?.id).toBe("gemini");
    expect(chatAgentFor([agent("opencode", false)], null)).toBeUndefined();
  });

  it("keeps the chosen agent, even when it is gone", () => {
    expect(chatAgentFor([agent("opencode", true), agent("gemini", false)], "gemini")).toMatchObject({
      id: "gemini",
      installed: false,
    });
  });
});

describe("agent status wording", () => {
  it("tells an installed agent from one missing only its ACP add-on", () => {
    expect(agentStatusLabel(agent("opencode", true))).toBe("installed");
    expect(agentStatusLabel(agent("codex", true, false))).toBe("can't be started");
    expect(agentStatusLabel(agent("gemini", false))).toBe("not installed");
    const missingAddon: AcpAgentInfo = { ...agent("claude-code", false), addonMissing: true };
    expect(agentAvailability(missingAddon)).toBe("addon-missing");
    expect(agentStatusLabel(missingAddon)).toBe("add-on missing");
    expect(agentInstallLabel(missingAddon)).toBe("How to install the add-on");
    expect(agentInstallLabel(agent("gemini", false))).toBe("How to install");
  });

  it("says in the empty chat why the chosen agent can't answer", () => {
    expect(agentBlockedTitle(undefined)).toBe("No agent is installed yet");
    expect(agentBlockedTitle({ ...agent("claude-code", false), name: "Claude Code", addonMissing: true })).toBe(
      "Claude Code needs its add-on",
    );
    expect(agentBlockedTitle({ ...agent("codex", true, false), name: "Codex" })).toBe("Codex can't be started");
    expect(agentBlockedTitle({ ...agent("gemini", false), name: "Gemini CLI" })).toBe("Gemini CLI is not installed");
  });
});
