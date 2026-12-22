import { get } from "node:https";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import {
  SWITCH_ONLINE_BAN_WARNING,
  SWITCH_RELEASE_REPOS,
  compareSwitchVersions,
  type SwitchProject,
  type SwitchReleaseAsset,
  type SwitchReleaseInfo,
  type SwitchUpdateCheck,
  type SwitchUpdateStatus,
} from "../../../shared/switch.js";
import { readZip, type ZipEntry } from "../../platform-tools/unzip.js";

/** Atmosphere and Hekate release lookup, size checks and safe SD card layout. */

export const MAX_RELEASE_ASSET_BYTES = 128 * 1024 * 1024;
const MAX_SD_TOTAL_BYTES = 200 * 1024 * 1024;
const ASSET_NAME_MAX = 200;

export class SwitchReleaseError extends Error {
  override name = "SwitchReleaseError";
}

export type JsonFetcher = (url: string) => Promise<unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads a JSON document from GitHub with a timeout. */
export const fetchGitHubJson: JsonFetcher = (url) =>
  new Promise<unknown>((resolvePayload, reject) => {
    const request = get(
      url,
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "Ghosthands",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        timeout: 15_000,
      },
      (response) => {
        const status = response.statusCode ?? 0;
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          body += chunk;
        });
        response.on("end", () => {
          if (status < 200 || status >= 300) {
            reject(new SwitchReleaseError(`GitHub answered with status ${status}. Check your internet connection and try again.`));
            return;
          }
          try {
            resolvePayload(JSON.parse(body) as unknown);
          } catch {
            reject(new SwitchReleaseError("GitHub returned an invalid response. Try again later."));
          }
        });
      },
    );
    request.on("timeout", () => {
      request.destroy(new SwitchReleaseError("The request to GitHub timed out. Check your internet connection and try again."));
    });
    request.on("error", (error) => {
      reject(
        new SwitchReleaseError(
          `Could not reach GitHub. Check your internet connection and try again. (${error.message})`,
        ),
      );
    });
  });

function safeAssetName(name: string): boolean {
  if (name.length === 0 || name.length > ASSET_NAME_MAX) return false;
  if (name === "." || name === "..") return false;
  if (name.includes("/") || name.includes("\\") || name.includes("\0")) return false;
  return !Array.from(name).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
}

function safeAssetUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && (parsed.hostname === "github.com" || parsed.hostname === "objects.githubusercontent.com");
  } catch {
    return false;
  }
}

function parseAsset(raw: unknown, what: string): SwitchReleaseAsset | undefined {
  if (!isRecord(raw)) return undefined;
  const name = raw["name"];
  const size = raw["size"];
  const url = raw["browser_download_url"];
  if (typeof name !== "string" || typeof url !== "string") return undefined;
  if (typeof size !== "number" || !Number.isInteger(size) || size <= 0) {
    throw new SwitchReleaseError(`${what} asset ${name} has an invalid size. Try again later.`);
  }
  if (size > MAX_RELEASE_ASSET_BYTES) {
    throw new SwitchReleaseError(`${what} asset ${name} is larger than ${MAX_RELEASE_ASSET_BYTES / (1024 * 1024)} MB.`);
  }
  if (!safeAssetName(name)) {
    throw new SwitchReleaseError(`${what} release has an unsafe file name: ${JSON.stringify(name)}.`);
  }
  if (!safeAssetUrl(url)) {
    throw new SwitchReleaseError(`${what} asset ${name} does not come from a GitHub download address.`);
  }
  return { name, size, url };
}

