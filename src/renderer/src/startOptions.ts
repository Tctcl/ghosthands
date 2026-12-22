import { MODES, type Mode, type ModeStorage } from "./modes";
import { fallbackMode } from "./disclosure";

export const START_OPTIONS_STORAGE_KEY = "ghosthands.startOptions";

export type StartMode = Mode | "last";

export interface StartOptions {
  readonly startMode: StartMode;
  /** Show the first-run notice every time the app starts. */
  readonly showWelcome: boolean;
}

export const DEFAULT_START_OPTIONS: StartOptions = {
  startMode: "last",
  showWelcome: false,
};

const START_MODE_VALUES: readonly StartMode[] = ["last", ...MODES.map((mode) => mode.id)];

export function parseStartMode(value: unknown): StartMode {
  return typeof value === "string" && START_MODE_VALUES.includes(value as StartMode) ? (value as StartMode) : "last";
}

export function parseStartOptions(raw: string | null | undefined): StartOptions {
  if (raw === null || raw === undefined || raw.trim() === "") return DEFAULT_START_OPTIONS;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return DEFAULT_START_OPTIONS;
    const record = value as Record<string, unknown>;
    return {
      startMode: parseStartMode(record["startMode"]),
      showWelcome: record["showWelcome"] === true,
    };
  } catch {
    return DEFAULT_START_OPTIONS;
  }
}

export function loadStartOptions(storage: ModeStorage): StartOptions {
  try {
    return parseStartOptions(storage.getItem(START_OPTIONS_STORAGE_KEY));
  } catch {
    return DEFAULT_START_OPTIONS;
  }
}

export function saveStartOptions(storage: ModeStorage, options: StartOptions): void {
  try {
    storage.setItem(START_OPTIONS_STORAGE_KEY, JSON.stringify(options));
  } catch {
    // Storage can be unavailable; the setting still works for this window.
  }
}

/** Picks the mode to open on start, respecting the visible modes chosen in the Modes menu. */
export function resolveStartMode(options: StartOptions, visible: readonly Mode[], stored: Mode): Mode {
  if (options.startMode !== "last" && visible.includes(options.startMode)) return options.startMode;
  return visible.includes(stored) ? stored : fallbackMode(visible);
}
