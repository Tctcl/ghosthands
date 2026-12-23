import type { AgentControl, ConnectedAgent, AgentPermissionScope } from "../../../shared/agents.js";

/** Nicknames from the base name down to the exact nickname, for `-2`, `-3` suffixes. */
export function controlCandidates(nickname: string): string[] {
  const names: string[] = [nickname];
  let current = nickname;
  for (;;) {
    const match = /^(.*?)-(\d+)$/.exec(current);
    if (match === null) break;
    const base = match[1];
    const digits = match[2];
    if (base === undefined || digits === undefined || base === "") break;
    const suffix = Number.parseInt(digits, 10);
    if (!Number.isInteger(suffix) || suffix < 2 || String(suffix) !== digits) break;
    names.unshift(base);
    current = base;
  }
  return names;
}

/** Stored controls for paused or limited agents that are not connected now. */
export function inactiveAgentControls(
  controls: readonly AgentControl[],
  connected: readonly ConnectedAgent[],
): AgentControl[] {
  const activeNames = new Set<string>();
  for (const agent of connected) {
    for (const candidate of controlCandidates(agent.nickname)) activeNames.add(candidate);
  }
  return controls.filter(
    (control) => (control.paused || control.phones !== null) && !activeNames.has(control.nickname),
  );
}

export function permissionScopeLabel(scope: AgentPermissionScope): string {
  switch (scope) {
    case "session":
      return "Until I quit";
    case "always":
      return "Always";
    case "denied":
      return "Denied";
  }
}
