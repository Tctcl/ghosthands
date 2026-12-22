import { statSync } from "node:fs";
import { basename } from "node:path";
import type { AdbRunner } from "../adb.js";
import { listAndroidDir, pullAndroidPath, pushAndroidPath } from "../devices/android-files.js";
import type { ChooseFolderResult } from "../../shared/rescue.js";
import {
  isSafeAndroidPath,
  type DeviceFileListResult,
  type FileTransferResult,
  type LocalListResult,
} from "../../shared/files.js";
import { listLocalDir, resolveWithinRoot } from "./local.js";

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

/**
 * Backs the two-pane file browser. One PC folder, chosen by the user, is the root the right
 * pane stays inside. The left pane lists the phone under /sdcard, and transfers go through adb
 * pull and push. Nothing on the phone is ever deleted.
 */
export class FilesService {
  private root: string | undefined;

  constructor(private readonly options: FilesServiceOptions) {}

  rootPath(): string | undefined {
    return this.root;
  }

  async chooseRoot(): Promise<ChooseFolderResult> {
    const picked = await this.options.chooseFolder();
    if (picked.ok) this.root = picked.path;
    return picked;
  }

  listLocal(path?: string): LocalListResult {
    const root = this.root;
    if (root === undefined) return { ok: false, error: "Choose a folder on this PC first." };
    try {
      const target = path === undefined || path === "" ? root : path;
      const entries = listLocalDir(root, target);
      const resolved = resolveWithinRoot(root, target);
      return { ok: true, root, path: resolved, entries };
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

  /** Copies a phone path into a folder inside the chosen PC root. */
  async pullAndroid(serial: string, remotePath: string, localDir: string): Promise<FileTransferResult> {
    const root = this.root;
    if (root === undefined) return { ok: false, error: "Choose a folder on this PC first." };
    try {
      assertAndroidPath(remotePath);
      const dest = resolveWithinRoot(root, localDir);
      if (!statSync(dest).isDirectory()) throw new Error("The destination on this PC is not a folder.");
      await pullAndroidPath(this.options.runAdb, serial, remotePath, dest);
      return { ok: true, message: `Copied ${basename(remotePath)} to ${dest}.` };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  /** Copies a file or folder inside the chosen PC root onto the phone. */
  async pushAndroid(serial: string, localPath: string, remoteDir: string): Promise<FileTransferResult> {
    const root = this.root;
    if (root === undefined) return { ok: false, error: "Choose a folder on this PC first." };
    try {
      assertAndroidPath(remoteDir);
      const source = resolveWithinRoot(root, localPath);
      statSync(source);
      await pushAndroidPath(this.options.runAdb, serial, source, remoteDir);
      return { ok: true, message: `Copied ${basename(source)} to ${remoteDir} on the phone.` };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }
}
