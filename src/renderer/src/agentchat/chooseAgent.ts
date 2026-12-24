import type { AcpAgentId, AcpAgentInfo } from "../../../shared/acp.js";

export function isUsable(agent: AcpAgentInfo): boolean {
  return agent.installed && agent.supported !== false;
}

/**
 * The agent that answers in the sidebar. A chosen agent is never swapped for another one: it comes back even
 * when it isn't installed any more, so the sidebar can say so. Without a choice it is OpenCode, or the first installed.
 */
export function chatAgentFor(agents: readonly AcpAgentInfo[], chosen: AcpAgentId | null): AcpAgentInfo | undefined {
  if (chosen !== null) return agents.find((agent) => agent.id === chosen);
  const usable = agents.filter(isUsable);
  return usable.find((agent) => agent.id === "opencode") ?? usable[0];
}
