import {
  connectionKind,
  displayName,
  isReady,
  type Device,
  type DoctorCheck,
} from "../../../shared/devices.js";
import type { DeviceHealth } from "../../../shared/health.js";
import type { SdcardFolderInfo } from "../../../shared/rescue.js";
import { isValidIpv4, type SwitchCapabilities } from "../../../shared/switch.js";

/** The six sections of one device workspace, in the order they appear in the sub-nav. */
export const WORKSPACE_SECTIONS = ["overview", "doctor", "files", "mods", "backups", "rescue"] as const;
export type WorkspaceSection = (typeof WORKSPACE_SECTIONS)[number];

export const WORKSPACE_SECTION_LABELS: Readonly<Record<WorkspaceSection, string>> = {
  overview: "Overview",
  doctor: "Doctor",
  files: "Files",
  mods: "Mods",
  backups: "Backups",
  rescue: "Rescue",
};

export function isWorkspaceSection(value: string): value is WorkspaceSection {
  return (WORKSPACE_SECTIONS as readonly string[]).includes(value);
}

/** A Switch is addressed by its IPv4 address; Android serials never are a bare IPv4 address. */
export function isSwitchDeviceKey(key: string): boolean {
  return isValidIpv4(key.trim());
}

export interface InitialSectionInput {
  /** True when the device answers at all (adb ready, or any Switch module answered). */
  readonly reachable: boolean;
  /** True when Ghosthands can show or capture the device's screen. */
  readonly hasScreen: boolean;
  /** A section the user or a link asked for. Ignored when the device is unreachable or has no screen. */
  readonly requested?: WorkspaceSection | undefined;
}

/**
 * The section a device workspace opens in. A device that cannot be reached or has no usable
 * screen always opens in Rescue, even if another section was requested.
 */
export function chooseInitialSection(input: InitialSectionInput): WorkspaceSection {
  if (!input.reachable || !input.hasScreen) return "rescue";
  return input.requested ?? "overview";
}

export function androidReachable(device: Device | undefined): boolean {
  return device !== undefined && isReady(device);
}

export function androidScreenAvailable(device: Device | undefined): boolean {
  return device !== undefined && isReady(device);
}

export function switchHasScreen(capabilities: SwitchCapabilities | undefined): boolean {
  if (capabilities === undefined) return false;
  return (
    capabilities.probe.sysBotbaseVersion !== undefined ||
    (capabilities.probe.sysDvrModes?.length ?? 0) > 0
  );
}

export function switchReachable(capabilities: SwitchCapabilities | undefined): boolean {
  if (capabilities === undefined) return false;
  return (
    switchHasScreen(capabilities) ||
    capabilities.probe.ftpd === true ||
    capabilities.probe.atmosphereVersion !== undefined
  );
}

export interface DoctorCounts {
  readonly ok: number;
  readonly warn: number;
  readonly fail: number;
  /** Warnings plus failures: the number on the Doctor sub-nav badge. */
  readonly flagged: number;
  /** Flagged checks that have a fix Ghosthands can apply. */
  readonly fixable: number;
}

export function doctorCounts(checks: readonly DoctorCheck[]): DoctorCounts {
  let ok = 0;
  let warn = 0;
  let fail = 0;
  let fixable = 0;
  for (const check of checks) {
    if (check.status === "ok") {
      ok += 1;
      continue;
    }
    if (check.status === "warn") warn += 1;
    else fail += 1;
    if (check.fixActionId !== undefined) fixable += 1;
  }
  return { ok, warn, fail, flagged: warn + fail, fixable };
}

/**
 * What the button on a doctor check does. Checks with a fix action offer Fix; failed or
 * warning checks the user fixes elsewhere (or that have no fix) offer Check again instead.
 */
export type DoctorCheckAction = "fix" | "check_again";

export function doctorCheckAction(check: DoctorCheck): DoctorCheckAction | undefined {
  if (check.status === "ok") return undefined;
  return check.fixActionId === undefined ? "check_again" : "fix";
}

export interface DeviceFact {
  readonly label: string;
  readonly value: string;
}

export function connectionWords(device: Device): string {
  switch (connectionKind(device)) {
    case "usb":
      return "USB";
    case "wifi":
      return "Wi-Fi";
    case "emulator":
      return "Emulator";
  }
}

