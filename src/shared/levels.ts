/** What an agent asks about first: each is hard or impossible to take back. */
export const RISKY_KINDS = ["buy", "delete_account", "erase", "delete_many", "security", "post", "message"] as const;

export type RiskyKind = (typeof RISKY_KINDS)[number];

/**
 * How much an agent may do without a question.
 * - ask: once per device or website and use, and before each step on the list above.
 * - yolo_light: only before each step on the list. When nobody answers, that step is skipped.
 * - yolo: never.
 */
export const AGENT_LEVELS = ["ask", "yolo_light", "yolo"] as const;

export type AgentLevel = (typeof AGENT_LEVELS)[number];

export interface AgentPolicy {
  readonly level: AgentLevel;
  /** What the user took off the list. New entries on the list ask until then. */
  readonly unasked: readonly RiskyKind[];
}

export const DEFAULT_POLICY: AgentPolicy = { level: "ask", unasked: [] };

/** A level belongs to a token, because an agent can choose its name, but not its token. */
export interface AgentLevelsState {
  /** For every agent without a token of its own. */
  readonly shared: AgentPolicy;
  readonly named: readonly (AgentPolicy & { readonly name: string })[];
  /** The user has read once what YOLO can't promise. */
  readonly yoloExplained: boolean;
  /** Agents in YOLO may use helpers they wrote without the user allowing each version. Off by default. */
  readonly helpersInYolo: boolean;
}

export const LEVEL_LABELS: Readonly<Record<AgentLevel, string>> = { ask: "Ask", yolo_light: "YOLO light", yolo: "YOLO" };

/** The policy of a named token, or of the shared one. */
export function policyFor(state: AgentLevelsState | undefined, name: string | null): AgentPolicy {
  if (state === undefined) return DEFAULT_POLICY;
  return name === null ? state.shared : (state.named.find((entry) => entry.name === name) ?? DEFAULT_POLICY);
}
