import {
  AGENT_PROGRAMS,
  APP_LANGUAGES,
  FAILURE_CODES,
  INSTALL_TYPES,
  OPERATING_SYSTEMS,
} from "../../shared/usage/index.js";

export type FailureCode = (typeof FAILURE_CODES)[number];
export type AgentProgram = (typeof AGENT_PROGRAMS)[number];
export type AppLanguage = (typeof APP_LANGUAGES)[number];
export type InstallType = (typeof INSTALL_TYPES)[number];
export type UsageOs = (typeof OPERATING_SYSTEMS)[number];

/** Ordered rules: the first matching pattern wins. Only the code leaves this function, never the text. */
const FAILURE_RULES: readonly (readonly [RegExp, FailureCode])[] = [
  [/adb.*(not found|missing)|platform.tools/i, "adb-missing"],
  [/unauthori[sz]ed/i, "phone-unauthorized"],
  [/offline/i, "phone-offline"],
  [/time[sd]? ?out|timed out/i, "timeout"],
  [/pair/i, "pairing-failed"],
  [/virtual camera/i, "virtual-camera-failed"],
  [/decoder/i, "video-decoder-failed"],
  [/camera.*(refus|denied|declin)/i, "camera-refused"],
  [/camera/i, "camera-failed"],
  [/sound|audio/i, "sound-failed"],
  [/picture|frame/i, "no-picture"],
  [/scrcpy|screen/i, "screen-server-failed"],
  [/connect/i, "connect-failed"],
  [/file/i, "file-failed"],
  [/not allowed|permission/i, "permission-denied"],
  [/update/i, "update-failed"],
];

/** Maps an error message to a fixed failure code. Unknown or missing text becomes "other". */
export function failureCodeFor(text: string | undefined): FailureCode {
  if (text === undefined) return "other";
  for (const [pattern, code] of FAILURE_RULES) {
    if (pattern.test(text)) return code;
  }
  return "other";
}

/** Windows 11 starts at build 22000. Linux is one family. Other systems are not reported. */
export function osFamily(platform: string, release: string): UsageOs | undefined {
  if (platform === "linux") return "linux";
  if (platform !== "win32") return undefined;
  const build = Number.parseInt(release.split(".")[2] ?? "", 10);
  if (!Number.isFinite(build)) return undefined;
  return build >= 22000 ? "windows-11" : "windows-10";
}

export function languageOf(locale: string | undefined): AppLanguage {
  const code = (locale ?? "").slice(0, 2).toLowerCase();
  return (APP_LANGUAGES as readonly string[]).includes(code) ? (code as AppLanguage) : "other";
}

export function agentProgramFor(clientName: string | undefined): AgentProgram {
  const name = (clientName ?? "").toLowerCase();
  if (name.includes("claude")) return "claude-code";
  if (name.includes("opencode") || name.includes("open code")) return "opencode";
  if (name.includes("codex")) return "codex";
  if (name.includes("gemini")) return "gemini";
  if (name.includes("cursor")) return "cursor";
  return "other";
}

/** Keeps letters, digits and a few symbols, max 40 characters. Empty text becomes "Unknown phone". */
export function cleanPhoneModel(raw: string | undefined): string {
  const cleaned = (raw ?? "")
    .replaceAll("_", " ")
    .replace(/[^A-Za-z0-9 ._+()-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40)
    .trim();
  return cleaned === "" ? "Unknown phone" : cleaned;
}

export function installTypeFrom(raw: string): InstallType | undefined {
  const value = raw.toLowerCase();
  return (INSTALL_TYPES as readonly string[]).includes(value) ? (value as InstallType) : undefined;
}

/** The label the app's adb source uses, as the report names it. */
export function adbSourceFrom(label: string): "adb-path-setting" | "system-path" | "android-sdk" | "downloaded" | "missing" {
  if (label === "ADB_PATH") return "adb-path-setting";
  if (label === "PATH") return "system-path";
  if (label === "Android SDK") return "android-sdk";
  if (label === "downloaded platform-tools") return "downloaded";
  return "missing";
}
