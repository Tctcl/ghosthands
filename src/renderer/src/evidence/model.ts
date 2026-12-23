import type { ActivityEntry } from "../../../shared/agents.js";
import { actorOf } from "../timeline";

export interface PictureNavigation {
  readonly previous?: ActivityEntry;
  readonly next?: ActivityEntry;
  /** One-based position of the open picture among that agent's pictures. */
  readonly position: number;
  readonly total: number;
}

/** Pictures kept for the same agent or script, from oldest to newest. */
export function picturesForAgent(activity: readonly ActivityEntry[], current: ActivityEntry): ActivityEntry[] {
  const actor = actorOf(current);
  return activity
    .filter(
      (entry) =>
        entry.id !== undefined &&
        entry.hasPicture === true &&
        entry.agentName === current.agentName &&
        actorOf(entry) === actor,
    )
    .toSorted((a, b) => {
      const timeA = Date.parse(a.time);
      const timeB = Date.parse(b.time);
      if (Number.isNaN(timeA) || Number.isNaN(timeB)) return 0;
      return timeA - timeB;
    });
}

/** Previous and next pictures for one agent or script, in time order. */
export function pictureNavigation(activity: readonly ActivityEntry[], current: ActivityEntry): PictureNavigation {
  const rows = picturesForAgent(activity, current);
  const index = rows.findIndex((entry) => entry.id === current.id);
  if (index === -1) return { position: 0, total: rows.length };
  const previous = index > 0 ? rows[index - 1] : undefined;
  const next = index < rows.length - 1 ? rows[index + 1] : undefined;
  return {
    ...(previous === undefined ? {} : { previous }),
    ...(next === undefined ? {} : { next }),
    position: index + 1,
    total: rows.length,
  };
}

export function formatEvidenceTime(time: string): string {
  const date = new Date(time);
  if (Number.isNaN(date.getTime())) return time;
  return date.toLocaleString([], { dateStyle: "medium", timeStyle: "medium" });
}
