import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { sanitizeDeviceName } from "../../shared/camera.js";

/** One open file that stays open while a recording part grows. */
export interface CameraFileWriter {
  write(data: Uint8Array): void;
  close(): void;
}

export interface CameraFileSystem {
  exists(path: string): boolean;
  createFolder(path: string): void;
  /** Writes a new file and throws when it already exists. */
  writeNew(path: string, data: Uint8Array): void;
  /** Adds bytes to an existing file. */
  append(path: string, data: Uint8Array): void;
  /** Creates a new file and keeps it open until close. Throws when it already exists. */
  open?(path: string): CameraFileWriter;
}

export const nodeCameraFileSystem: CameraFileSystem = {
  exists: existsSync,
  createFolder: (path) => void mkdirSync(path, { recursive: true }),
  writeNew: (path, data) => void writeFileSync(path, data, { flag: "wx" }),
  append: (path, data) => void appendFileSync(path, data),
  open: (path) => {
    const fd = openSync(path, "wx");
    return {
      write: (data) => {
        let offset = 0;
        while (offset < data.length) offset += writeSync(fd, data, offset, data.length - offset);
      },
      close: () => closeSync(fd),
    };
  },
};

/** "2026-12-30 14.30.12 Pixel 7 Pro 5x": a name that works on Windows, macOS and Linux. */
export function cameraBaseName(now: Date, deviceName: string | undefined, lensLabel: string): string {
  const two = (value: number): string => String(value).padStart(2, "0");
  const time = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}`;
  const device = sanitizeDeviceName(deviceName) ?? "Phone";
  const lens = lensLabel
    .replace(/[^\p{L}\p{N} ._-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 24);
  return lens === "" ? `${time} ${device}` : `${time} ${device} ${lens}`;
}

/** The first path of base.ext, base (2).ext, base (3).ext and so on that does not exist. */
export function uniqueCameraPath(
  folder: string,
  baseName: string,
  extension: string,
  exists: (path: string) => boolean,
): string {
  for (let copy = 1; ; copy += 1) {
    const suffix = copy === 1 ? "" : ` (${copy})`;
    const path = join(folder, `${baseName}${suffix}.${extension}`);
    if (!exists(path)) return path;
  }
}

/** Writes a new camera file, never replacing an existing one. */
export function writeUniqueCameraFile(
  folder: string,
  baseName: string,
  extension: string,
  data: Uint8Array,
  files: CameraFileSystem,
): string {
  files.createFolder(folder);
  for (let copy = 1; ; copy += 1) {
    const suffix = copy === 1 ? "" : ` (${copy})`;
    const path = join(folder, `${baseName}${suffix}.${extension}`);
    try {
      files.writeNew(path, data);
      return path;
    } catch (error) {
      if ((error as { readonly code?: string }).code === "EEXIST") continue;
      throw error;
    }
  }
}
