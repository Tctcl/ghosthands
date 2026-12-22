import { z } from "zod";
import type { DeviceFileEntry } from "./devices.js";

/** Plain warning shown wherever Switch online play or automation is offered. */
export const SWITCH_ONLINE_BAN_WARNING =
  "Playing online on a modified Switch can get your console banned. Use Atmosphere offline or in airplane mode, and keep a backup of your NAND before changing system files.";

export const SWITCH_PORTS = {
  sysBotbase: 6000,
  sysDvrVideo: 9911,
  sysDvrAudio: 9922,
  sysDvrRtsp: 6666,
  ftpd: 5000,
  /** Awoo Installer and TinWoo listen for a URL list on this TCP port. */
  installer: 2000,
} as const;

/** Shown when the console's installer rejects an unsigned title. */
export const SWITCH_SIGPATCH_REJECTED =
  "This file needs sigpatches. Set them up yourself, then try again.";

/** Awoo Installer and TinWoo listen for a URL list on this TCP port. */
export const SWITCH_INSTALL_PORT = 2000;

export const SWITCH_NETWORK_INSTALL_MAX_FILES = 256;
export const SWITCH_NETWORK_INSTALL_MAX_URL_BYTES = 256 * 1024;
export const SWITCH_HBMENU_FILE = "hbmenu.nro";
export const SWITCH_OVERRIDE_CONFIG_PATH = "atmosphere/config/override_config.ini";
export const SWITCH_HOMEBREW_FIX_ID = "switch_hbmenu_fix";

export const SWITCH_PATHS = {
  homebrew: "/switch",
  album: "/Nintendo/Album",
  saves: "/saves",
  savesBackup: "saves-backup",
  albumBackup: "Album",
} as const;

export const SWITCH_RELEASE_REPOS = {
  atmosphere: "Atmosphere-NX/Atmosphere",
  hekate: "CTCaer/hekate",
} as const;

export type SwitchProject = keyof typeof SWITCH_RELEASE_REPOS;

/** Accepts a dotted-quad IPv4 address with each octet from 0 to 255. */
export function isValidIpv4(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return false;
    const number = Number(part);
    if (number < 0 || number > 255) return false;
  }
  return true;
}

/** The IP address of a Switch on the local network. */
export const switchIpSchema = z
  .string()
  .trim()
  .min(7)
  .max(15)
  .refine(isValidIpv4, "an IPv4 address on the local network, such as 192.168.1.50");

