import type { AdbRunner } from "../adb.js";
import { deviceJoin, type DeviceFileEntry } from "../../shared/files.js";

/**
 * Parses `ls -1Ap` output into file entries. Directories come back with a trailing slash,
 * which `-p` adds; `-A` includes dotfiles but not `.` or `..`.
 */
export function parseAndroidListing(output: string, parent: string): DeviceFileEntry[] {
  const entries: DeviceFileEntry[] = [];
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (line === "") continue;
    const isDir = line.endsWith("/");
    const name = isDir ? line.slice(0, -1) : line;
    if (name === "" || name === "." || name === ".." || name.includes("/")) continue;
    entries.push({ name, path: deviceJoin(parent, name), kind: isDir ? "directory" : "file" });
  }
  return entries.toSorted((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

/** Lists a folder on the phone under /sdcard. */
export async function listAndroidDir(
  run: AdbRunner,
  serial: string,
  path: string,
): Promise<readonly DeviceFileEntry[]> {
  const output = await run(["-s", serial, "shell", "ls", "-1Ap", path], { timeoutMs: 15_000 });
  return parseAndroidListing(output.toString("utf8"), path);
}

/** Copies a file or folder from the phone into a folder on this PC. Deletes nothing on the phone. */
export async function pullAndroidPath(
  run: AdbRunner,
  serial: string,
  remotePath: string,
  localDir: string,
): Promise<void> {
  await run(["-s", serial, "pull", remotePath, localDir], { timeoutMs: 10 * 60_000 });
}

/** Reads the first `bytes` of a phone file, for a text preview. */
export async function readAndroidHead(
  run: AdbRunner,
  serial: string,
  path: string,
  bytes: number,
): Promise<Buffer> {
  return run(["-s", serial, "exec-out", "head", "-c", String(bytes), path], { timeoutMs: 15_000 });
}

/** Reads a whole phone file, for an image preview. Only called for image files, which stay small. */
export async function readAndroidFile(run: AdbRunner, serial: string, path: string): Promise<Buffer> {
  return run(["-s", serial, "exec-out", "cat", path], { timeoutMs: 60_000 });
}

/** Copies a file or folder from this PC onto the phone under /sdcard. */
export async function pushAndroidPath(
  run: AdbRunner,
  serial: string,
  localPath: string,
  remoteDir: string,
): Promise<void> {
  await run(["-s", serial, "push", localPath, remoteDir], { timeoutMs: 10 * 60_000 });
}
