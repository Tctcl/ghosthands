import { join } from "node:path";

/** Folder inside Ghosthands' data folder where downloaded platform-tools live. */
export const PLATFORM_TOOLS_DIR_NAME = "platform-tools";

/** File that remembers the user accepted Google's terms for platform-tools. */
export const TERMS_FILE_NAME = "platform-tools-terms.json";

export function platformToolsDir(userDataDir: string): string {
  return join(userDataDir, PLATFORM_TOOLS_DIR_NAME);
}

export function downloadedAdbPath(userDataDir: string): string {
  return join(platformToolsDir(userDataDir), "adb.exe");
}
