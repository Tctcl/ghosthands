import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, resolve } from "node:path";
import type { AdbRunner } from "../adb.js";
import {
  listAndroidDir,
  pullAndroidPath,
  pushAndroidPath,
  readAndroidFile,
  readAndroidHead,
} from "../devices/android-files.js";
import type { ChooseFolderResult } from "../../shared/rescue.js";
import {
  imageMimeType,
  isSafeAndroidPath,
  previewFileKind,
  type DeviceFileListResult,
  type FilePreviewResult,
  type FileTransferResult,
  type LocalListResult,
} from "../../shared/files.js";
import { listLocalDir } from "./local.js";

/** The largest image we turn into a preview data URL. */
const PREVIEW_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
/** How many bytes of a text file the preview shows. */
const PREVIEW_TEXT_BYTES = 8 * 1024;

export interface FilesServiceOptions {
  readonly runAdb: AdbRunner;
  readonly chooseFolder: () => Promise<ChooseFolderResult>;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function assertAndroidPath(path: string): void {
  if (!isSafeAndroidPath(path)) {
    throw new Error("Use a path under /sdcard with no .. segments.");
  }
}

function assertLocalDir(path: string): string {
  if (!isAbsolute(path)) throw new Error("Use an absolute folder path.");
  const resolved = resolve(path);
  if (!existsSync(resolved) || !statSync(resolved).isDirectory()) {
    throw new Error("That folder does not exist on this PC.");
  }
  return resolved;
}

/**
 * Backs the two-pane file browser. The left pane lists the phone under /sdcard and the right pane
 * lists a folder on this PC, starting at the user's home folder. Transfers go through adb pull and
 * push. These calls are reachable only from the app window, never from an agent, and nothing on the
 * phone is ever deleted.
 */
export class FilesService {
  constructor(private readonly options: FilesServiceOptions) {}

  /** Opens the system folder picker, for a "browse to a folder" shortcut. */
  async chooseRoot(): Promise<ChooseFolderResult> {
    return this.options.chooseFolder();
  }

  listLocal(path?: string): LocalListResult {
    try {
      const dir = path === undefined || path === "" ? homedir() : path;
      if (!isAbsolute(dir)) throw new Error("Use an absolute folder path.");
      const entries = listLocalDir(dir);
      return { ok: true, path: resolve(dir), entries };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  async listAndroid(serial: string, path: string): Promise<DeviceFileListResult> {
    try {
      assertAndroidPath(path);
      const entries = await listAndroidDir(this.options.runAdb, serial, path);
      return { ok: true, path, entries };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  /** Copies a phone path into a folder on this PC. */
  async pullAndroid(serial: string, remotePath: string, localDir: string): Promise<FileTransferResult> {
    try {
      assertAndroidPath(remotePath);
      const dest = assertLocalDir(localDir);
      await pullAndroidPath(this.options.runAdb, serial, remotePath, dest);
      return { ok: true, message: `Copied ${basename(remotePath)} to ${dest}.` };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  /** Reads an image thumbnail or the start of a text file on this PC, for the preview panel. */
  readLocalPreview(path: string): FilePreviewResult {
    try {
      if (!isAbsolute(path)) throw new Error("Use an absolute path.");
      const resolved = resolve(path);
      const stat = statSync(resolved);
      if (stat.isDirectory()) return { kind: "none" };
      const kind = previewFileKind(resolved);
      if (kind === "other") return { kind: "none" };
      if (kind === "image") {
        if (stat.size > PREVIEW_IMAGE_MAX_BYTES) return { kind: "too-big" };
        const data = readFileSync(resolved);
        return { kind: "image", dataUrl: `data:${imageMimeType(resolved)};base64,${data.toString("base64")}` };
      }
      const fd = openSync(resolved, "r");
      try {
        const buffer = Buffer.alloc(Math.min(stat.size, PREVIEW_TEXT_BYTES));
        const read = readSync(fd, buffer, 0, buffer.length, 0);
        const slice = buffer.subarray(0, read);
        if (slice.includes(0)) return { kind: "none" };
        return { kind: "text", text: slice.toString("utf8"), truncated: stat.size > read };
      } finally {
        closeSync(fd);
      }
    } catch (error) {
      return { kind: "error", error: errorText(error) };
    }
  }

  /** Reads an image thumbnail or the start of a text file on the phone, for the preview panel. */
  async readAndroidPreview(serial: string, path: string): Promise<FilePreviewResult> {
    try {
      assertAndroidPath(path);
      const kind = previewFileKind(path);
      if (kind === "other") return { kind: "none" };
      if (kind === "text") {
        const data = await readAndroidHead(this.options.runAdb, serial, path, PREVIEW_TEXT_BYTES);
        if (data.includes(0)) return { kind: "none" };
        return { kind: "text", text: data.toString("utf8"), truncated: data.length >= PREVIEW_TEXT_BYTES };
      }
      const data = await readAndroidFile(this.options.runAdb, serial, path);
      if (data.length > PREVIEW_IMAGE_MAX_BYTES) return { kind: "too-big" };
      return { kind: "image", dataUrl: `data:${imageMimeType(path)};base64,${data.toString("base64")}` };
    } catch (error) {
      return { kind: "error", error: errorText(error) };
    }
  }

  /** Copies a file or folder on this PC onto the phone. */
  async pushAndroid(serial: string, localPath: string, remoteDir: string): Promise<FileTransferResult> {
    try {
      assertAndroidPath(remoteDir);
      if (!isAbsolute(localPath)) throw new Error("Use an absolute path.");
      const source = resolve(localPath);
      if (!existsSync(source)) throw new Error("That file is no longer on this PC.");
      await pushAndroidPath(this.options.runAdb, serial, source, remoteDir);
      return { ok: true, message: `Copied ${basename(source)} to ${remoteDir} on the phone.` };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }
}
