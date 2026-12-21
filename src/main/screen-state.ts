import { parseRotation } from "./device-size.js";

export type Wakefulness = "Awake" | "Asleep" | "Dozing";
export type Orientation = "portrait" | "landscape";

export interface ForegroundApp {
  readonly app: string;
  readonly activity: string;
}

export interface ScreenState {
  readonly app: string | undefined;
  readonly activity: string | undefined;
  readonly keyboardShown: boolean | undefined;
  readonly wakefulness: Wakefulness | undefined;
  readonly locked: boolean | undefined;
  readonly orientation: Orientation | undefined;
  readonly secure: boolean | undefined;
}

function compact(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function parseComponent(text: string): ForegroundApp | undefined {
  const match = /\b([A-Za-z][\w]*(?:\.[\w]+)+)\/([\w.$]+)/.exec(text);
  if (match === null) return undefined;
  const app = match[1];
  const rawActivity = match[2];
  if (app === undefined || rawActivity === undefined) return undefined;
  const activity = rawActivity.startsWith(".") ? `${app}${rawActivity}` : rawActivity;
  return { app, activity };
}

function componentAfter(output: string, key: string): ForegroundApp | undefined {
  for (const line of output.split(/\r?\n/)) {
    const at = line.indexOf(key);
    if (at === -1) continue;
    const parsed = parseComponent(line.slice(at + key.length));
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

/** Foreground app and activity from `dumpsys window`, preferring mCurrentFocus and falling back to mFocusedApp. */
export function parseForegroundApp(output: string): ForegroundApp | undefined {
  return componentAfter(output, "mCurrentFocus=") ?? componentAfter(output, "mFocusedApp=");
}

/** Whether the keyboard is shown, from `dumpsys input_method`. */
export function parseKeyboardShown(output: string): boolean | undefined {
  const match = /\bmInputShown=(true|false)\b/.exec(output);
  if (match === null) return undefined;
  return match[1] === "true";
}

/** The wakefulness state from `dumpsys power`. */
export function parseWakefulness(output: string): Wakefulness | undefined {
  const match = /\bmWakefulness=(Awake|Asleep|Dozing)\b/.exec(output);
  if (match === null) return undefined;
  const value = match[1];
  if (value === "Awake" || value === "Asleep" || value === "Dozing") return value;
  return undefined;
}

const KEYGUARD_PATTERNS = [
  /\bisKeyguardShowing=(true|false)\b/,
  /\bmKeyguardShowing=(true|false)\b/,
  /\bkeyguardShowing=(true|false)\b/,
  /\bshowing=(true|false)\b/,
  /\bmDreamingLockscreen=(true|false)\b/,
  /\bmShowingLockscreen=(true|false)\b/,
];

/** Whether the lock screen is showing, from `dumpsys window`. Uses whichever keyguard line the device provides. */
export function parseKeyguardShowing(output: string): boolean | undefined {
  for (const pattern of KEYGUARD_PATTERNS) {
    const match = pattern.exec(output);
    if (match !== null) return match[1] === "true";
  }
  return undefined;
}

/** Screen orientation from `dumpsys input`'s SurfaceOrientation (0 and 2 portrait, 1 and 3 landscape). */
export function parseOrientation(output: string): Orientation | undefined {
  const rotation = parseRotation(output);
  if (rotation === undefined) return undefined;
  return rotation === 1 || rotation === 3 ? "landscape" : "portrait";
}

interface WindowEntry {
  readonly inner: string;
  readonly text: string;
}

const WINDOW_HEADER = /^\s*Window(?: #\d+)?:\s*Window\{([^}]*)\}:?\s*$/;
const WINDOW_HEADER_OLD = /^\s*Window\{([^}]*)\}:\s*$/;

function isWindowHeader(line: string): boolean {
  return WINDOW_HEADER.test(line) || WINDOW_HEADER_OLD.test(line);
}

function windowEntries(output: string): WindowEntry[] {
  const lines = output.split(/\r?\n/);
  const entries: WindowEntry[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const match = WINDOW_HEADER.exec(line) ?? WINDOW_HEADER_OLD.exec(line);
    if (match === null) continue;
    const inner = compact(match[1] ?? "");
    const block: string[] = [];
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j] ?? "";
      if (isWindowHeader(next)) break;
      block.push(next);
    }
    entries.push({ inner, text: block.join("\n") });
  }
  return entries;
}

function focusedWindowInner(output: string): string | undefined {
  const match = /mCurrentFocus=Window\{([^}]*)\}/.exec(output);
  if (match === null) return undefined;
  const inner = compact(match[1] ?? "");
  return inner === "" ? undefined : inner;
}

function secureFlagIn(text: string): boolean | undefined {
  let foundFlags = false;
  for (const match of text.matchAll(/\bfl=([^\n}]*)/g)) {
    foundFlags = true;
    const tokens = (match[1] ?? "").split(/\s+/).filter((token) => token !== "");
    if (tokens.includes("SECURE") || tokens.includes("FLAG_SECURE")) return true;
  }
  return foundFlags ? false : undefined;
}

/**
 * Whether the focused window has FLAG_SECURE, from `dumpsys window`.
 * Finds the focused window's own `fl=` flags, so another window's SECURE flag does not count.
 */
export function parseFocusedWindowSecure(output: string): boolean | undefined {
  const entries = windowEntries(output);
  if (entries.length === 0) return undefined;
  const focus = focusedWindowInner(output);
  let entry = focus === undefined ? undefined : entries.find((candidate) => candidate.inner === focus);
  if (entry === undefined) {
    const focusedApp = componentAfter(output, "mFocusedApp=");
    if (focusedApp !== undefined) {
      entry = entries.find((candidate) => {
        const component = parseComponent(candidate.inner);
        return component !== undefined && component.app === focusedApp.app && component.activity === focusedApp.activity;
      });
    }
  }
  if (entry === undefined) return undefined;
  return secureFlagIn(entry.text);
}

function yesNoUnknown(value: boolean | undefined): string {
  if (value === undefined) return "unknown";
  return value ? "yes" : "no";
}

/** Compact text for agents listing everything the screen state tool knows. */
export function formatScreenState(state: ScreenState): string {
  const awake = state.wakefulness === undefined ? undefined : state.wakefulness === "Awake";
  return [
    `app: ${state.app ?? "unknown"}`,
    `activity: ${state.activity ?? "unknown"}`,
    `keyboard shown: ${yesNoUnknown(state.keyboardShown)}`,
    `awake: ${yesNoUnknown(awake)}`,
    `locked: ${yesNoUnknown(state.locked)}`,
    `orientation: ${state.orientation ?? "unknown"}`,
    `secure: ${yesNoUnknown(state.secure)}`,
  ].join("\n");
}
