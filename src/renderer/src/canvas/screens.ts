import type { OpenBrowser } from "../../../shared/browsers.js";
import type { CameraFacing } from "../../../shared/camera.js";
import type { OpenApp } from "../../../shared/desktops.js";
import { displayName, isReady, type Device } from "../../../shared/devices.js";
import type { Room } from "../../../shared/rooms.js";
import { MAIN_DISPLAY, formatScreenId, parseScreenId, type ScreenInfo } from "../../../shared/screen.js";
import { isValidIpv4 } from "../../../shared/switch.js";
import { browserSite } from "../browserLabel";

/** The kind of source one canvas panel shows. */
export type ScreenRefKind =
  | "display"
  | "virtual"
  | "front-cam"
  | "back-cam"
  | "dual-front-cam"
  | "dual-back-cam"
  | "switch"
  /** A browser an agent uses, or its tab in the user's own browser. */
  | "browser"
  | "own-browser"
  /** An app on this computer that an agent uses. */
  | "app";

/** One screen the canvas can show as a panel. */
export interface ScreenRef {
  readonly id: string;
  /** Android serial, the Switch console's IPv4 address, or the id of a browser or app, such as "browser-1". */
  readonly deviceKey: string;
  readonly kind: ScreenRefKind;
  readonly title: string;
  readonly subtitle: string;
}

export interface SwitchDeviceInfo {
  readonly ip: string;
  readonly name?: string;
}

export interface DeriveScreensInput {
  readonly devices: readonly Device[];
  readonly screens?: Readonly<Record<string, readonly ScreenInfo[]>>;
  readonly rooms?: readonly Room[];
  readonly switches?: readonly SwitchDeviceInfo[];
}

/** A stable id for an Android display or virtual display screen. */
export function displayScreenId(serial: string, display: string = MAIN_DISPLAY): string {
  return formatScreenId({ serial, display });
}

export function cameraScreenId(serial: string, facing: CameraFacing): string {
  return `${serial}#cam-${facing}`;
}

export function switchScreenId(ip: string): string {
  return `${ip}#switch`;
}

function displaySubtitle(display: string, subtitle?: string): string {
  if (subtitle !== undefined) return subtitle;
  if (display === MAIN_DISPLAY) return "";
  if (display.startsWith("virtual-") || display.startsWith("room-")) return "virtual display";
  if (display.startsWith("display-")) return "display";
  return "";
}

/** Builds the panel reference for a device's main screen, physical display, virtual display or room. */
export function displayScreenRef(
  serial: string,
  display: string,
  deviceName: string,
  subtitle?: string,
): ScreenRef {
  return {
    id: displayScreenId(serial, display),
    deviceKey: serial,
    kind: display === MAIN_DISPLAY || display.startsWith("display-") ? "display" : "virtual",
    title: deviceName,
    subtitle: displaySubtitle(display, subtitle),
  };
}

export function cameraScreenRef(serial: string, facing: CameraFacing, deviceName: string): ScreenRef {
  return {
    id: cameraScreenId(serial, facing),
    deviceKey: serial,
    kind: facing === "front" ? "front-cam" : "back-cam",
    title: facing === "front" ? "Front camera" : "Back camera",
    subtitle: deviceName,
  };
}

export function dualCameraScreenRef(serial: string, facing: CameraFacing, deviceName: string): ScreenRef {
  return {
    id: `${serial}#dual-cam-${facing}`,
    deviceKey: serial,
    kind: facing === "front" ? "dual-front-cam" : "dual-back-cam",
    title: facing === "front" ? "Front camera" : "Back camera",
    subtitle: deviceName,
  };
}

export function isDualCameraScreenRef(screen: ScreenRef): boolean {
  return screen.kind === "dual-front-cam" || screen.kind === "dual-back-cam";
}

export function switchScreenRef(ip: string, name?: string): ScreenRef {
  const title = name === undefined || name.trim() === "" ? "Nintendo Switch" : name.trim();
  return {
    id: switchScreenId(ip),
    deviceKey: ip,
    kind: "switch",
    title,
    subtitle: "handheld",
  };
}

export function browserScreenRef(
  browser: Pick<OpenBrowser, "id" | "name" | "own"> & Partial<Pick<OpenBrowser, "site" | "tabs">>,
): ScreenRef {
  const site = browserSite(browser);
  return {
    id: `${browser.id}#browser`,
    deviceKey: browser.id,
    kind: browser.own === undefined ? "browser" : "own-browser",
    title: site ?? browser.name,
    subtitle: "",
  };
}

export function appScreenRef(app: Pick<OpenApp, "id" | "name">): ScreenRef {
  return { id: `${app.id}#app`, deviceKey: app.id, kind: "app", title: app.name, subtitle: "" };
}

/** Browsers and apps belong to an agent's session. Their panels come and go with it and are never saved. */
export function isSessionScreenRef(screen: ScreenRef): boolean {
  return screen.kind === "browser" || screen.kind === "own-browser" || screen.kind === "app";
}

/** The Android display id for a display or virtual-display panel. */
export function displayForScreenRef(screen: ScreenRef): string | undefined {
  if (screen.kind !== "display" && screen.kind !== "virtual") return undefined;
  const parsed = parseScreenId(screen.id);
  return parsed?.display;
}

export function facingForScreenRef(screen: ScreenRef): CameraFacing | undefined {
  if (screen.kind === "front-cam" || screen.kind === "dual-front-cam") return "front";
  if (screen.kind === "back-cam" || screen.kind === "dual-back-cam") return "back";
  return undefined;
}

export function isMainScreenRef(screen: ScreenRef): boolean {
  if (screen.kind === "switch") return true;
  return screen.kind === "display" && displayForScreenRef(screen) === MAIN_DISPLAY;
}

/**
 * Derives the screens available to the canvas from the things the window already knows:
 * ready Android devices, their physical and virtual displays, cameras, and Switch consoles.
 */
export function deriveScreens(input: DeriveScreensInput): ScreenRef[] {
  const result: ScreenRef[] = [];
  const seen = new Set<string>();
  const push = (screen: ScreenRef): void => {
    if (seen.has(screen.id)) return;
    seen.add(screen.id);
    result.push(screen);
  };

  for (const device of input.devices) {
    if (!isReady(device)) continue;
    const name = displayName(device);
    push(displayScreenRef(device.serial, MAIN_DISPLAY, name));

    const known = input.screens?.[device.serial] ?? [];
    for (const info of known) {
      if (info.display === MAIN_DISPLAY) continue;
      if (info.kind === "virtual" || info.kind === "room") {
        push(displayScreenRef(device.serial, info.display, name, "virtual display"));
      } else if (info.kind === "physical") {
        const label = info.label.trim();
        push(displayScreenRef(device.serial, info.display, name, label === "" ? "display" : label));
      }
    }
    for (const room of input.rooms ?? []) {
      if (room.serial !== device.serial || room.fallback) continue;
      if (room.display === MAIN_DISPLAY) continue;
      push(displayScreenRef(device.serial, room.display, name, "virtual display"));
    }

    push(cameraScreenRef(device.serial, "front", name));
    push(cameraScreenRef(device.serial, "back", name));
  }

  for (const console of input.switches ?? []) {
    const ip = console.ip.trim();
    if (!isValidIpv4(ip)) continue;
    push(switchScreenRef(ip, console.name));
  }

  return result;
}
