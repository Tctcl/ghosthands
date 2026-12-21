import { closeSync, openSync, readSync, statSync } from "node:fs";
import { PlatformToolsError } from "./errors.js";

/** A zip archive starts with a local file header. */
export function hasZipSignature(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
}

/** Checks that the extracted adb.exe exists and looks like a Windows executable ("MZ"). */
export function verifyAdbExecutable(path: string): void {
  let stats: ReturnType<typeof statSync>;
  try {
    stats = statSync(path);
  } catch (error) {
    throw new PlatformToolsError("The downloaded archive did not contain platform-tools/adb.exe. Try the download again.", {
      cause: error,
    });
  }
  if (!stats.isFile() || stats.size < 2) {
    throw new PlatformToolsError("The downloaded adb.exe is empty or not a file. Try the download again.");
  }
  const header = Buffer.alloc(2);
  const fd = openSync(path, "r");
  try {
    const bytes = readSync(fd, header, 0, 2, 0);
    if (bytes < 2 || header[0] !== 0x4d || header[1] !== 0x5a) {
      throw new PlatformToolsError("The downloaded adb.exe is not a Windows program. Try the download again.");
    }
  } finally {
    closeSync(fd);
  }
}
