import { z } from "zod";

/** Update settings, state and pure state logic shared by main, preload and the window. */

export const UPDATE_CHANNELS = ["stable", "preview"] as const;
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number];

export const updateChannelSchema = z.enum(UPDATE_CHANNELS);

export const updateSettingsSchema = z
  .object({
    autoCheck: z.boolean(),
    channel: updateChannelSchema,
  })
  .strict();
export type UpdateSettings = z.infer<typeof updateSettingsSchema>;

export const DEFAULT_UPDATE_SETTINGS: UpdateSettings = {
  autoCheck: true,
  channel: "stable",
};

const FIRST_STABLE_VERSION = "1.0.0";

/** Before 1.0 there are only prereleases, so the stable channel has nothing to offer. */
export function isStableChannelAvailable(currentVersion: string): boolean {
  return compareVersions(currentVersion, FIRST_STABLE_VERSION) !== -1;
}

/** Prerelease versions start on the preview channel. On stable they would never be offered the next prerelease. */
export function defaultUpdateSettings(currentVersion: string): UpdateSettings {
  const prerelease = (parseVersion(currentVersion)?.prerelease ?? []).length > 0;
  const preview = prerelease || !isStableChannelAvailable(currentVersion);
  return { ...DEFAULT_UPDATE_SETTINGS, channel: preview ? "preview" : "stable" };
}

/** How often the main process checks for updates while Ghosthands is open. */
export const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** Wait after launch before the first background check. */
export const UPDATE_START_DELAY_MS = 15_000;

export const PACKAGE_MANAGERS = ["winget", "scoop", "aur", "deb", "rpm"] as const;
export type PackageManagerId = (typeof PACKAGE_MANAGERS)[number];

/** Result of a user-triggered update action, such as restarting to install. */
export type UpdateActionResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

export type UpdatePhase =
  | "idle"
  | "checking"
  | "up-to-date"
  | "downloading"
  | "ready"
  | "available"
  | "error";

export interface UpdateState {
  readonly phase: UpdatePhase;
  readonly currentVersion: string;
  readonly settings: UpdateSettings;
  /** Set for installs managed by a package manager: Ghosthands shows the command instead of self-updating. */
  readonly managedBy?: PackageManagerId;
  readonly updateCommand?: string;
  readonly latestVersion?: string;
  /** Download progress, 0 to 100. */
  readonly progress?: number;
  readonly error?: string;
  /** ISO time of the latest check. */
  readonly lastCheckedAt?: string;
}

export type UpdateAction =
  | { readonly type: "settings"; readonly settings: UpdateSettings }
  | { readonly type: "check-started"; readonly at: string }
  | { readonly type: "up-to-date" }
  | { readonly type: "downloading"; readonly version: string }
  | { readonly type: "download-progress"; readonly progress: number }
  | { readonly type: "ready"; readonly version: string }
  | {
      readonly type: "available";
      readonly version: string;
      readonly managedBy: PackageManagerId;
      readonly updateCommand: string;
    }
  | { readonly type: "failed"; readonly error: string };

export function initialUpdateState(currentVersion: string, settings: UpdateSettings = DEFAULT_UPDATE_SETTINGS): UpdateState {
  return { phase: "idle", currentVersion, settings };
}

function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

/** Pure state machine for update events. Main sends every resulting state to the window. */
export function reduceUpdateState(state: UpdateState, action: UpdateAction): UpdateState {
  const base = {
    currentVersion: state.currentVersion,
    settings: state.settings,
    ...(state.lastCheckedAt === undefined ? {} : { lastCheckedAt: state.lastCheckedAt }),
  };
  switch (action.type) {
    case "settings": {
      const keepProgress = state.phase === "downloading" || state.phase === "ready";
      if (keepProgress) {
        return { ...state, settings: action.settings };
      }
      return { ...base, settings: action.settings, phase: "idle" };
    }
    case "check-started":
      return { currentVersion: state.currentVersion, settings: state.settings, phase: "checking", lastCheckedAt: action.at };
    case "up-to-date":
      return { ...base, phase: "up-to-date" };
    case "downloading":
      return { ...base, phase: "downloading", latestVersion: action.version, progress: 0 };
    case "download-progress":
      if (state.phase !== "downloading" || state.latestVersion === undefined) return state;
      return { ...state, progress: clampProgress(action.progress) };
    case "ready":
      return { ...base, phase: "ready", latestVersion: action.version, progress: 100 };
    case "available":
      return {
        ...base,
        phase: "available",
        latestVersion: action.version,
        managedBy: action.managedBy,
        updateCommand: action.updateCommand,
      };
    case "failed":
      return { ...base, phase: "error", error: action.error };
  }
}

