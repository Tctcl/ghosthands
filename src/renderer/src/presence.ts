import type { ActivityEntry } from "../../shared/agents.js";

/** How long an agent counts as present on a device after its last action. */
export const PRESENCE_MS = 2 * 60_000;

/** Agents that acted on a device recently, newest first, one entry per agent. */
export function presenceOn(serial: string, activity: readonly ActivityEntry[], now: number): ActivityEntry[] {
  const seen = new Set<string>();
  const present: ActivityEntry[] = [];
  for (const entry of activity) {
    if (entry.serial !== serial || seen.has(entry.agentName)) continue;
    if (now - Date.parse(entry.time) > PRESENCE_MS) continue;
    seen.add(entry.agentName);
    present.push(entry);
  }
  return present;
}
