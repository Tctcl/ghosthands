import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import type { Device, DeviceFileEntry } from "../../shared/devices.js";
import { displayName } from "../../shared/devices.js";
import {
  deviceJoin,
  deviceParent,
  fileBaseName,
  imageMimeType,
  isSafeAndroidPath,
  previewFileKind,
} from "../../shared/files.js";
import type { AdbRunner } from "../adb.js";
import {
  listAndroidDir,
  moveAndroidFile,
  pullAndroidPath,
  pushAndroidPath,
  readAndroidFile,
  readAndroidHead,
  removeAndroidFile,
} from "../devices/android-files.js";
import { AgentError } from "./hub.js";

/** The root folder agents can browse on a phone. */
export const DEFAULT_PHONE_PATH = "/sdcard";
/** The default folder on the phone for files copied there. */
export const DEFAULT_PHONE_DOWNLOAD_PATH = "/sdcard/Download";
/** The only folder on this PC that agents can read and write through file actions. */
export const AGENT_FOLDER_NAME = "Ghosthands";

export const MAX_LIST_ENTRIES = 500;
export const MAX_TEXT_FILE_BYTES = 200 * 1024;
export const MAX_IMAGE_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_COPY_FILE_BYTES = 2 * 1024 * 1024 * 1024;
const DEFAULT_FILE_CHECK_MS = 1000;
/** How long a stopped copy waits for adb to exit, so its half-written file is free to remove. */
const STOP_WAIT_MS = 2000;

export interface FileEntry {
  readonly name: string;
  readonly path: string;
  readonly kind: "file" | "directory";
  readonly size?: number;
  readonly modified?: string;
}

export interface ListFilesResult {
  readonly device: Device;
  readonly path: string;
  readonly entries: readonly FileEntry[];
  readonly truncated: boolean;
}

export type ReadFileResult =
  | {
      readonly device: Device;
      readonly path: string;
      readonly kind: "text";
      readonly text: string;
      readonly size: number;
    }
  | {
      readonly device: Device;
      readonly path: string;
      readonly kind: "image";
      readonly mimeType: string;
      readonly data: Uint8Array;
      readonly size: number;
    };

export interface CopyFileResult {
  readonly device: Device;
  readonly path: string;
  readonly name: string;
  readonly size: number;
}

export interface CopyFileToPhoneRequest {
  readonly file?: string | undefined;
  readonly text?: string | undefined;
  readonly name?: string | undefined;
  readonly path?: string | undefined;
  readonly overwrite?: boolean | undefined;
}

/** Cancellation and liveness checks passed in by the hub for one running file action. */
export interface FileTransferControl {
  readonly signal?: AbortSignal | undefined;
  readonly assertAvailable?: (() => Promise<void>) | undefined;
}

export interface PhoneFilesOptions {
  readonly runAdb: AdbRunner;
  /** The user's Downloads folder (app.getPath("downloads")). */
  readonly downloadsDir?: string | undefined;
  /** Injectable for tests; defaults to a real timer. */
  readonly sleep?: ((ms: number) => Promise<void>) | undefined;
  readonly pollMs?: number | undefined;
}

const RESERVED_DEVICE_NAME = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$)$/i;

function isReservedDeviceName(name: string): boolean {
  const base = name.split(".")[0] ?? "";
  return RESERVED_DEVICE_NAME.test(base.trimEnd());
}

function hasControlCharacter(name: string): boolean {
  return Array.from(name).some((char) => {
    const code = char.charCodeAt(0);
    return code < 32 || code === 127;
  });
}

/**
 * True for a plain file name inside the agent folder: no folders, drive letters, `..`,
 * Windows device names, trailing dots or spaces, or alternate data streams (`:`).
 */
