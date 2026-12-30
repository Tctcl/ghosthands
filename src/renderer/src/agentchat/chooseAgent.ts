import type { AcpAgentId, AcpAgentInfo } from "../../../shared/acp.js";

type AgentState = Pick<AcpAgentInfo, "installed" | "supported" | "addonMissing">;

export function isUsable(agent: AgentState): boolean {
  return agent.installed && agent.supported !== false;
}

/** How an agent looks in settings, onboarding and the sidebar. */
export type AgentAvailability = "installed" | "addon-missing" | "unsupported" | "not-installed";

export function agentAvailability(agent: AgentState): AgentAvailability {
  if (!agent.installed) return agent.addonMissing === true ? "addon-missing" : "not-installed";
  return agent.supported === false ? "unsupported" : "installed";
}

export function agentStatusLabel(agent: AgentState): string {
  switch (agentAvailability(agent)) {
    case "installed":
      return "installed";
    case "addon-missing":
      return "add-on missing";
    case "unsupported":
      return "can't be started";
    case "not-installed":
      return "not installed";
  }
}

/** The install link text for an agent that can't be used right now. */
export function agentInstallLabel(agent: Pick<AcpAgentInfo, "addonMissing">): string {
  return agent.addonMissing === true ? "How to install the add-on" : "How to install";
}

/** The heading shown in the empty sidebar when the chosen agent can't be used. */
export function agentBlockedTitle(agent: (AgentState & Pick<AcpAgentInfo, "name">) | undefined): string {
  if (agent === undefined) return "No agent is installed yet";
  switch (agentAvailability(agent)) {
    case "addon-missing":
      return `${agent.name} needs its add-on`;
    case "unsupported":
      return `${agent.name} can't be started`;
    case "not-installed":
      return `${agent.name} is not installed`;
    case "installed":
      return `${agent.name} is not available`;
  }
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
