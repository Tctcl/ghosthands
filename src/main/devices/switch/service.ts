import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import {
  SWITCH_HBMENU_FILE,
  SWITCH_HOMEBREW_FIX_ID,
  SWITCH_OVERRIDE_CONFIG_PATH,
  SWITCH_PATHS,
  isSafeRelativePath,
  isSafeSwitchRemotePath,
  switchIpSchema,
  switchInstallErrorMessage,
  type SwitchActionResult,
  type SwitchCapabilities,
  type SwitchChooseFilesResult,
  type SwitchChooseFolderResult,
  type SwitchFileListResult,
  type SwitchInputAction,
  type SwitchNetworkInstallResult,
  type SwitchProject,
  type SwitchScreenshotResult,
  type SwitchSdInstallResult,
  type SwitchSigpatchInstallInput,
  type SwitchSigpatchMetadata,
  type SwitchSigpatchResult,
  type SwitchTransferResult,
  type SwitchUpdateCheck,
} from "../../../shared/switch.js";
import type { DoctorCheck, DoctorFixOutcome } from "../../../shared/devices.js";
import { formatBytes } from "../../rescue/files.js";
import { buildSwitchDoctorChecks } from "./doctor.js";
import { FtpClient } from "./ftp.js";
import { mergeHomebrewOverrideConfig } from "./homebrew.js";
import {
  findLanAddress,
  sendAwooUrlList,
  startNetworkInstallServer,
  type NetworkInstallFile,
} from "./network-install.js";
import { probeSwitch } from "./probe.js";
import {
  checkSwitchUpdates,
  downloadSwitchAsset,
  fetchGitHubJson,
  fetchLatestHbmenuRelease,
  fetchLatestSwitchRelease,
  planAtmosphereSdFiles,
  planHekateSdFiles,
  writeSwitchSdFiles,
  type AssetFetcher,
  type JsonFetcher,
} from "./releases.js";
import { checkSigpatchTargets, planSigpatchSdFiles } from "./sigpatches.js";
import { SysBotbaseClient, jpegSize } from "./sys-botbase.js";
import { openNodeSocket, type SocketOpener } from "./tcp.js";

/** Main-process Switch operations used by both the hub (agents) and IPC (the window). */

export interface SwitchServiceOptions {
  readonly chooseFolder: () => Promise<SwitchChooseFolderResult>;
  readonly chooseFiles?: () => Promise<SwitchChooseFilesResult>;
  readonly open?: SocketOpener;
  readonly fetchJson?: JsonFetcher;
  readonly fetchAsset?: AssetFetcher;
  readonly timeoutMs?: number;
  readonly now?: () => Date;
  readonly log?: (line: string) => void;
  /** LAN address to bind the install HTTP server to. Defaults to this PC's private IPv4 address. */
  readonly lanAddress?: string;
  readonly networkInstallTimeoutMs?: number;
  /** Installed console firmware, when known, for sigpatch target checks. */
  readonly installedFirmwareVersion?: string;
  /** Installed Atmosphere version, when known, for sigpatch target checks. */
  readonly installedAtmosphereVersion?: string;
  readonly sleep?: (ms: number) => Promise<void>;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function resolveInside(rootFolder: string, relativePath: string): string {
  if (!isSafeRelativePath(relativePath)) {
    throw new Error("Use a relative path inside the folder the user chose, with no leading slash or .. segments.");
  }
  const root = resolve(rootFolder);
  const target = resolve(root, ...relativePath.split("/"));
  const rel = relative(root, target);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error("That path is outside the folder the user chose. Pick a folder first, then use a relative path.");
  }
  return target;
}

function assertNoSymlinkParents(rootFolder: string, target: string): void {
  let current = resolve(rootFolder);
  const parts = relative(current, target).split(sep).filter((part) => part !== "");
  for (const part of parts) {
    current = resolve(current, part);
    if (!existsSync(current)) return;
    if (lstatSync(current).isSymbolicLink()) {
      throw new Error(
        `The chosen folder contains a symbolic link at ${relative(rootFolder, current)}. Ghosthands will not write through it.`,
      );
    }
  }
}

