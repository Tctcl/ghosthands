/** How much of a panel header fits at a given width. Name, state and close always stay. */
export type PanelHeaderMode = "full" | "compact" | "narrow" | "minimal";

export function panelHeaderMode(width: number): PanelHeaderMode {
  if (!Number.isFinite(width) || width >= 480) return "full";
  if (width >= 360) return "compact";
  if (width >= 200) return "narrow";
  return "minimal";
}