/** Pure parser for one GitHub `releases/latest` payload. */
export function parseSwitchRelease(project: SwitchProject, payload: unknown): SwitchReleaseInfo {
  if (!isRecord(payload)) throw new SwitchReleaseError("GitHub returned an unexpected release. Try again later.");
  const tag = payload["tag_name"];
  if (typeof tag !== "string" || tag.trim() === "") {
    throw new SwitchReleaseError("The GitHub release has no version tag. Try again later.");
  }
  const version = tag.trim().replace(/^v/i, "");
  const assetsRaw = payload["assets"];
  if (!Array.isArray(assetsRaw)) throw new SwitchReleaseError("The GitHub release has no files. Try again later.");
  const label = project === "atmosphere" ? "Atmosphere" : "Hekate";
  const assets: SwitchReleaseAsset[] = [];
  for (const raw of assetsRaw) {
    const asset = parseAsset(raw, label);
    if (asset !== undefined) assets.push(asset);
  }
  const archivePattern =
    project === "atmosphere" ? /^atmosphere-.*\.zip$/i : /^hekate_ctcaer_.*\.zip$/i;
  const payloadPattern =
    project === "atmosphere" ? /^fusee\.bin$/i : /^hekate_ctcaer_.*\.bin$/i;
  const archive = assets.find((asset) => archivePattern.test(asset.name));
  if (archive === undefined) {
    throw new SwitchReleaseError(
      `${label} release ${version} did not include the expected ${project === "atmosphere" ? "atmosphere-*.zip" : "hekate_ctcaer_*.zip"} file.`,
    );
  }
  const payloadAsset = assets.find((asset) => payloadPattern.test(asset.name));
  const publishedAt = typeof payload["published_at"] === "string" ? payload["published_at"] : undefined;
  const htmlUrl = typeof payload["html_url"] === "string" ? payload["html_url"] : undefined;
  return {
    project,
    repository: SWITCH_RELEASE_REPOS[project],
    version,
    tag,
    ...(publishedAt === undefined ? {} : { publishedAt }),
    ...(htmlUrl === undefined ? {} : { htmlUrl }),
    archive,
    ...(payloadAsset === undefined ? {} : { payload: payloadAsset }),
  };
}

export interface ReleaseFetchOptions {
  readonly fetchJson?: JsonFetcher;
}

export async function fetchLatestSwitchRelease(
  project: SwitchProject,
  options: ReleaseFetchOptions = {},
): Promise<SwitchReleaseInfo> {
  const fetchJson = options.fetchJson ?? fetchGitHubJson;
  const payload = await fetchJson(`https://api.github.com/repos/${SWITCH_RELEASE_REPOS[project]}/releases/latest`);
  return parseSwitchRelease(project, payload);
}

export const SWITCH_HBMENU_REPO = "switchbrew/nx-hbmenu";

export interface SwitchUpdateCheckOptions extends ReleaseFetchOptions {
  readonly installed?: {
    readonly atmosphereVersion?: string;
    readonly hekateVersion?: string;
    readonly firmwareVersion?: string;
    readonly sigpatchAtmosphereVersion?: string;
    readonly sigpatchFirmwareVersion?: string;
  };
  readonly now?: () => Date;
}

function updateStatus(release: SwitchReleaseInfo | undefined, installed: string | undefined): SwitchUpdateStatus {
  if (release === undefined || installed === undefined || installed.trim() === "") return "unknown";
  return compareSwitchVersions(release.version, installed) > 0 ? "available" : "current";
}