export function deviceStatusLabel(device: Device | undefined): string {
  if (device === undefined) return "Not connected";
  if (isReady(device)) return `Connected by ${connectionWords(device)}`;
  if (device.state === "unauthorized") return "Unauthorized";
  if (device.state === "offline") return "Offline";
  return `adb state: ${device.state}`;
}

function temperatureText(value: number | undefined): string | undefined {
  if (value === undefined) return undefined;
  return `${Number.isInteger(value) ? String(value) : value.toFixed(1)} °C`;
}

export function androidFacts(device: Device, health: DeviceHealth | undefined): DeviceFact[] {
  const facts: DeviceFact[] = [
    { label: "Model", value: displayName(device) },
    { label: "Serial", value: device.serial },
    { label: "Connection", value: connectionWords(device) },
    { label: "State", value: isReady(device) ? "Ready" : device.state },
  ];
  const level = health?.battery.level;
  if (level !== undefined) {
    const charging = health?.battery.charging === true ? ", charging" : "";
    facts.push({ label: "Battery", value: `${level}%${charging}` });
  }
  const temperature = temperatureText(health?.battery.temperatureCelsius);
  if (temperature !== undefined) facts.push({ label: "Battery temperature", value: temperature });
  const wakefulness = health?.screen.wakefulness;
  if (wakefulness !== undefined) facts.push({ label: "Screen", value: wakefulness });
  if (health?.screen.locked !== undefined) {
    facts.push({ label: "Lock screen", value: health.screen.locked ? "Showing" : "Not showing" });
  }
  return facts;
}

export function switchFacts(ip: string, capabilities: SwitchCapabilities | undefined): DeviceFact[] {
  const probe = capabilities?.probe;
  const facts: DeviceFact[] = [
    { label: "Console address", value: ip },
    {
      label: "Atmosphere",
      value: probe?.atmosphereVersion === undefined ? "Not detected" : probe.atmosphereVersion,
    },
    {
      label: "sys-botbase",
      value: probe?.sysBotbaseVersion === undefined ? "Not detected" : probe.sysBotbaseVersion,
    },
    {
      label: "SysDVR",
      value:
        probe?.sysDvrModes === undefined || probe.sysDvrModes.length === 0
          ? "Not detected"
          : probe.sysDvrModes.join(" and "),
    },
    { label: "FTP", value: probe?.ftpd === true ? "ftpd reachable" : "Not detected" },
  ];
  return facts;
}

const PHOTO_FOLDER_PATTERN = /dcim|camera|pictures?|photos?|movies?|screen_?record/i;

/** /sdcard folders that usually hold photos and videos, for the Back up photos step. */
export function photoFolderNames(folders: readonly SdcardFolderInfo[]): string[] {
  return folders
    .filter((folder) => PHOTO_FOLDER_PATTERN.test(folder.name) || PHOTO_FOLDER_PATTERN.test(folder.label))
    .map((folder) => folder.name);
}

/** Joins an absolute Switch path and one entry name. */
export function joinRemotePath(parent: string, name: string): string {
  if (parent === "/" || parent === "") return `/${name}`;
  return `${parent.replace(/\/+$/, "")}/${name}`;
}

/** The parent of an absolute Switch path, staying at "/" at the root. */
export function parentRemotePath(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  if (trimmed === "" || trimmed === "/") return "/";
  const index = trimmed.lastIndexOf("/");
  return index <= 0 ? "/" : trimmed.slice(0, index);
}

function normalizedPathParts(path: string): string[] {
  return path
    .replaceAll("\\", "/")
    .split("/")
    .filter((part) => part !== "" && part !== ".");
}

/**
 * The path of a picked file relative to the chosen SD folder, or undefined when the file is
 * outside it. Windows paths are compared without case because its drives are case-insensitive.
 */
export function relativeInsideFolder(folder: string, file: string): string | undefined {
  const folderParts = normalizedPathParts(folder);
  const fileParts = normalizedPathParts(file);
  if (folderParts.length === 0 || fileParts.length <= folderParts.length) return undefined;
  const folderDrive = /^[A-Za-z]:$/.test(folderParts[0] ?? "");
  for (const [index, part] of folderParts.entries()) {
    const other = fileParts[index] ?? "";
    const same = index === 0 && folderDrive ? part.toLowerCase() === other.toLowerCase() : part === other;
    if (!same) return undefined;
  }
  return fileParts.slice(folderParts.length).join("/");
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
