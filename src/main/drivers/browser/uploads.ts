import { realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";

export const MAX_UPLOADS = 10;

const inside = (folder: string, path: string): boolean => {
  const way = relative(folder, path);
  return way === "" || (!isAbsolute(way) && way !== ".." && !way.startsWith(`..${sep}`));
};
const real = (path: string): string => {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
};

/**
 * The real paths of files an agent wants to give to a website. The user is asked about exactly these, so links are
 * followed first. Keys and what Ghosthands stores never leave the computer, also when a level asks nothing.
 */
export function uploadPaths(files: readonly string[], dataDir: string): string[] {
  const closed = [dataDir, ...[".ssh", ".gnupg", ".aws"].map((name) => join(homedir(), name))].map(real);
  return files.map((file) => {
    if (!isAbsolute(file)) throw new Error("Use the full path of each file.");
    let path: string;
    try {
      path = realpathSync.native(file);
      if (!statSync(path).isFile()) throw new Error("not a file");
    } catch {
      throw new Error(`There is no file at ${file}.`);
    }
    if (closed.some((folder) => inside(folder, path))) throw new Error("Files with keys, and what Ghosthands stores, can't be sent to websites.");
    return path;
  });
}
