/** What agents exchange with Ghosthands, in model tokens. Every model counts differently, so these are estimates. */

/** About four characters make a token in English text. */
export function textTokens(characters: number): number {
  return Math.ceil(characters / 4);
}

/** Pictures cost by size. This is the rule Anthropic gives for Claude; other models differ. */
export function pictureTokens(width: number, height: number): number {
  return Math.ceil((width * height) / 750);
}

export interface AgentUsage {
  readonly calls: number;
  /** Estimated tokens Ghosthands sent to the agent and got from it. The agent's own thinking isn't in it. */
  readonly tokens: number;
}

/** Such as "42 calls, about 3,100 tokens". */
export function usageText({ calls, tokens }: AgentUsage): string {
  const rounded = tokens < 1000 ? Math.round(tokens / 10) * 10 : Math.round(tokens / 100) * 100;
  return `${calls} ${calls === 1 ? "call" : "calls"}, about ${rounded.toLocaleString("en-GB")} tokens`;
}