/** A remote Switch path such as /switch or /Nintendo/Album. */
export function isSafeSwitchRemotePath(value: string): boolean {
  if (value.length === 0 || value.length > 512) return false;
  if (!value.startsWith("/")) return false;
  if (value.includes("\0") || value.includes("\\")) return false;
  if (Array.from(value).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return false;
  if (value === "/") return true;
  return value
    .split("/")
    .slice(1)
    .every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

export const switchRemotePathSchema = z
  .string()
  .trim()
  .min(1)
  .max(512)
  .refine(isSafeSwitchRemotePath, "an absolute Switch path such as /switch or /Nintendo/Album, with no .. segments");

/** A relative PC path inside the folder the user chose. */
export function isSafeRelativePath(value: string): boolean {
  if (value.length === 0 || value.length > 400) return false;
  if (value.startsWith("/") || value.startsWith("\\")) return false;
  if (value.includes("\\") || value.includes("\0")) return false;
  if (Array.from(value).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return false;
  return value
    .split("/")
    .every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

export const switchRelativePathSchema = z
  .string()
  .trim()
  .min(1)
  .max(400)
  .refine(isSafeRelativePath, "a relative path inside the folder the user chose, with no .. segments");

export type SwitchDvrMode = "tcp-bridge" | "rtsp";

export interface SwitchModuleProbe {
  readonly sysBotbaseVersion?: string;
  readonly sysDvrModes?: readonly SwitchDvrMode[];
  readonly ftpd?: boolean;
  readonly atmosphereVersion?: string;
}

export interface SwitchCapabilityAction {
  readonly id:
    | "screenshot"
    | "input"
    | "video"
    | "audio"
    | "files"
    | "save_backup"
    | "save_restore"
    | "install_homebrew"
    | "pull_album"
    | "atmosphere_update"
    | "hekate_update";
  readonly label: string;
  readonly available: boolean;
  readonly reason?: string;
}

/** The typed "What this Switch can do" view. */
export interface SwitchCapabilities {
  readonly ip: string;
  readonly probe: SwitchModuleProbe;
  readonly actions: readonly SwitchCapabilityAction[];
  readonly warning: string;
}

export type SwitchFileEntry = DeviceFileEntry;

export type SwitchFileListResult =
  | { readonly ok: true; readonly path: string; readonly entries: readonly SwitchFileEntry[] }
  | { readonly ok: false; readonly error: string };

export type SwitchTransferResult =
  | { readonly ok: true; readonly message: string; readonly files: number; readonly bytes: number }
  | { readonly ok: false; readonly error: string };

export type SwitchChooseFolderResult =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly error: string; readonly cancelled?: boolean };

export interface SwitchPickedFile {
  readonly name: string;
  readonly path: string;
  readonly size: number;
}

export type SwitchChooseFilesResult =
  | { readonly ok: true; readonly files: readonly SwitchPickedFile[] }
  | { readonly ok: false; readonly error: string; readonly cancelled?: boolean };

export type SwitchNetworkInstallResult =
  | { readonly ok: true; readonly message: string; readonly files: number; readonly bytes: number }
  | { readonly ok: false; readonly error: string };

export interface SwitchSigpatchMetadata {
  readonly atmosphereVersion?: string;
  readonly firmwareVersion?: string;
}

export type SwitchSigpatchResult =
  | {
      readonly ok: true;
      readonly message: string;
      readonly files: readonly string[];
      readonly skipped: number;
      readonly metadata: SwitchSigpatchMetadata;
    }
  | { readonly ok: false; readonly error: string };

export interface SwitchSigpatchInstallInput {
  readonly host?: string;
  readonly localPath?: string;
  readonly url?: string;
}

export type SwitchActionResult =
  | { readonly ok: true; readonly message: string }
  | { readonly ok: false; readonly error: string };

export interface SwitchInputAction {
  readonly kind: "tap" | "button_press" | "button_release" | "stick" | "touch";
  readonly x?: number;
  readonly y?: number;
  readonly button?: string;
  readonly stick?: "left" | "right";
}

export interface SwitchReleaseAsset {
  readonly name: string;
  readonly size: number;
  readonly url: string;
}

export interface SwitchReleaseInfo {
  readonly project: SwitchProject;
  readonly repository: string;
  readonly version: string;
  readonly tag: string;
  readonly publishedAt?: string;
  readonly htmlUrl?: string;
  readonly archive: SwitchReleaseAsset;
  readonly payload?: SwitchReleaseAsset;
}

export type SwitchUpdateStatus = "available" | "current" | "unknown";

export interface SwitchUpdateCheck {
  readonly checkedAt: string;
  readonly atmosphere?: SwitchReleaseInfo;
  readonly hekate?: SwitchReleaseInfo;
  readonly installed: {
    readonly atmosphereVersion?: string;
    readonly hekateVersion?: string;
    readonly firmwareVersion?: string;
  };
  readonly updates: {
    readonly atmosphere: SwitchUpdateStatus;
    readonly hekate: SwitchUpdateStatus;
  };
  readonly errors: readonly string[];
  readonly warning: string;
  /** Present when a newer Atmosphere or firmware needs matching sigpatches. */
  readonly patchWarning?: string;
}

export type SwitchSdInstallResult =
  | { readonly ok: true; readonly message: string; readonly version: string; readonly files: readonly string[] }
  | { readonly ok: false; readonly error: string };

export type SwitchScreenshotResult =
  | { readonly ok: true; readonly jpeg: Uint8Array; readonly size: { readonly width: number; readonly height: number } }
  | { readonly ok: false; readonly error: string };

/** Compare dotted numeric versions such as 1.8.0 and 1.10.0. Returns >0 when left is newer. */
export function compareSwitchVersions(left: string, right: string): number {
  const a = left.trim().replace(/^v/i, "").split(/[.+-]/).map((part) => Number.parseInt(part, 10));
  const b = right.trim().replace(/^v/i, "").split(/[.+-]/).map((part) => Number.parseInt(part, 10));
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index++) {
    const rawA = a[index];
    const rawB = b[index];
    const av = rawA !== undefined && Number.isFinite(rawA) ? rawA : 0;
    const bv = rawB !== undefined && Number.isFinite(rawB) ? rawB : 0;
    if (av !== bv) return av > bv ? 1 : -1;
  }
  return 0;
}

const SIGPATCH_REJECTION = /signature|unsigned|sigpatch|ticket|invalid nca|failed to open filesystem|title key/i;

/** Turns a console installer rejection about signatures into the plain sigpatch message. */
export function switchInstallErrorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return SIGPATCH_REJECTION.test(text) ? SWITCH_SIGPATCH_REJECTED : text;
}
