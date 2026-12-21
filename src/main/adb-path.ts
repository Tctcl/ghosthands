import { join } from "node:path";
import type { Config } from "./config.js";

export interface AdbLookup {
  readonly platform: NodeJS.Platform;
  readonly homeDir: string;
  readonly exists: (path: string) => boolean;
}

/**
 * Which adb to run: ADB_PATH if set, else the first adb found in an Android SDK
 * (ANDROID_HOME, ANDROID_SDK_ROOT, then Android Studio's default folder), else
 * "adb" from PATH.
 */
export function resolveAdbPath(config: Pick<Config, "adbPath" | "sdkRoots" | "localAppData">, lookup: AdbLookup): string {
  if (config.adbPath !== undefined) return config.adbPath;
  const exe = lookup.platform === "win32" ? "adb.exe" : "adb";
  const roots = [...config.sdkRoots];
  if (lookup.platform === "win32") {
    if (config.localAppData !== undefined) roots.push(join(config.localAppData, "Android", "Sdk"));
  } else if (lookup.platform === "darwin") {
    roots.push(join(lookup.homeDir, "Library", "Android", "sdk"));
  } else {
    roots.push(join(lookup.homeDir, "Android", "Sdk"));
  }
  for (const root of roots) {
    const candidate = join(root, "platform-tools", exe);
    if (lookup.exists(candidate)) return candidate;
  }
  return "adb";
}