function writeLocalFile(rootFolder: string, relativePath: string, data: Buffer): string {
  const target = resolveInside(rootFolder, relativePath);
  mkdirSync(resolve(rootFolder), { recursive: true });
  assertNoSymlinkParents(rootFolder, target);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, data);
  return target;
}

function remoteJoin(parent: string, name: string): string {
  if (parent === "/") return `/${name}`;
  return `${parent.replace(/\/+$/, "")}/${name}`;
}

function assertRemote(remotePath: string): void {
  if (!isSafeSwitchRemotePath(remotePath)) {
    throw new Error("Use an absolute Switch path such as /switch or /Nintendo/Album, with no .. segments.");
  }
}

function relativeBaseName(path: string): string {
  const parts = path.split("/").filter((part) => part !== "");
  return parts.at(-1) ?? "";
}

const MAX_SIGPATCH_ARCHIVE_BYTES = 128 * 1024 * 1024;
const defaultSleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

async function downloadUserArchive(
  url: string,
  fetchAsset: AssetFetcher | undefined,
  timeoutMs = 120_000,
): Promise<Buffer> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("That is not a valid URL. Paste the full https:// address of the sigpatch zip.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Use an https:// URL for the sigpatch zip, or pick a local zip in the SD folder.");
  }
  const fetchImpl = fetchAsset ?? globalThis.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { signal: controller.signal, redirect: "follow" });
    if (!response.ok) {
      throw new Error(`The download failed with status ${response.status}. Check the URL and internet connection, then try again.`);
    }
    const lengthHeader = response.headers.get("content-length");
    if (lengthHeader !== null) {
      const length = Number(lengthHeader);
      if (Number.isFinite(length) && length > MAX_SIGPATCH_ARCHIVE_BYTES) {
        throw new Error(`The zip is larger than ${MAX_SIGPATCH_ARCHIVE_BYTES / (1024 * 1024)} MB.`);
      }
    }
    const body = Buffer.from(await response.arrayBuffer());
    if (body.length > MAX_SIGPATCH_ARCHIVE_BYTES) {
      throw new Error(`The zip is larger than ${MAX_SIGPATCH_ARCHIVE_BYTES / (1024 * 1024)} MB.`);
    }
    return body;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("The download timed out. Check your internet connection and try again.", { cause: error });
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export class SwitchService {
  private folder: string | undefined;
  private installedAtmosphereVersion: string | undefined;
  private installedFirmwareVersion: string | undefined;
  private installedSigpatch: SwitchSigpatchMetadata | undefined;
  private pickedInstallFiles: string[] = [];
  private readonly open: SocketOpener;
  private readonly timeoutMs: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly options: SwitchServiceOptions) {
    this.open = options.open ?? openNodeSocket;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.installedAtmosphereVersion = options.installedAtmosphereVersion;
    this.installedFirmwareVersion = options.installedFirmwareVersion;
    this.sleep = options.sleep ?? defaultSleep;
  }

  folderPath(): string | undefined {
    return this.folder;
  }

  async chooseFolder(): Promise<SwitchChooseFolderResult> {
    const picked = await this.options.chooseFolder();
    if (picked.ok) this.folder = picked.path;
    return picked;
  }

  async chooseInstallFiles(): Promise<SwitchChooseFilesResult> {
    if (this.options.chooseFiles === undefined) {
      return { ok: false, error: "Choosing install files is not available in this Ghosthands build." };
    }
    try {
      const picked = await this.options.chooseFiles();
      if (picked.ok) this.pickedInstallFiles = picked.files.map((file) => file.path);
      return picked;
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  private requireFolder(): string {
    if (this.folder === undefined) {
      throw new Error("Choose a folder in Ghosthands first. Agents cannot choose a PC folder.");
    }
    return this.folder;
  }

  private ftp(host: string): FtpClient {
    return new FtpClient({
      host: switchIpSchema.parse(host),
      timeoutMs: Math.min(this.timeoutMs, 10_000),
      open: this.open,
    });
  }

  private async withFtp<T>(host: string, work: (ftp: FtpClient) => Promise<T>): Promise<T> {
    const ftp = this.ftp(host);
    try {
      await ftp.connect();
      return await work(ftp);
    } finally {
      await ftp.close().catch(() => undefined);
    }
  }

  async probe(host: string): Promise<SwitchCapabilities> {
    const capabilities = await probeSwitch({ host, open: this.open, timeoutMs: 2_500 });
    if (capabilities.probe.atmosphereVersion !== undefined) {
      this.installedAtmosphereVersion = capabilities.probe.atmosphereVersion;
    }
    return capabilities;
  }

  async screenshot(host: string): Promise<SwitchScreenshotResult> {
    try {
      const client = new SysBotbaseClient({ host, open: this.open, timeoutMs: 4_000, screenshotTimeoutMs: 8_000 });
      const jpeg = await client.pixelPeek();
      const size = jpegSize(jpeg);
      if (size === undefined) return { ok: false, error: "sys-botbase returned a screenshot with no readable size. Try again." };
      return { ok: true, jpeg, size };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  async input(host: string, action: SwitchInputAction): Promise<SwitchActionResult> {
    try {
      const client = new SysBotbaseClient({ host, open: this.open, timeoutMs: 4_000 });
      switch (action.kind) {
        case "tap":
          if (action.x === undefined || action.y === undefined) throw new Error("A tap needs x and y.");
          await client.click(action.x, action.y);
          return { ok: true, message: `Tapped (${action.x}, ${action.y}) on the Switch.` };
        case "touch":
          if (action.x === undefined || action.y === undefined) throw new Error("A touch needs x and y.");
          await client.touch(action.x, action.y);
          return { ok: true, message: `Touched (${action.x}, ${action.y}) on the Switch.` };
        case "button_press":
          if (action.button === undefined) throw new Error("A button press needs a button name.");
          await client.press(action.button);
          return { ok: true, message: `Pressed ${action.button.toUpperCase()} on the Switch.` };
        case "button_release":
          if (action.button === undefined) throw new Error("A button release needs a button name.");
          await client.release(action.button);
          return { ok: true, message: `Released ${action.button.toUpperCase()} on the Switch.` };
        case "stick": {
          if (action.x === undefined || action.y === undefined) throw new Error("A stick move needs x and y.");
          const stick = action.stick ?? "left";
          await client.setStick(stick, action.x, action.y);
          return { ok: true, message: `Moved the ${stick} stick to (${action.x}, ${action.y}).` };
        }
      }
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  async releaseCheck(host?: string): Promise<SwitchUpdateCheck> {
    let atmosphereVersion = this.installedAtmosphereVersion;
    if (host !== undefined && host.trim() !== "") {
      try {
        const capabilities = await this.probe(host);
        if (capabilities.probe.atmosphereVersion !== undefined) {
          atmosphereVersion = capabilities.probe.atmosphereVersion;
        }
      } catch {
        // The release check still works without a reachable console.
      }
    }
    return checkSwitchUpdates({
      fetchJson: this.options.fetchJson ?? fetchGitHubJson,
      ...(atmosphereVersion === undefined &&
      this.installedFirmwareVersion === undefined &&
      this.installedSigpatch === undefined
        ? {}
        : {
            installed: {
              ...(atmosphereVersion === undefined ? {} : { atmosphereVersion }),
              ...(this.installedFirmwareVersion === undefined
                ? {}
                : { firmwareVersion: this.installedFirmwareVersion }),
              ...(this.installedSigpatch?.atmosphereVersion === undefined
                ? {}
                : { sigpatchAtmosphereVersion: this.installedSigpatch.atmosphereVersion }),
              ...(this.installedSigpatch?.firmwareVersion === undefined
                ? {}
                : { sigpatchFirmwareVersion: this.installedSigpatch.firmwareVersion }),
            },
          }),
      ...(this.options.now === undefined ? {} : { now: this.options.now }),
    });
  }

  async installSd(project: SwitchProject): Promise<SwitchSdInstallResult> {
    let root: string;
    try {
      root = this.requireFolder();
      const release = await fetchLatestSwitchRelease(project, {
        fetchJson: this.options.fetchJson ?? fetchGitHubJson,
      });
      const assetOptions =
        this.options.fetchAsset === undefined ? {} : { fetch: this.options.fetchAsset };
      const archive = await downloadSwitchAsset(release.archive, assetOptions);
      const payload =
        release.payload === undefined
          ? undefined
          : await downloadSwitchAsset(release.payload, assetOptions);
      const files =
        project === "atmosphere"
          ? planAtmosphereSdFiles(archive, payload)
          : planHekateSdFiles(archive, payload);
      const written = writeSwitchSdFiles(root, files);
      if (project === "atmosphere") this.installedAtmosphereVersion = release.version;
      const label = project === "atmosphere" ? "Atmosphere" : "Hekate";
      return {
        ok: true,
        version: release.version,
        files: written,
        message: `Installed ${label} ${release.version} into the chosen SD folder (${written.length} file${written.length === 1 ? "" : "s"}).`,
      };
    } catch (error) {
      return { ok: false, error: switchInstallErrorMessage(error) };
    }
  }

  async listFiles(host: string, remotePath: string): Promise<SwitchFileListResult> {
    try {
      assertRemote(remotePath);
      const entries = await this.withFtp(host, (ftp) => ftp.list(remotePath));
      return { ok: true, path: remotePath, entries };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  async copyFromSwitch(host: string, remotePath: string, localRelative: string): Promise<SwitchTransferResult> {
    try {
      assertRemote(remotePath);
      const root = this.requireFolder();
      const target = resolveInside(root, localRelative);
      const data = await this.withFtp(host, (ftp) => ftp.downloadBuffer(remotePath));
      writeLocalFile(root, localRelative, data);
      return {
        ok: true,
        files: 1,
        bytes: data.length,
        message: `Copied ${relativeBaseName(remotePath)} to ${relative(root, target)} (${formatBytes(data.length)}).`,
      };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  async copyToSwitch(host: string, localRelative: string, remotePath: string): Promise<SwitchTransferResult> {
    try {
      const root = this.requireFolder();
      const source = resolveInside(root, localRelative);
      const stats = statSync(source);
      if (!stats.isFile()) throw new Error(`${localRelative} is not a file in the chosen folder.`);
      if (stats.size > 512 * 1024 * 1024) throw new Error("That file is larger than 512 MB. Copy it with another tool.");
      const finalRemote = remotePath.endsWith("/") ? remoteJoin(remotePath.replace(/\/+$/, ""), relativeBaseName(localRelative)) : remotePath;
      assertRemote(finalRemote);
      const data = readFileSync(source);
      await this.withFtp(host, async (ftp) => {
        const parent = finalRemote.slice(0, finalRemote.lastIndexOf("/")) || "/";
        if (parent !== "/") await ftp.makeDirectory(parent);
        await ftp.upload(finalRemote, data);
      });
      return {
        ok: true,
        files: 1,
        bytes: data.length,
        message: `Copied ${localRelative} to ${finalRemote} (${formatBytes(data.length)}).`,
      };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  async installHomebrew(host: string, localRelative: string): Promise<SwitchTransferResult> {
    try {
      if (!localRelative.toLowerCase().endsWith(".nro")) {
        throw new Error("Only homebrew .nro files can be installed into /switch/.");
      }
      const root = this.requireFolder();
      const source = resolveInside(root, localRelative);
      const stats = statSync(source);
      if (!stats.isFile()) throw new Error(`${localRelative} is not a file in the chosen folder.`);
      const name = relativeBaseName(localRelative);
      const remote = `${SWITCH_PATHS.homebrew}/${name}`;
      assertRemote(remote);
      const data = readFileSync(source);
      await this.withFtp(host, async (ftp) => {
        await ftp.makeDirectory(SWITCH_PATHS.homebrew);
        await ftp.upload(remote, data);
      });
      return {
        ok: true,
        files: 1,
        bytes: data.length,
        message: `Installed ${name} into /switch/ (${formatBytes(data.length)}).`,
      };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  private async downloadTree(
    ftp: FtpClient,
    remoteFolder: string,
    localFolder: string,
    root: string,
    depth: number,
    counts: { files: number; bytes: number },
  ): Promise<void> {
    if (depth > 12) throw new Error("The folder is nested too deeply to copy safely.");
    const entries = await ftp.list(remoteFolder);
    for (const entry of entries) {
      if (entry.name.includes("/") || entry.name.includes("\\") || entry.name === "..") {
        throw new Error(`ftpd returned an unsafe file name: ${JSON.stringify(entry.name)}.`);
      }
      const localPath = `${localFolder}/${entry.name}`;
      if (entry.kind === "directory") {
        await this.downloadTree(ftp, entry.path, localPath, root, depth + 1, counts);
      } else {
        const chunks: Buffer[] = [];
        const bytes = await ftp.download(entry.path, (chunk) => {
          chunks.push(Buffer.from(chunk));
        });
        writeLocalFile(root, localPath, Buffer.concat(chunks, bytes));
        counts.files += 1;
        counts.bytes += bytes;
      }
    }
  }

  async backupSaves(host: string, remoteFolder: string = SWITCH_PATHS.saves, localFolder: string = SWITCH_PATHS.savesBackup): Promise<SwitchTransferResult> {
    try {
      assertRemote(remoteFolder);
      if (!isSafeRelativePath(localFolder)) throw new Error("Use a relative folder name inside the folder the user chose.");
      const root = this.requireFolder();
      resolveInside(root, localFolder);
      const counts = { files: 0, bytes: 0 };
      await this.withFtp(host, (ftp) =>
        this.downloadTree(ftp, remoteFolder, localFolder, root, 0, counts),
      );
      return {
        ok: true,
        files: counts.files,
        bytes: counts.bytes,
        message: `Backed up ${counts.files} save file${counts.files === 1 ? "" : "s"} (${formatBytes(counts.bytes)}) from ${remoteFolder} to ${localFolder}.`,
      };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  private async uploadTree(
    ftp: FtpClient,
    root: string,
    localDir: string,
    relativeDir: string,
    remoteFolder: string,
    depth: number,
    counts: { files: number; bytes: number },
    madeDirs: Set<string>,
  ): Promise<void> {
    if (depth > 12) throw new Error("The folder is nested too deeply to copy safely.");
    const dir = resolveInside(root, relativeDir);
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const localRelative = `${relativeDir}/${entry.name}`;
      const localPath = resolveInside(root, localRelative);
      if (lstatSync(localPath).isSymbolicLink()) {
        throw new Error(`The chosen folder contains a symbolic link at ${localRelative}. Ghosthands will not follow it.`);
      }
      const remotePath = remoteJoin(remoteFolder, entry.name);
      assertRemote(remotePath);
      if (entry.isDirectory()) {
        if (!madeDirs.has(remotePath)) {
          await ftp.makeDirectory(remotePath);
          madeDirs.add(remotePath);
        }
        await this.uploadTree(ftp, root, localPath, localRelative, remotePath, depth + 1, counts, madeDirs);
      } else if (entry.isFile()) {
        assertRemote(remotePath);
        const data = readFileSync(localPath);
        await ftp.upload(remotePath, data);
        counts.files += 1;
        counts.bytes += data.length;
      }
    }
  }

  async restoreSaves(host: string, localFolder: string = SWITCH_PATHS.savesBackup, remoteFolder: string = SWITCH_PATHS.saves): Promise<SwitchTransferResult> {
    try {
      assertRemote(remoteFolder);
      if (!isSafeRelativePath(localFolder)) throw new Error("Use a relative folder name inside the folder the user chose.");
      const root = this.requireFolder();
      const start = resolveInside(root, localFolder);
      if (!existsSync(start) || !statSync(start).isDirectory()) {
        throw new Error(`There is no ${localFolder} folder in the chosen folder. Back up saves first.`);
      }
      const counts = { files: 0, bytes: 0 };
      await this.withFtp(host, async (ftp) => {
        const dirs = new Set<string>([remoteFolder]);
        await this.uploadTree(ftp, root, start, localFolder, remoteFolder, 0, counts, dirs);
      });
      return {
        ok: true,
        files: counts.files,
        bytes: counts.bytes,
        message: `Restored ${counts.files} save file${counts.files === 1 ? "" : "s"} (${formatBytes(counts.bytes)}) from ${localFolder} to ${remoteFolder}.`,
      };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  async pullAlbum(host: string, localFolder: string = SWITCH_PATHS.albumBackup): Promise<SwitchTransferResult> {
    try {
      if (!isSafeRelativePath(localFolder)) throw new Error("Use a relative folder name inside the folder the user chose.");
      const root = this.requireFolder();
      resolveInside(root, localFolder);
      const counts = { files: 0, bytes: 0 };
      await this.withFtp(host, (ftp) =>
        this.downloadTree(ftp, SWITCH_PATHS.album, localFolder, root, 0, counts),
      );
      return {
        ok: true,
        files: counts.files,
        bytes: counts.bytes,
        message: `Copied ${counts.files} file${counts.files === 1 ? "" : "s"} (${formatBytes(counts.bytes)}) from ${SWITCH_PATHS.album} to ${localFolder}.`,
      };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  private installFilesFrom(localPaths: readonly string[] | undefined): NetworkInstallFile[] {
    if (localPaths !== undefined && localPaths.length > 0) {
      const root = this.requireFolder();
      return localPaths.map((localPath) => {
        if (!isSafeRelativePath(localPath)) {
          throw new Error("Use a relative path inside the folder the user chose, with no leading slash or .. segments.");
        }
        const target = resolveInside(root, localPath);
        assertNoSymlinkParents(root, target);
        const stats = statSync(target);
        if (!stats.isFile()) throw new Error(`${localPath} is not a file in the chosen folder.`);
        if (stats.size <= 0) throw new Error(`${localPath} is empty.`);
        return { name: relativeBaseName(localPath), path: target, size: stats.size };
      });
    }
    if (this.pickedInstallFiles.length === 0) {
      throw new Error("Pick the files to install in Ghosthands first. Agents cannot choose PC files.");
    }
    return this.pickedInstallFiles.map((filePath) => {
      const stats = statSync(filePath);
      if (!stats.isFile()) throw new Error(`${filePath} is not a file.`);
      if (stats.size <= 0) throw new Error(`${relativeBaseName(filePath.replaceAll("\\", "/"))} is empty.`);
      return { name: relativeBaseName(filePath.replaceAll("\\", "/")), path: filePath, size: stats.size };
    });
  }

  async networkInstall(host: string, localPaths?: readonly string[]): Promise<SwitchNetworkInstallResult> {
    let server: Awaited<ReturnType<typeof startNetworkInstallServer>> | undefined;
    try {
      const files = this.installFilesFrom(localPaths);
      if (files.length === 0) throw new Error("Pick at least one file to install.");
      const lan = this.options.lanAddress ?? findLanAddress();
      if (lan === undefined || lan.trim() === "") {
        throw new Error(
          "Ghosthands could not find a LAN IPv4 address on this PC. Connect the PC to the same network as the Switch and try again.",
        );
      }
      server = await startNetworkInstallServer({
        host: lan,
        files,
        timeoutMs: this.options.networkInstallTimeoutMs ?? 30 * 60 * 1000,
        ...(this.options.log === undefined ? {} : { onRequest: (line) => this.options.log?.(`[switch-install] ${line}`) }),
      });
      await sendAwooUrlList(switchIpSchema.parse(host), server.urls, this.open);
      const reason = await server.done;
      if (reason === "timeout") {
        return {
          ok: false,
          error: "The Switch installer did not finish or send DROP. Check that Awoo Installer or TinWoo is open on its network install screen, then try again.",
        };
      }
      const bytes = files.reduce((total, file) => total + file.size, 0);
      return {
        ok: true,
        files: files.length,
        bytes,
        message: `Served ${files.length} file${files.length === 1 ? "" : "s"} (${formatBytes(bytes)}) to the Switch installer over the local network.`,
      };
    } catch (error) {
      return { ok: false, error: switchInstallErrorMessage(error) };
    } finally {
      await server?.stop().catch(() => undefined);
    }
  }

  async installSigpatches(input: SwitchSigpatchInstallInput): Promise<SwitchSigpatchResult> {
    try {
      const root = this.requireFolder();
      if ((input.localPath === undefined) === (input.url === undefined)) {
        throw new Error("Give either a local sigpatch zip inside the chosen folder or an https:// URL, not both.");
      }
      let archive: Buffer;
      if (input.localPath !== undefined) {
        if (!isSafeRelativePath(input.localPath)) {
          throw new Error("Use a relative path inside the folder the user chose, with no leading slash or .. segments.");
        }
        const source = resolveInside(root, input.localPath);
        assertNoSymlinkParents(root, source);
        const stats = statSync(source);
        if (!stats.isFile()) throw new Error(`${input.localPath} is not a file in the chosen folder.`);
        if (stats.size > MAX_SIGPATCH_ARCHIVE_BYTES) {
          throw new Error(`The zip is larger than ${MAX_SIGPATCH_ARCHIVE_BYTES / (1024 * 1024)} MB.`);
        }
        archive = readFileSync(source);
      } else {
        archive = await downloadUserArchive(input.url ?? "", this.options.fetchAsset);
      }
      const plan = planSigpatchSdFiles(archive);
      let atmosphereVersion = this.installedAtmosphereVersion;
      if (input.host !== undefined && input.host.trim() !== "") {
        const capabilities = await this.probe(input.host);
        atmosphereVersion = capabilities.probe.atmosphereVersion ?? atmosphereVersion;
      }
      const targetError = checkSigpatchTargets(plan.metadata, {
        ...(atmosphereVersion === undefined ? {} : { atmosphereVersion }),
        ...(this.installedFirmwareVersion === undefined ? {} : { firmwareVersion: this.installedFirmwareVersion }),
      });
      if (targetError !== undefined) throw new Error(targetError);
      const written = writeSwitchSdFiles(root, plan.files);
      this.installedSigpatch = plan.metadata;
      const skippedText =
        plan.skipped === 0 ? "" : ` ${plan.skipped} file${plan.skipped === 1 ? "" : "s"} outside atmosphere/ were skipped.`;
      const targetText =
        plan.metadata.atmosphereVersion === undefined
          ? ""
          : ` Targets Atmosphere ${plan.metadata.atmosphereVersion}${plan.metadata.firmwareVersion === undefined ? "" : ` and firmware ${plan.metadata.firmwareVersion}`}.`;
      return {
        ok: true,
        files: written,
        skipped: plan.skipped,
        metadata: plan.metadata,
        message: `Installed ${written.length} sigpatch file${written.length === 1 ? "" : "s"} into atmosphere/.${skippedText}${targetText}`,
      };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  async fixHomebrew(): Promise<DoctorFixOutcome> {
    try {
      const root = this.requireFolder();
      const hbmenuPath = resolveInside(root, SWITCH_HBMENU_FILE);
      const hbmenuExists = existsSync(hbmenuPath) && statSync(hbmenuPath).isFile();
      if (!hbmenuExists) {
        const release = await fetchLatestHbmenuRelease({
          fetchJson: this.options.fetchJson ?? fetchGitHubJson,
        });
        const assetOptions = this.options.fetchAsset === undefined ? {} : { fetch: this.options.fetchAsset };
        const data = await downloadSwitchAsset(release.asset, assetOptions);
        writeSwitchSdFiles(root, [{ path: SWITCH_HBMENU_FILE, data }]);
      }
      const configPath = resolveInside(root, SWITCH_OVERRIDE_CONFIG_PATH);
      const existing = existsSync(configPath) && statSync(configPath).isFile() ? readFileSync(configPath, "utf8") : undefined;
      const merged = mergeHomebrewOverrideConfig(existing);
      writeSwitchSdFiles(root, [{ path: SWITCH_OVERRIDE_CONFIG_PATH, data: Buffer.from(merged, "utf8") }]);
      return {
        ok: true,
        message: hbmenuExists
          ? "Set the title takeover key to R in atmosphere/config/override_config.ini. Hold R while launching a game to open the homebrew menu in full-memory mode."
          : "Installed hbmenu.nro in the SD card root and set the title takeover key to R in atmosphere/config/override_config.ini. Hold R while launching a game to open the homebrew menu in full-memory mode.",
      };
    } catch (error) {
      return { ok: false, message: errorText(error) };
    }
  }

  async openHomebrewMenu(host: string): Promise<SwitchActionResult> {
    try {
      const client = new SysBotbaseClient({ host, open: this.open, timeoutMs: 4_000 });
      await client.press("R");
      try {
        await client.clickButton("HOME");
        await this.sleep(600);
        await client.clickButton("A");
        await this.sleep(800);
      } finally {
        await client.release("R");
      }
      return { ok: true, message: "Held R while launching the last game to open the homebrew menu." };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  async doctorChecks(host: string): Promise<readonly DoctorCheck[]> {
    const capabilities = await this.probe(host);
    let update: SwitchUpdateCheck | undefined;
    let updateError: string | undefined;
    try {
      update = await this.releaseCheck();
    } catch (error) {
      updateError = errorText(error);
    }
    const folder = this.folder;
    const folderChosen = folder !== undefined;
    let hbmenuPresent = false;
    let overrideConfig: string | undefined;
    if (folder !== undefined) {
      try {
        const hbmenuPath = resolveInside(folder, SWITCH_HBMENU_FILE);
        hbmenuPresent = existsSync(hbmenuPath) && statSync(hbmenuPath).isFile();
      } catch {
        hbmenuPresent = false;
      }
      try {
        const configPath = resolveInside(folder, SWITCH_OVERRIDE_CONFIG_PATH);
        if (existsSync(configPath) && statSync(configPath).isFile()) overrideConfig = readFileSync(configPath, "utf8");
      } catch {
        overrideConfig = undefined;
      }
    }
    return buildSwitchDoctorChecks({
      capabilities,
      ...(update === undefined ? {} : { update }),
      ...(updateError === undefined ? {} : { updateError }),
      folderChosen,
      hbmenuPresent,
      ...(overrideConfig === undefined ? {} : { overrideConfig }),
    });
  }

  async doctorRunCheck(host: string, checkId: string): Promise<DoctorCheck> {
    const checks = await this.doctorChecks(host);
    const check = checks.find((item) => item.id === checkId);
    if (check === undefined) {
      throw new Error(`Unknown Switch check ${checkId}. Use doctor_list to see the check ids.`);
    }
    return check;
  }

  async doctorFix(host: string, fixId: string): Promise<DoctorFixOutcome> {
    if (fixId !== SWITCH_HOMEBREW_FIX_ID) {
      throw new Error(`Unknown Switch fix ${fixId}. Use doctor_list to see the fix ids.`);
    }
    let outcome = await this.fixHomebrew();
    if (outcome.ok && host.trim() !== "") {
      try {
        outcome = { ...outcome, checks: await this.doctorChecks(host) };
      } catch {
        // The fix itself succeeded; checks can be refreshed later.
      }
    }
    return outcome;
  }
}