export function isPlainPcFileName(name: string): boolean {
  if (name.length === 0 || name.length > 255) return false;
  if (name === "." || name === ".." || name.includes("..")) return false;
  if (/[\\/:*?"<>|]/.test(name)) return false;
  if (hasControlCharacter(name)) return false;
  if (/[. ]$/.test(name)) return false;
  if (name.startsWith(" ")) return false;
  if (isReservedDeviceName(name)) return false;
  return true;
}

function replaceUnsafeNameCharacters(value: string): string {
  let result = "";
  for (const char of value) {
    const code = char.charCodeAt(0);
    const unsafe = code < 32 || code === 127 || "\\/:*?\"<>|".includes(char);
    result += unsafe ? "_" : char;
  }
  return result;
}

/** Makes a phone file name safe to create inside the agent folder on Windows, macOS or Linux. */
export function sanitizePcFileName(raw: string): string {
  let name = replaceUnsafeNameCharacters(raw)
    .replace(/^ +/g, "")
    .replace(/[. ]+$/g, "")
    .replace(/\.{2,}/g, ".");
  if (name === "" || name === "." || name === "..") name = "file";
  if (isReservedDeviceName(name)) name = `_${name}`;
  if (name.length > 200) {
    const dot = name.lastIndexOf(".");
    const extension = dot > 0 && name.length - dot <= 20 ? name.slice(dot) : "";
    const stem = extension === "" ? name : name.slice(0, dot);
    name = `${stem.slice(0, Math.max(1, 200 - extension.length))}${extension}`;
    name = name.replace(/[. ]+$/g, "");
    if (name === "" || name === "." || name === "..") name = "file";
    if (isReservedDeviceName(name)) name = `_${name}`;
  }
  return isPlainPcFileName(name) ? name : "file";
}

/** Refuses a file name that is not a plain file name inside the Ghosthands folder. */
export function assertPlainPcFileName(name: string, field: string): void {
  if (!isPlainPcFileName(name)) {
    throw new AgentError(
      `Use a plain file name for ${field}: no folders, drive letters, '..', ':' or Windows device names such as CON or NUL, and no trailing dot or space.`,
    );
  }
}

function assertAndroidPath(path: string): void {
  if (!isSafeAndroidPath(path)) {
    throw new AgentError("Use a path under /sdcard with no .. segments or control characters.");
  }
}

/** A name for a copy that is not finished yet. */
function partName(): string {
  return `.ghosthands-${randomUUID()}.part`;
}

function pathExists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

function isWithin(base: string, candidate: string): boolean {
  const rel = relative(base, candidate);
  if (rel === "") return true;
  if (isAbsolute(rel)) return false;
  return rel !== ".." && !rel.startsWith(`..${sep}`);
}

/** Picks a free name in a folder. A collision adds " (2)", then " (3)". */
export function uniquePcName(name: string, exists: (candidate: string) => boolean): string {
  if (!exists(name)) return name;
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";
  for (let n = 2; ; n++) {
    const candidate = `${stem} (${n})${extension}`;
    if (!exists(candidate)) return candidate;
  }
}

function uniqueNameInFolder(folder: string, name: string): string {
  return uniquePcName(name, (candidate) => pathExists(join(folder, candidate)));
}

function abortReason(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  if (reason instanceof Error) return reason;
  if (typeof reason === "string" && reason !== "") return new AgentError(reason);
  return new AgentError("The file copy was stopped.");
}

/** Wraps an adb runner so an abort stops adb and then the wait, at the latest after STOP_WAIT_MS. */
export function withAbortSignal(run: AdbRunner, signal: AbortSignal): AdbRunner {
  return (args, options) =>
    new Promise<Buffer>((resolve, reject) => {
      if (signal.aborted) {
        reject(abortReason(signal));
        return;
      }
      let settled = false;
      let stopTimer: ReturnType<typeof setTimeout> | undefined;
      const finish = (action: () => void): void => {
        if (settled) return;
        settled = true;
        clearTimeout(stopTimer);
        signal.removeEventListener("abort", onAbort);
        action();
      };
      const onAbort = (): void => {
        stopTimer = setTimeout(() => finish(() => reject(abortReason(signal))), STOP_WAIT_MS);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      let pending: Promise<Buffer>;
      try {
        pending = run(args, { ...options, signal });
      } catch (error) {
        finish(() => reject(error));
        return;
      }
      pending.then(
        (value) => {
          finish(() => {
            if (signal.aborted) reject(abortReason(signal));
            else resolve(value);
          });
        },
        (error: unknown) => {
          finish(() => {
            if (signal.aborted) reject(abortReason(signal));
            else reject(error);
          });
        },
      );
    });
}

function fileError(error: unknown, context: string): Error {
  if (error instanceof AgentError) return error;
  const detail = error instanceof Error ? error.message.trim() : String(error);
  return new AgentError(detail === "" ? context : `${context} ${detail}`);
}

/**
 * File tools for agents. Files on this PC stay inside <Downloads>/Ghosthands and phone paths stay
 * under /sdcard. Every operation can be stopped by pause, a disconnect or an adb timeout, and a
 * half-written copy is removed.
 */
export class PhoneFiles {
  private readonly pollMs: number;

  constructor(private readonly options: PhoneFilesOptions) {
    this.pollMs = options.pollMs ?? DEFAULT_FILE_CHECK_MS;
  }

  /** The real path of the agent folder, created if needed, with symlinks resolved. */
  agentFolder(): string {
    const downloads = this.options.downloadsDir;
    if (downloads === undefined || downloads.trim() === "") {
      throw new AgentError("The Downloads folder isn't available, so agents can't use the PC folder. Ask the user to check Downloads.");
    }
    try {
      mkdirSync(downloads, { recursive: true });
      const realDownloads = realpathSync(downloads);
      const folder = join(realDownloads, AGENT_FOLDER_NAME);
      mkdirSync(folder, { recursive: true });
      const realFolder = realpathSync(folder);
      if (!isWithin(realDownloads, realFolder)) {
        throw new AgentError(
          `The ${AGENT_FOLDER_NAME} folder in Downloads links outside Downloads. Remove that link and try again.`,
        );
      }
      return realFolder;
    } catch (error) {
      if (error instanceof AgentError) throw error;
      throw fileError(error, "Could not open the Ghosthands folder in Downloads.");
    }
  }

  async listFiles(
    device: Device,
    path: string = DEFAULT_PHONE_PATH,
    control?: FileTransferControl,
  ): Promise<ListFilesResult> {
    return await this.runTransfer(control, async (run) => {
      assertAndroidPath(path);
      let entries: readonly DeviceFileEntry[];
      try {
        entries = await listAndroidDir(run, device.serial, path);
      } catch (error) {
        throw fileError(
          error,
          `Could not list ${path} on ${displayName(device)}. Check that the folder exists under /sdcard and that the phone is connected.`,
        );
      }
      const truncated = entries.length > MAX_LIST_ENTRIES;
      return {
        device,
        path,
        entries: entries.slice(0, MAX_LIST_ENTRIES).map((entry) => ({
          name: entry.name,
          path: entry.path,
          kind: entry.kind,
          ...(entry.size === undefined ? {} : { size: entry.size }),
          ...(entry.modified === undefined ? {} : { modified: entry.modified }),
        })),
        truncated,
      };
    });
  }

  async readFile(device: Device, path: string, control?: FileTransferControl): Promise<ReadFileResult> {
    return await this.runTransfer(control, async (run) => {
      assertAndroidPath(path);
      const entry = await this.findPhoneEntry(run, device, path);
      if (entry.kind === "directory") {
        throw new AgentError(`${path} is a folder, not a file. Use list_files to see what is inside it.`);
      }
      if (entry.size === undefined) {
        throw new AgentError(
          `Could not check the size of ${path} before reading it. Use copy_file_to_pc to copy the file to the PC.`,
        );
      }
      const kind = previewFileKind(path);
      if (kind === "other") {
        throw new AgentError(
          `read_file returns text files and images. Use copy_file_to_pc to copy ${path} to the PC instead.`,
        );
      }
      if (kind === "text") {
        if (entry.size > MAX_TEXT_FILE_BYTES) {
          throw new AgentError(
            `${path} is ${entry.size} bytes. read_file returns text up to 200 KB. Use copy_file_to_pc to copy it to the PC.`,
          );
        }
        let data: Buffer;
        try {
          data = await readAndroidHead(run, device.serial, path, entry.size);
        } catch (error) {
          throw fileError(error, `Could not read ${path} from ${displayName(device)}.`);
        }
        if (data.length > MAX_TEXT_FILE_BYTES) {
          throw new AgentError(
            `${path} is larger than 200 KB. Use copy_file_to_pc to copy it to the PC.`,
          );
        }
        if (data.includes(0)) {
          throw new AgentError(
            `${path} looks like a binary file, not text. Use copy_file_to_pc to copy it to the PC.`,
          );
        }
        return { device, path, kind: "text", text: data.toString("utf8"), size: entry.size };
      }
      if (entry.size > MAX_IMAGE_FILE_BYTES) {
        throw new AgentError(
          `${path} is ${entry.size} bytes. read_file returns images up to 4 MB. Use copy_file_to_pc to copy it to the PC.`,
        );
      }
      let data: Buffer;
      try {
        data = await readAndroidFile(run, device.serial, path);
      } catch (error) {
        throw fileError(error, `Could not read ${path} from ${displayName(device)}.`);
      }
      if (data.length > MAX_IMAGE_FILE_BYTES) {
        throw new AgentError(`${path} is larger than 4 MB. Use copy_file_to_pc to copy it to the PC.`);
      }
      return {
        device,
        path,
        kind: "image",
        mimeType: imageMimeType(path),
        data,
        size: entry.size,
      };
    });
  }

  async copyFileToPc(device: Device, path: string, control?: FileTransferControl): Promise<CopyFileResult> {
    return await this.runTransfer(control, async (run) => {
      assertAndroidPath(path);
      const entry = await this.findPhoneEntry(run, device, path);
      if (entry.kind === "directory") {
        throw new AgentError(`${path} is a folder. copy_file_to_pc copies one file, not a folder.`);
      }
      if (entry.size === undefined) {
        throw new AgentError(
          `Could not check the size of ${path} before copying it. Use a regular file under /sdcard.`,
        );
      }
      if (entry.size > MAX_COPY_FILE_BYTES) {
        throw new AgentError(
          `${path} is ${entry.size} bytes. copy_file_to_pc copies files up to 2 GB.`,
        );
      }
      const folder = this.agentFolder();
      const safeName = sanitizePcFileName(fileBaseName(path));
      const tempPath = join(folder, partName());
      try {
        await pullAndroidPath(run, device.serial, path, tempPath);
        if (!pathExists(tempPath)) writeFileSync(tempPath, "");
        const realTemp = realpathSync(tempPath);
        if (!isWithin(folder, realTemp)) {
          try {
            unlinkSync(realTemp);
          } catch {
            // Keep the security error even if cleanup fails.
          }
          throw new AgentError(
            `The copy of ${path} landed outside the Ghosthands folder. Remove links there and try again.`,
          );
        }
        const finalName = uniqueNameInFolder(folder, safeName);
        const finalPath = join(folder, finalName);
        renameSync(realTemp, finalPath);
        return { device, path: finalPath, name: finalName, size: entry.size };
      } catch (error) {
        try {
          if (pathExists(tempPath)) unlinkSync(tempPath);
        } catch {
          // Best effort cleanup of the half-written file.
        }
        throw fileError(error, `Could not copy ${path} from ${displayName(device)} to the PC.`);
      }
    });
  }

  async copyFileToPhone(
    device: Device,
    request: CopyFileToPhoneRequest,
    control?: FileTransferControl,
  ): Promise<CopyFileResult> {
    return await this.runTransfer(control, async (run) => {
      const targetDir = request.path ?? DEFAULT_PHONE_DOWNLOAD_PATH;
      assertAndroidPath(targetDir);
      const hasFile = request.file !== undefined;
      const hasText = request.text !== undefined;
      if (hasFile === hasText) throw new AgentError("Give either file, or text with name.");
      if (hasFile && request.name !== undefined) throw new AgentError("Give either file, or text with name.");
      if (hasText && request.name === undefined) throw new AgentError("Give name with text so the file has a name on the phone.");
      const targetName = hasFile ? request.file : request.name;
      if (targetName === undefined) throw new AgentError("Give file, or text with name.");
      assertPlainPcFileName(targetName, hasFile ? "file" : "name");

      const remotePath = deviceJoin(targetDir, targetName);
      let entries: readonly DeviceFileEntry[];
      try {
        entries = await listAndroidDir(run, device.serial, targetDir);
      } catch (error) {
        throw fileError(
          error,
          `Could not list ${targetDir} on ${displayName(device)}. Check that the folder exists under /sdcard and that the phone is connected.`,
        );
      }
      const existing = entries.find((entry) => entry.name === targetName);
      if (existing !== undefined) {
        if (existing.kind === "directory") {
          throw new AgentError(`A folder named ${targetName} already exists at ${targetDir}. Choose another name.`);
        }
        if (request.overwrite !== true) {
          throw new AgentError(
            `A file named ${targetName} already exists at ${remotePath}. Pass overwrite: true to replace it.`,
          );
        }
      }
      const folder = this.agentFolder();
      let sourcePath: string;
      let localTemp: string | undefined;
      let size: number;
      if (hasFile) {
        const source = this.resolveAgentSource(folder, targetName);
        if (source.size > MAX_COPY_FILE_BYTES) {
          throw new AgentError(`${targetName} is ${source.size} bytes. Files copied to the phone must be 2 GB or smaller.`);
        }
        sourcePath = source.path;
        size = source.size;
      } else {
        const text = request.text ?? "";
        localTemp = join(folder, partName());
        sourcePath = localTemp;
        try {
          writeFileSync(localTemp, text, { encoding: "utf8", flag: "wx" });
        } catch (error) {
          throw fileError(error, `Could not write ${targetName} in the Ghosthands folder.`);
        }
        size = Buffer.byteLength(text, "utf8");
      }

      // The copy gets its real name only once it is complete, so a stopped copy never damages a file.
      const remoteTemp = deviceJoin(targetDir, partName());
      try {
        await pushAndroidPath(run, device.serial, sourcePath, remoteTemp);
        await moveAndroidFile(run, device.serial, remoteTemp, remotePath, request.overwrite === true);
        return { device, path: remotePath, name: targetName, size };
      } catch (error) {
        try {
          await removeAndroidFile(this.options.runAdb, device.serial, remoteTemp);
        } catch {
          // Best effort cleanup of a half-written file on the phone.
        }
        throw fileError(error, `Could not copy ${targetName} to ${remotePath} on ${displayName(device)}.`);
      } finally {
        if (localTemp !== undefined) {
          try {
            unlinkSync(localTemp);
          } catch {
            // Best effort cleanup of the temporary local file.
          }
        }
      }
    });
  }

  private resolveAgentSource(folder: string, fileName: string): { readonly path: string; readonly size: number } {
    const candidate = join(folder, fileName);
    if (!pathExists(candidate)) {
      throw new AgentError(
        `No file named ${fileName} is in ${folder}. Put a plain file there first, then try again.`,
      );
    }
    let real: string;
    try {
      real = realpathSync(candidate);
    } catch (error) {
      throw fileError(error, `Could not open ${fileName} in the Ghosthands folder.`);
    }
    if (!isWithin(folder, real)) {
      throw new AgentError(
        `${fileName} links outside the Ghosthands folder. Only files inside that folder can be copied.`,
      );
    }
    const stat = statSync(real);
    if (!stat.isFile()) throw new AgentError(`${fileName} is not a file.`);
    return { path: real, size: stat.size };
  }

  private async findPhoneEntry(run: AdbRunner, device: Device, path: string): Promise<DeviceFileEntry> {
    const parent = deviceParent(path);
    if (parent === path) {
      throw new AgentError(`${path} is a folder, not a file. Pass a file path under /sdcard.`);
    }
    const name = fileBaseName(path);
    let entries: readonly DeviceFileEntry[];
    try {
      entries = await listAndroidDir(run, device.serial, parent);
    } catch (error) {
      throw fileError(
        error,
        `Could not check ${path} on ${displayName(device)}. Check that the folder exists under /sdcard and that the phone is connected.`,
      );
    }
    const entry = entries.find((candidate) => candidate.name === name);
    if (entry === undefined) {
      throw new AgentError(`No file ${path} was found on ${displayName(device)}. Check the path with list_files.`);
    }
    return entry;
  }

  private async runTransfer<T>(
    control: FileTransferControl | undefined,
    work: (run: AdbRunner) => Promise<T>,
  ): Promise<T> {
    const controller = new AbortController();
    const external = control?.signal;
    const forward = (): void => {
      controller.abort(external?.reason ?? new AgentError("The file copy was stopped."));
    };
    if (external !== undefined) {
      if (external.aborted) forward();
      else external.addEventListener("abort", forward, { once: true });
    }
    const monitor = async (): Promise<void> => {
      try {
        while (!controller.signal.aborted) {
          await this.delay(this.pollMs, controller.signal);
          if (controller.signal.aborted) return;
          await control?.assertAvailable?.();
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          controller.abort(error instanceof Error ? error : new AgentError(String(error)));
        }
      }
    };
    if (control?.assertAvailable !== undefined) void monitor();
    try {
      if (controller.signal.aborted) throw abortReason(controller.signal);
      const result = await work(withAbortSignal(this.options.runAdb, controller.signal));
      if (controller.signal.aborted) throw abortReason(controller.signal);
      return result;
    } finally {
      if (external !== undefined) external.removeEventListener("abort", forward);
      if (!controller.signal.aborted) {
        controller.abort(new AgentError("The file operation finished."));
      }
    }
  }

  private delay(ms: number, signal: AbortSignal): Promise<void> {
    if (this.options.sleep !== undefined) return this.options.sleep(ms);
    return new Promise<void>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      function finish(): void {
        if (timer !== undefined) clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        resolve();
      }
      function onAbort(): void {
        finish();
      }
      if (signal.aborted) {
        resolve();
        return;
      }
      timer = setTimeout(finish, ms);
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }
}
