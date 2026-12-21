import { mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { downloadPlatformToolsArchive, type DownloadOptions } from "./download.js";
import { PlatformToolsError } from "./errors.js";
import { PLATFORM_TOOLS_DIR_NAME } from "./paths.js";
import { extractPlatformTools } from "./unzip.js";
import { hasZipSignature, verifyAdbExecutable } from "./verify.js";

export interface InstallOptions extends DownloadOptions {
  readonly userDataDir: string;
}

/**
 * Downloads Google's platform-tools, checks and unpacks them into a staging folder,
 * then moves platform-tools/ into the app's data folder. Returns the adb.exe path.
 */
export async function installPlatformTools(options: InstallOptions): Promise<string> {
  const { userDataDir, ...downloadOptions } = options;
  const archive = await downloadPlatformToolsArchive(downloadOptions);
  if (!hasZipSignature(archive)) {
    throw new PlatformToolsError(
      "Google's server did not return a zip archive. Try again later, or install Android platform tools yourself.",
    );
  }
  try {
    mkdirSync(userDataDir, { recursive: true });
  } catch (error) {
    throw new PlatformToolsError("Could not create Ghosthands' data folder. Check that the app can write to it.", {
      cause: error,
    });
  }
  let staging: string | undefined;
  try {
    staging = mkdtempSync(join(userDataDir, ".platform-tools-install-"));
    extractPlatformTools(archive, staging);
    const stagedPlatformTools = join(staging, PLATFORM_TOOLS_DIR_NAME);
    verifyAdbExecutable(join(stagedPlatformTools, "adb.exe"));
    const target = join(userDataDir, PLATFORM_TOOLS_DIR_NAME);
    rmSync(target, { recursive: true, force: true });
    renameSync(stagedPlatformTools, target);
    return join(target, "adb.exe");
  } catch (error) {
    if (error instanceof PlatformToolsError) throw error;
    throw new PlatformToolsError("Could not unpack platform-tools. Close programs that use adb, then try again.", {
      cause: error,
    });
  } finally {
    if (staging !== undefined) rmSync(staging, { recursive: true, force: true });
  }
}