/** Fetches both latest releases and compares them with the versions detected on the console. */
export async function checkSwitchUpdates(options: SwitchUpdateCheckOptions = {}): Promise<SwitchUpdateCheck> {
  const installed = options.installed ?? {};
  const errors: string[] = [];
  let atmosphere: SwitchReleaseInfo | undefined;
  let hekate: SwitchReleaseInfo | undefined;
  try {
    atmosphere = await fetchLatestSwitchRelease("atmosphere", options);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  try {
    hekate = await fetchLatestSwitchRelease("hekate", options);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  const now = options.now ?? (() => new Date());
  const installedOut = {
    ...(installed.atmosphereVersion === undefined ? {} : { atmosphereVersion: installed.atmosphereVersion }),
    ...(installed.hekateVersion === undefined ? {} : { hekateVersion: installed.hekateVersion }),
    ...(installed.firmwareVersion === undefined ? {} : { firmwareVersion: installed.firmwareVersion }),
  };
  const updates = {
    atmosphere: updateStatus(atmosphere, installed.atmosphereVersion),
    hekate: updateStatus(hekate, installed.hekateVersion),
  };
  const patchNotes: string[] = [];
  if (updates.atmosphere === "available" && atmosphere !== undefined) {
    patchNotes.push(
      `Atmosphere ${atmosphere.version} is available. Newer Atmosphere versions need matching sigpatches. Install a sigpatch package for the new version after updating.`,
    );
  }
  if (
    installed.sigpatchAtmosphereVersion !== undefined &&
    installed.atmosphereVersion !== undefined &&
    compareSwitchVersions(installed.sigpatchAtmosphereVersion, installed.atmosphereVersion) !== 0
  ) {
    patchNotes.push(
      `The installed sigpatch package targets Atmosphere ${installed.sigpatchAtmosphereVersion}, but the Switch has Atmosphere ${installed.atmosphereVersion}. Install matching sigpatches.`,
    );
  }
  if (
    installed.sigpatchFirmwareVersion !== undefined &&
    installed.firmwareVersion !== undefined &&
    compareSwitchVersions(installed.sigpatchFirmwareVersion, installed.firmwareVersion) !== 0
  ) {
    patchNotes.push(
      `The installed sigpatch package targets firmware ${installed.sigpatchFirmwareVersion}, but the Switch has firmware ${installed.firmwareVersion}. Newer firmware needs matching sigpatches.`,
    );
  }
  return {
    checkedAt: now().toISOString(),
    ...(atmosphere === undefined ? {} : { atmosphere }),
    ...(hekate === undefined ? {} : { hekate }),
    installed: installedOut,
    updates,
    errors,
    warning: SWITCH_ONLINE_BAN_WARNING,
    ...(patchNotes.length === 0 ? {} : { patchWarning: patchNotes.join(" ") }),
  };
}

export interface SwitchHbmenuRelease {
  readonly version: string;
  readonly asset: SwitchReleaseAsset;
}

/** Parses the latest nx-hbmenu GitHub release for the hbmenu.nro asset. */
export function parseHbmenuRelease(payload: unknown): SwitchHbmenuRelease {
  if (!isRecord(payload)) throw new SwitchReleaseError("GitHub returned an unexpected release. Try again later.");
  const tag = payload["tag_name"];
  if (typeof tag !== "string" || tag.trim() === "") {
    throw new SwitchReleaseError("The nx-hbmenu release has no version tag. Try again later.");
  }
  const assetsRaw = payload["assets"];
  if (!Array.isArray(assetsRaw)) throw new SwitchReleaseError("The nx-hbmenu release has no files. Try again later.");
  for (const raw of assetsRaw) {
    const asset = parseAsset(raw, "nx-hbmenu");
    if (asset?.name.toLowerCase() === "hbmenu.nro") {
      return { version: tag.trim().replace(/^v/i, ""), asset };
    }
  }
  throw new SwitchReleaseError("The nx-hbmenu release did not include hbmenu.nro.");
}

export async function fetchLatestHbmenuRelease(
  options: ReleaseFetchOptions = {},
): Promise<SwitchHbmenuRelease> {
  const fetchJson = options.fetchJson ?? fetchGitHubJson;
  const payload = await fetchJson(`https://api.github.com/repos/${SWITCH_HBMENU_REPO}/releases/latest`);
  return parseHbmenuRelease(payload);
}

export type AssetFetcher = (
  url: string,
  init: { readonly signal: AbortSignal; readonly redirect: "follow" },
) => Promise<Response>;

export interface AssetDownloadOptions {
  readonly fetch?: AssetFetcher;
  readonly timeoutMs?: number;
}

/** Downloads one release asset into memory, verifying its declared size and limit. */
export async function downloadSwitchAsset(
  asset: SwitchReleaseAsset,
  options: AssetDownloadOptions = {},
): Promise<Buffer> {
  if (!safeAssetName(asset.name)) {
    throw new SwitchReleaseError(`The release has an unsafe file name: ${JSON.stringify(asset.name)}.`);
  }
  if (!safeAssetUrl(asset.url)) {
    throw new SwitchReleaseError(`The file ${asset.name} does not come from a GitHub download address.`);
  }
  if (!Number.isInteger(asset.size) || asset.size <= 0 || asset.size > MAX_RELEASE_ASSET_BYTES) {
    throw new SwitchReleaseError(`The release file ${asset.name} has an invalid size.`);
  }
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 120_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(asset.url, { signal: controller.signal, redirect: "follow" });
    if (!response.ok) {
      throw new SwitchReleaseError(
        `The download of ${asset.name} failed with status ${response.status}. Check your internet connection and try again.`,
      );
    }
    const lengthHeader = response.headers.get("content-length");
    if (lengthHeader !== null) {
      const declared = Number(lengthHeader);
      if (Number.isFinite(declared) && declared !== asset.size) {
        throw new SwitchReleaseError(
          `The download of ${asset.name} is ${declared} bytes, but GitHub said ${asset.size} bytes. Try again.`,
        );
      }
    }
    const body = Buffer.from(await response.arrayBuffer());
    if (body.length !== asset.size) {
      throw new SwitchReleaseError(
        `The download of ${asset.name} was ${body.length} bytes, expected ${asset.size} bytes. Try again.`,
      );
    }
    return body;
  } catch (error) {
    if (error instanceof SwitchReleaseError) throw error;
    if (controller.signal.aborted) {
      throw new SwitchReleaseError(`The download of ${asset.name} timed out. Check your internet connection and try again.`);
    }
    throw new SwitchReleaseError(
      `Could not download ${asset.name}. Check your internet connection and try again.`,
    );
  } finally {
    clearTimeout(timer);
  }
}

// ---- Safe SD card layout ----

export interface SwitchSdFile {
  readonly path: string;
  readonly data: Buffer;
}

/** Validates an archive entry path and returns it with forward slashes. */
export function safeSdEntryPath(name: string, directory: boolean): string {
  if (name.includes("\0")) {
    throw new SwitchReleaseError(`The archive has an invalid path: ${JSON.stringify(name)}.`);
  }
  const normalized = name.replaceAll("\\", "/");
  if (normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
    throw new SwitchReleaseError(`The archive has an absolute path: ${name}.`);
  }
  const trimmed = directory ? normalized.replace(/\/+$/, "") : normalized;
  const segments = trimmed.split("/");
  if (
    segments.length === 0 ||
    segments.some((segment) => segment === "" || segment === "." || segment === "..")
  ) {
    throw new SwitchReleaseError(`The archive has a path that could escape the SD folder: ${name}.`);
  }
  return segments.join("/");
}

function entriesFromZip(entries: readonly ZipEntry[]): SwitchSdFile[] {
  const files = new Map<string, Buffer>();
  for (const entry of entries) {
    const path = safeSdEntryPath(entry.name, entry.directory);
    if (entry.directory) continue;
    if (files.has(path)) throw new SwitchReleaseError(`The archive has two files named ${path}.`);
    files.set(path, entry.data);
  }
  return [...files.entries()].map(([path, data]) => ({ path, data }));
}

/** Verifies the zip and lays out an Atmosphere release. */
export function planAtmosphereSdFiles(archive: Buffer, payload?: Buffer): SwitchSdFile[] {
  const files = entriesFromZip(readZip(archive, { maxTotalBytes: MAX_SD_TOTAL_BYTES }));
  if (payload !== undefined) {
    const fusee = "bootloader/payloads/fusee.bin";
    const index = files.findIndex((file) => file.path === fusee);
    if (index >= 0) files[index] = { path: fusee, data: payload };
    else files.push({ path: fusee, data: payload });
  }
  return files;
}

/** Verifies the zip and lays out a Hekate release. */
export function planHekateSdFiles(archive: Buffer, payload?: Buffer): SwitchSdFile[] {
  const files = entriesFromZip(readZip(archive, { maxTotalBytes: MAX_SD_TOTAL_BYTES }));
  if (payload !== undefined) {
    for (const target of ["bootloader/update.bin", "bootloader/payloads/hekate.bin"]) {
      const index = files.findIndex((file) => file.path === target);
      if (index >= 0) files[index] = { path: target, data: payload };
      else files.push({ path: target, data: payload });
    }
  }
  return files;
}

function assertInsideFolder(root: string, target: string, relativePath: string): void {
  const rel = relative(root, target);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) {
    throw new SwitchReleaseError(`Refusing to write outside the chosen folder: ${relativePath}.`);
  }
  const rootPrefix = root.endsWith(sep) ? root : `${root}${sep}`;
  if (!target.startsWith(rootPrefix)) {
    throw new SwitchReleaseError(`Refusing to write outside the chosen folder: ${relativePath}.`);
  }
}

