import { readdirSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import type { LocalFileEntry } from "../../shared/files.js";

/**
 * Resolves `target` to an absolute path that is `root` or inside it. Anything that would
 * escape the folder the user chose throws, so the renderer can never browse elsewhere.
 */
export function resolveWithinRoot(root: string, target: string): string {
  const base = resolve(root);
  const full = isAbsolute(target) ? resolve(target) : resolve(base, target);
  const rel = relative(base, full);
  if (rel === "") return base;
  if (rel === ".." || rel.startsWith(`..`) || isAbsolute(rel)) {
    throw new Error("That folder is outside the folder you chose.");
  }
  return full;
}

/** Lists one folder inside the chosen root: directories first, then files, each sorted by name. */
export function listLocalDir(root: string, target: string): readonly LocalFileEntry[] {
  const dir = resolveWithinRoot(root, target);
  const dirents = readdirSync(dir, { withFileTypes: true });
  const entries: LocalFileEntry[] = [];
  for (const dirent of dirents) {
    const path = resolve(dir, dirent.name);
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
