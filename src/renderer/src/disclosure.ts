import { MODES, type Mode, type ModeStorage } from "./modes";

/** Use is always visible. The other modes are revealed with the Modes control. */
export const ADVANCED_MODES = ["agents", "camera", "games", "rescue", "many"] as const;

export const MODE_VISIBILITY_STORAGE_KEY = "ghosthands.visibleModes";
export const WELCOME_STORAGE_KEY = "ghosthands.welcomeSeen";

/** Plain, concrete first-run line: no account, no price. */
export const FIRST_RUN_TEXT = "Free, open source, no account.";

export const DEFAULT_VISIBLE_MODES: readonly Mode[] = ["use"];

/** Keeps only known modes, always includes Use and preserves tab order. */
export function normalizeVisibleModes(modes: Iterable<string>): Mode[] {
  const chosen = new Set<string>(modes);
  chosen.add("use");
  return MODES.map((mode) => mode.id).filter((id) => chosen.has(id));
}

export function parseVisibleModes(raw: string | null | undefined): Mode[] {
  if (raw === null || raw === undefined || raw.trim() === "") return [...DEFAULT_VISIBLE_MODES];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [...DEFAULT_VISIBLE_MODES];
    const strings = value.filter((item): item is string => typeof item === "string");
    return normalizeVisibleModes(strings);
  } catch {
    return [...DEFAULT_VISIBLE_MODES];
  }
}

export function loadVisibleModes(storage: ModeStorage): Mode[] {
  try {
    return parseVisibleModes(storage.getItem(MODE_VISIBILITY_STORAGE_KEY));
  } catch {
    return [...DEFAULT_VISIBLE_MODES];
  }
}

export function saveVisibleModes(storage: ModeStorage, modes: readonly Mode[]): void {
  try {
    storage.setItem(MODE_VISIBILITY_STORAGE_KEY, JSON.stringify(normalizeVisibleModes(modes)));
  } catch {
    // Storage can be unavailable; the setting still works for this window.
  }
}

/** Use stays visible; the other modes toggle on and off. */
export function toggleVisibleMode(current: readonly Mode[], mode: Mode): Mode[] {
  if (mode === "use") return normalizeVisibleModes(current);
  const next = current.includes(mode)
    ? current.filter((item) => item !== mode)
    : [...current, mode];
  return normalizeVisibleModes(next);
}

/** Visible modes in tab order, always including Use. */
export function visibleModes(visible: readonly Mode[]): readonly Mode[] {
  return normalizeVisibleModes(visible);
}

/** The mode to fall back to when the current one gets hidden. */
export function fallbackMode(visible: readonly Mode[]): Mode {
  const list = visibleModes(visible);
  return list.includes("use") ? "use" : (list[0] ?? "use");
}

/** The n-th visible mode for Ctrl+1 to Ctrl+6, in tab order. */
export function modeForShortcut(visible: readonly Mode[], index: number): Mode | undefined {
  if (index < 0) return undefined;
  return visibleModes(visible)[index];
}

export function shortcutIndexFor(mode: Mode, visible: readonly Mode[]): number {
  return visibleModes(visible).indexOf(mode);
}

export function loadWelcomeSeen(storage: ModeStorage): boolean {
  try {
    return storage.getItem(WELCOME_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function markWelcomeSeen(storage: ModeStorage): void {
  try {
    storage.setItem(WELCOME_STORAGE_KEY, "1");
  } catch {
    // Ignore storage errors; the notice simply shows again next time.
  }
}
