import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export interface CrashDumpFs {
  list(dir: string): readonly string[];
  mtimeMs(path: string): number;
}

const nodeDumpFs: CrashDumpFs = {
  list: (dir) => readdirSync(dir),
  mtimeMs: (path) => statSync(path).mtimeMs,
};

/**
 * Counts native crash dump files on this PC newer than the last clean quit.
 * Only the count is reported; dump contents are never read or included.
 */
export function countNativeCrashDumps(
  crashDumpsDir: string,
  sinceMs?: number | undefined,
  fs: CrashDumpFs = nodeDumpFs,
): number {
  try {
    let count = 0;
    for (const name of fs.list(crashDumpsDir)) {
      if (!/\.(?:dmp|dump)$/i.test(name)) continue;
      if (sinceMs !== undefined) {
        try {
          if (fs.mtimeMs(join(crashDumpsDir, name)) < sinceMs) continue;
        } catch {
          continue;
        }
      }
      count += 1;
    }
    return count;
  } catch {
    return 0;
  }
}
