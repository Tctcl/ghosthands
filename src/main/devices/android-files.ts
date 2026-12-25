import type { AdbRunner } from "../adb.js";
import { deviceJoin, type DeviceFileEntry } from "../../shared/files.js";

/**
 * Quotes one argument for the phone's shell. adb joins shell and exec-out arguments with spaces and
 * the phone parses the result, so an unquoted path breaks on spaces and can run other commands.
 */
export function quoteForDeviceShell(value: string): string {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

/** Mode, links, owner, group, size, date, time, then the name, which may contain spaces. */
const LISTING_LINE = /^([-dlbcps])\S*\s+\d+\s+\S+\s+\S+\s+(\d+)\s+(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})\s(.+)$/;

/**
 * Parses `ls -lAp` output into file entries. Directories come back with a trailing slash, which
 * `-p` adds; `-A` includes dotfiles but not `.` or `..`.
 */
export function parseAndroidListing(output: string, parent: string): DeviceFileEntry[] {
  const entries: DeviceFileEntry[] = [];
  for (const line of output.split(/\r?\n/)) {
    const match = LISTING_LINE.exec(line);
    if (match === null) continue;
    const [, type, size, date, time, shown = ""] = match;
    const isDir = type === "d";
    const target = type === "l" ? shown.indexOf(" -> ") : -1;
    const name = isDir ? shown.replace(/\/$/, "") : target === -1 ? shown : shown.slice(0, target);
    if (name === "" || name === "." || name === ".." || name.includes("/")) continue;
    const path = deviceJoin(parent, name);
    const modified = date === undefined || time === undefined ? undefined : `${date} ${time}`;
    if (isDir) entries.push({ name, path, kind: "directory", ...(modified === undefined ? {} : { modified }) });
    else {
      entries.push({
        name,
        path,
        kind: "file",
        ...(type === "-" ? { size: Number(size) } : {}),
        ...(modified === undefined ? {} : { modified }),
      });
    }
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
  // The trailing slash lists the folder itself when the path is a symlink, as /sdcard is.
  const folder = quoteForDeviceShell(`${path}/`);
  const output = await run(["-s", serial, "shell", "ls", "-lAp", folder], { timeoutMs: 15_000 });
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

/**
 * Reads the first `bytes` of a phone file, for a text preview. The command is one argument, because
 * newer adb versions quote separate exec-out arguments themselves and the path would be quoted twice.
 */
export async function readAndroidHead(
  run: AdbRunner,
  serial: string,
  path: string,
  bytes: number,
): Promise<Buffer> {
  return run(["-s", serial, "exec-out", `head -c ${String(bytes)} ${quoteForDeviceShell(path)}`], { timeoutMs: 15_000 });
}

/** Reads a whole phone file, for an image preview. Only called for image files, which stay small. */
export async function readAndroidFile(run: AdbRunner, serial: string, path: string): Promise<Buffer> {
  return run(["-s", serial, "exec-out", `cat ${quoteForDeviceShell(path)}`], { timeoutMs: 60_000 });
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

/** Gives a finished copy its real name. Without overwrite it fails when something already has that name. */
export async function moveAndroidFile(
  run: AdbRunner,
  serial: string,
  from: string,
  to: string,
  overwrite: boolean,
): Promise<void> {
  const target = quoteForDeviceShell(to);
  const move = `mv -f ${quoteForDeviceShell(from)} ${target}`;
  await run(["-s", serial, "shell", overwrite ? move : `[ ! -e ${target} ] && ${move}`], { timeoutMs: 15_000 });
}

/** Removes one file from the phone, only for cleaning up a half-written copy this app started. */
export async function removeAndroidFile(run: AdbRunner, serial: string, path: string): Promise<void> {
  await run(["-s", serial, "shell", "rm", "-f", quoteForDeviceShell(path)], { timeoutMs: 15_000 });
}
