export const MODES = [
  { id: "use", label: "Use" },
  { id: "agents", label: "Agents" },
  { id: "camera", label: "Camera and audio" },
  { id: "games", label: "Games" },
  { id: "rescue", label: "Rescue" },
  { id: "many", label: "Many phones" },
] as const;

export type Mode = (typeof MODES)[number]["id"];

export const DEFAULT_MODE: Mode = "use";
export const MODE_STORAGE_KEY = "ghosthands.mode";

/** The mode with this id, or the default when the value is missing or unknown. */
export function parseMode(value: string | null | undefined): Mode {
  if (value === null || value === undefined) return DEFAULT_MODE;
  for (const mode of MODES) {
    if (mode.id === value) return mode.id;
  }
  return DEFAULT_MODE;
}

export interface ModeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Reads the remembered mode. Storage errors fall back to the default. */
export function loadMode(storage: ModeStorage): Mode {
  try {
    return parseMode(storage.getItem(MODE_STORAGE_KEY));
  } catch {
    return DEFAULT_MODE;
  }
}

/** Remembers the mode for the next window. Storage errors are ignored. */
export function saveMode(storage: ModeStorage, mode: Mode): void {
  try {
    storage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // Storage can be unavailable; the mode still works for this window.
  }
}

export function modeLabel(mode: Mode): string {
  return MODES.find((item) => item.id === mode)?.label ?? mode;
}
