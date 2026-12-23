import { readdirSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { LocalFileEntry } from "../../shared/files.js";

/** The parent folder of an absolute path. At a drive or filesystem root it returns itself. */
export function localParent(dir: string): string {
  const base = resolve(dir);
  return dirname(base);
}

/**
 * Lists one folder on this PC: directories first, then files, each sorted by name. The path must be
 * absolute. This is the user driving a file manager on their own machine, so navigation is not
 * confined to one folder; it is reachable only from the app window, never from an agent.
 */
export function listLocalDir(dir: string): readonly LocalFileEntry[] {
  if (!isAbsolute(dir)) throw new Error("Use an absolute folder path.");
  const base = resolve(dir);
  const dirents = readdirSync(base, { withFileTypes: true });
  const entries: LocalFileEntry[] = [];
  for (const dirent of dirents) {
    const path = join(base, dirent.name);
    if (dirent.isDirectory()) {
      entries.push({ name: dirent.name, path, kind: "directory" });
    } else if (dirent.isFile()) {
      let size: number | undefined;
      try {
        size = statSync(path).size;
      } catch {
        size = undefined;
      }
      entries.push({ name: dirent.name, path, kind: "file", ...(size === undefined ? {} : { size }) });
    }
  }
  return entries.toSorted((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}
