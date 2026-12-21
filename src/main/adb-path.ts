import { join } from "node:path";
import type { Config } from "./config.js";
import { PLATFORM_TOOLS_DIR_NAME } from "./platform-tools/paths.js";

export interface AdbLookup {
  readonly platform: NodeJS.Platform;
  readonly homeDir: string;
  readonly exists: (path: string) => boolean;
  /** Ghosthands' data folder, where a downloaded platform-tools copy lives. */
  readonly userDataDir?: string;
}

/** Every Android SDK folder to try, in order: the environment roots, then Android Studio's default. */
export function sdkRootCandidates(
  config: Pick<Config, "sdkRoots" | "localAppData">,
  lookup: Pick<AdbLookup, "platform" | "homeDir">,
): string[] {
  const roots = [...config.sdkRoots];
  if (lookup.platform === "win32") {
    if (config.localAppData !== undefined) roots.push(join(config.localAppData, "Android", "Sdk"));
  } else if (lookup.platform === "darwin") {
    roots.push(join(lookup.homeDir, "Library", "Android", "sdk"));
  } else {
    roots.push(join(lookup.homeDir, "Android", "Sdk"));
  }
  return roots;
}

/**
 * Which adb to run: ADB_PATH if set, else the first adb found in an Android SDK
 * (ANDROID_HOME, ANDROID_SDK_ROOT, then Android Studio's default folder), else
 * a downloaded copy in Ghosthands' data folder, else "adb" from PATH.
 */
export function resolveAdbPath(config: Pick<Config, "adbPath" | "sdkRoots" | "localAppData">, lookup: AdbLookup): string {
  if (config.adbPath !== undefined) return config.adbPath;
  const exe = lookup.platform === "win32" ? "adb.exe" : "adb";
  const roots = sdkRootCandidates(config, lookup);
  for (const root of roots) {
    const candidate = join(root, PLATFORM_TOOLS_DIR_NAME, exe);
    if (lookup.exists(candidate)) return candidate;
  }
  if (lookup.userDataDir !== undefined) {
    const downloaded = join(lookup.userDataDir, PLATFORM_TOOLS_DIR_NAME, exe);
    if (lookup.exists(downloaded)) return downloaded;
  }
  return "adb";
}