function assertNoSymlinkParents(root: string, target: string): void {
  let current = root;
  const parts = relative(root, target).split(sep).filter((part) => part !== "");
  for (const part of parts) {
    current = resolve(current, part);
    if (!existsSync(current)) return;
    if (lstatSync(current).isSymbolicLink()) {
      throw new SwitchReleaseError(
        `The chosen folder contains a symbolic link at ${relative(root, current)}. Ghosthands will not write through it.`,
      );
    }
  }
}

/**
 * Writes SD files under rootFolder only. Every path is re-validated, contained
 * inside the root and checked for symbolic links before anything is written.
 */
export function writeSwitchSdFiles(rootFolder: string, files: readonly SwitchSdFile[]): string[] {
  const root = resolve(rootFolder);
  const targets: Array<{ readonly relativePath: string; readonly target: string; readonly data: Buffer }> = [];
  for (const file of files) {
    const relativePath = safeSdEntryPath(file.path, false);
    const target = resolve(root, ...relativePath.split("/"));
    assertInsideFolder(root, target, file.path);
    targets.push({ relativePath, target, data: file.data });
  }
  mkdirSync(root, { recursive: true });
  for (const entry of targets) assertNoSymlinkParents(root, entry.target);
  const written: string[] = [];
  for (const entry of targets) {
    mkdirSync(dirname(entry.target), { recursive: true });
    writeFileSync(entry.target, entry.data);
    written.push(entry.relativePath);
  }
  return written;
}
