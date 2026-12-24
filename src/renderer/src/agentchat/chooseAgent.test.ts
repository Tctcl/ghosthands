import { describe, expect, it } from "vitest";
import type { AcpAgentId, AcpAgentInfo } from "../../../shared/acp.js";
import { chatAgentFor } from "./chooseAgent";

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