/** True only when a downloaded update can be installed by the button in the window. */
export function canRestartUpdate(state: UpdateState): boolean {
  return state.phase === "ready" && state.managedBy === undefined;
}

/** True while a check or background download is in progress. */
export function isCheckingOrDownloading(state: UpdateState): boolean {
  return state.phase === "checking" || state.phase === "downloading";
}

const SAFE_PACKAGE_VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export interface ParsedVersion {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly prerelease: readonly (number | string)[];
}

export function parseVersion(text: string): ParsedVersion | undefined {
  const match = SAFE_PACKAGE_VERSION.exec(text.trim());
  if (match === null) return undefined;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) return undefined;
  const pre = match[4];
  const prerelease =
    pre === undefined
      ? []
      : pre.split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : part));
  return { major, minor, patch, prerelease };
}

function comparePreRelease(left: readonly (number | string)[], right: readonly (number | string)[]): number {
  if (left.length === 0 && right.length === 0) return 0;
  if (left.length === 0) return 1;
  if (right.length === 0) return -1;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index++) {
    const a = left[index];
    const b = right[index];
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    if (a === b) continue;
    if (typeof a === "number" && typeof b === "number") return a < b ? -1 : 1;
    if (typeof a === "number") return -1;
    if (typeof b === "number") return 1;
    return a < b ? -1 : 1;
  }
  return 0;
}

/** Compares two semantic versions; returns -1, 0 or 1, or undefined when either is not a version. */
export function compareVersions(left: string, right: string): number | undefined {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (a === undefined || b === undefined) return undefined;
  for (const key of ["major", "minor", "patch"] as const) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1;
  }
  return comparePreRelease(a.prerelease, b.prerelease);
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const result = compareVersions(candidate, current);
  return result === 1;
}

/** Highest valid version among release tags, for managed installs that only show availability. */
export function highestVersion(versions: readonly string[]): string | undefined {
  let best: string | undefined;
  for (const raw of versions) {
    const version = raw.trim().replace(/^v/, "");
    if (parseVersion(version) === undefined) continue;
    if (best === undefined || isNewerVersion(version, best)) best = version;
  }
  return best;
}

/** The update command shown to people who installed Ghosthands through a package manager. */
export function updateCommandFor(manager: PackageManagerId): string {
  switch (manager) {
    case "winget":
      return "winget upgrade --id Tctcl.Ghosthands -e";
    case "scoop":
      return "scoop update ghosthands";
    case "aur":
      return "yay -S ghosthands-bin";
    case "deb":
      return "sudo apt update && sudo apt install --only-upgrade ghosthands";
    case "rpm":
      return "sudo dnf upgrade ghosthands";
  }
}

/** Plain user-facing message for an update error; raw error details stay out of the window. */
export function describeUpdateError(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
      ? error.code
      : undefined;
  if (code === "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND" || code === "ERR_UPDATER_LATEST_VERSION_NOT_FOUND") {
    return "No update files were found for this channel yet.";
  }
  if (code === "NO_RELEASES") {
    return "No release has been published yet.";
  }
  if (
    code === "ENOTFOUND" ||
    code === "EAI_AGAIN" ||
    code === "ECONNREFUSED" ||
    code === "ETIMEDOUT" ||
    code === "ENETUNREACH" ||
    code === "ERR_INTERNET_DISCONNECTED"
  ) {
    return "Could not reach GitHub. Check your internet connection and try again.";
  }
  return "The update check failed. Try again later.";
}

/** Safe stderr line for an update error: only the code, never messages that may hold local paths. */
export function updateErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string") {
    return error.code;
  }
  if (error instanceof Error && error.name !== "") return error.name;
  return "unknown error";
}
