import type { AudioSetupPlan } from "../../../shared/audio.js";
import type { CameraModeInfo } from "../../../shared/camera.js";
import type { ConnectAdbInfo } from "../../../shared/connect.js";
import {
  connectionKind,
  displayName,
  isReady,
  type Device,
  type DoctorCheck,
} from "../../../shared/devices.js";
import type { SwitchCapabilities, SwitchUpdateCheck } from "../../../shared/switch.js";

export interface DetectedAgent {
  readonly id: string;
  readonly name: string;
  readonly installed: boolean;
  readonly addonMissing?: boolean;
  readonly supported?: boolean;
  readonly reason?: string;
}

export type AdbDetection =
  | { readonly status: "checking" }
  | { readonly status: "missing"; readonly error?: string }
  | {
      readonly status: "found";
      readonly path: string;
      readonly displayPath: string;
      readonly version?: string;
    };

/** Shortens a long file path to its last few folders, such as …\platform-tools\adb.exe. */
export function shortenPath(path: string): string {
  const trimmed = path.trim();
  if (trimmed === "") return "";
  const separator = trimmed.includes("\\") ? "\\" : "/";
  const parts = trimmed.split(/[\\/]+/).filter((part) => part !== "");
  if (parts.length <= 3) return trimmed;
  return `…${separator}${parts.slice(-3).join(separator)}`;
}

/** Keeps developer paths out of user-facing messages by shortening known or drive paths. */
export function sanitizeMessagePaths(message: string, knownPath?: string): string {
  let text =
    knownPath !== undefined && knownPath.trim() !== ""
      ? message.replaceAll(knownPath, shortenPath(knownPath))
      : message;
  text = text.replace(/[A-Za-z]:\\[^\s"'<>]+/g, (match) => shortenPath(match));
  return text;
}

export function detectAdb(info: ConnectAdbInfo | undefined): AdbDetection {
  if (info === undefined) return { status: "checking" };
  if (info.error !== undefined || info.adbPath.trim() === "") {
    return {
      status: "missing",
      ...(info.error === undefined ? {} : { error: sanitizeMessagePaths(info.error, info.adbPath) }),
    };
  }
  const version = info.version?.split(/\r?\n/)[0]?.trim();
  return {
    status: "found",
    path: info.adbPath,
    displayPath: shortenPath(info.adbPath),
    ...(version === undefined || version === "" ? {} : { version }),
  };
}

export type PhoneMode = "usb" | "wifi";

export interface ConnectedPhoneNotice {
  readonly name: string;
  /** "Wi-Fi" or "USB". */
  readonly connection: "Wi-Fi" | "USB";
  /** Such as "Pixel 7 Pro is connected over Wi-Fi." */
  readonly sentence: string;
  readonly detail: string;
}

/** Says that a phone is ready, by cable or Wi-Fi, before any steps to add another one. */
export function connectedPhoneNotice(devices: readonly Device[] | undefined): ConnectedPhoneNotice | undefined {
  const ready = (devices ?? []).find(isReady);
  if (ready === undefined) return undefined;
  const connection = connectionKind(ready) === "wifi" ? "Wi-Fi" : "USB";
  const name = displayName(ready);
  return {
    name,
    connection,
    sentence: `${name} is connected over ${connection}.`,
    detail: "Nothing more is needed. The steps below only add another phone.",
  };
}

export interface PhoneDetection {
  readonly status: "waiting" | "unauthorized" | "connected";
  readonly mode: PhoneMode;
  readonly device?: Device;
  readonly title: string;
  readonly detail: string;
  readonly note: string;
}

export function detectPhone(devices: readonly Device[] | undefined, mode: PhoneMode): PhoneDetection {
  const matches = (device: Device): boolean =>
    mode === "wifi" ? connectionKind(device) === "wifi" : connectionKind(device) !== "wifi";
  const candidates = (devices ?? []).filter(matches);
  const ready = candidates.find(isReady);
  if (ready !== undefined) {
    return {
      status: "connected",
      mode,
      device: ready,
      title: "Connected",
      detail: `${displayName(ready)} · ${mode === "wifi" ? "Wi-Fi debugging on" : "USB debugging on"}`,
      note: "The screen is ready to add as a panel.",
    };
  }
  const unauthorized = candidates.find((device) => device.state === "unauthorized");
  if (unauthorized !== undefined) {
    return {
      status: "unauthorized",
      mode,
      device: unauthorized,
      title: "Waiting for the phone to allow this computer",
      detail: "Check the phone screen and tap Allow.",
      note: "Look at the phone and tap Allow USB debugging.",
    };
  }
  if (mode === "wifi") {
    return {
      status: "waiting",
      mode,
      title: "Waiting for the phone to connect",
      detail: "Pair with the code, or check that Wireless debugging is on.",
      note: "The phone appears here as soon as adb connects.",
    };
  }
  return {
    status: "waiting",
    mode,
    title: "Waiting for the phone to allow this computer",
    detail: "Check the phone screen and tap Allow.",
    note: "Plug in a phone with a USB cable that carries data.",
  };
}

export interface MediaSetupDetection {
  readonly mic: boolean;
  readonly speaker: boolean;
  readonly camera: boolean;
}

/** Reads the existing audio setup plan and camera backend check to find virtual devices already set up. */
export function detectMediaSetup(
  plan: AudioSetupPlan | undefined,
  camera: CameraModeInfo | undefined,
): MediaSetupDetection {
  const mic =
    plan !== undefined &&
    (plan.exists.cableInstalled || plan.exists.cableOutput || plan.exists.phoneMicSource);
  const speaker =
    plan !== undefined &&
    (plan.exists.cableInstalled || plan.exists.cableInput || plan.exists.phoneMicSource);
  return {
    mic,
    speaker,
    camera: camera?.virtualCamera.available === true,
  };
}

const MASKED_TOKEN = `gh_${"•".repeat(43)}`;

/** Masks a token for display while keeping its gh_ prefix and last four characters. */
export function maskToken(token: string | undefined): string {
  if (token === undefined || token.length <= 8) return MASKED_TOKEN;
  const prefix = token.startsWith("gh_") ? "gh_" : "";
  return `${prefix}${"•".repeat(14)}${token.slice(-4)}`;
}

export type SwitchRowId = "atmosphere" | "hekate" | "sysbotbase" | "sysdvr" | "ftp" | "homebrew";
export type SwitchRowAction = "install" | "howto" | "open-homebrew";

export interface SwitchSetupRow {
  readonly id: SwitchRowId;
  readonly title: string;
  readonly detail: string;
  /** undefined means the console has not been checked yet. */
  readonly found: boolean | undefined;
  readonly action: SwitchRowAction;
  readonly explanation: string;
}

export const SETUP_SWITCH_BAN_TEXT =
  "Online play with custom firmware can get a console banned. Ghosthands has no keys and no download sources for games. You pick every package yourself.";

const SWITCH_ROW_DEFAULTS: Readonly<Record<SwitchRowId, { title: string; detail: string; explanation: string }>> = {
  atmosphere: {
    title: "Atmosphère",
    detail: "Custom firmware.",
    explanation: "Atmosphère is the custom firmware Ghosthands uses on the Switch. Install or update it from its official release, then check again.",
  },
  hekate: {
    title: "Hekate",
    detail: "Bootloader.",
    explanation: "Hekate is the bootloader for the Switch. Install or update it from its official release in the SD card folder, then check again.",
  },
  sysbotbase: {
    title: "sys-botbase",
    detail: "Needed for input and screenshots.",
    explanation: "sys-botbase runs on the Switch and answers on TCP port 6000. Copy it from its official release, then check again.",
  },
  sysdvr: {
    title: "SysDVR",
    detail: "Needed for video and audio.",
    explanation: "SysDVR streams the Switch screen on TCP port 9911 or RTSP port 6666. Copy it from its official release, then check again.",
  },
  ftp: {
    title: "FTP on console IP",
    detail: "Needed for files and saves.",
    explanation: "ftpd answers on TCP port 5000. Start ftpd on the Switch to browse files and back up saves.",
  },
  homebrew: {
    title: "Homebrew menu opens",
    detail: "hbmenu and the title takeover key.",
    explanation: "The homebrew menu needs hbmenu.nro in the SD card root and the R title takeover key in atmosphere/config/override_config.ini.",
  },
};

const SWITCH_ROW_ORDER: readonly SwitchRowId[] = [
  "atmosphere",
  "hekate",
  "sysbotbase",
  "sysdvr",
  "ftp",
  "homebrew",
];

function checkById(checks: readonly DoctorCheck[], id: string): DoctorCheck | undefined {
  return checks.find((check) => check.id === id);
}

/** Builds the six Switch setup rows from the existing Switch doctor checks and probe. */
export function buildSwitchRows(
  checks: readonly DoctorCheck[],
  capabilities: SwitchCapabilities | undefined,
  ip: string,
  update?: SwitchUpdateCheck,
): readonly SwitchSetupRow[] {
  const checked = checks.length > 0 || capabilities !== undefined;
  if (!checked) {
    return SWITCH_ROW_ORDER.map((id) => {
      const base = SWITCH_ROW_DEFAULTS[id];
      return {
        id,
        title: base.title,
        detail: base.detail,
        found: undefined,
        action: "howto",
        explanation: base.explanation,
      };
    });
  }

  const probe = capabilities?.probe;
  const atmosphereCheck = checkById(checks, "switch_atmosphere_current");
  const atmosphereVersion = probe?.atmosphereVersion;
  const atmosphereFound = atmosphereVersion !== undefined || atmosphereCheck?.status === "ok";

  const hekateVersion = update?.installed.hekateVersion;
  const hekateFound = hekateVersion !== undefined;

  const sysBotbaseCheck = checkById(checks, "switch_sys_botbase");
  const sysBotbaseFound = sysBotbaseCheck?.status === "ok" || probe?.sysBotbaseVersion !== undefined;

  const sysDvrCheck = checkById(checks, "switch_sysdvr");
  const sysDvrFound = sysDvrCheck?.status === "ok";

  const ftpCheck = checkById(checks, "switch_ftpd");
  const ftpFound = ftpCheck?.status === "ok" || probe?.ftpd === true;

  const hbmenuCheck = checkById(checks, "switch_hbmenu");
  const takeoverCheck = checkById(checks, "switch_takeover_key");
  const homebrewFound = hbmenuCheck?.status === "ok" && takeoverCheck?.status === "ok";

  const rows: Record<SwitchRowId, SwitchSetupRow> = {
    atmosphere: {
      id: "atmosphere",
      title: "Atmosphère",
      detail:
        atmosphereVersion !== undefined
          ? `Custom firmware · version ${atmosphereVersion}`
          : atmosphereFound
            ? "Custom firmware detected."
            : "Custom firmware is not detected yet.",
      found: atmosphereFound,
      action: atmosphereFound ? "howto" : "install",
      explanation: atmosphereCheck?.explanation ?? SWITCH_ROW_DEFAULTS.atmosphere.explanation,
    },
    hekate: {
      id: "hekate",
      title: "Hekate",
      detail: hekateVersion !== undefined ? `Bootloader · version ${hekateVersion}` : "Bootloader · not detected over the network.",
      found: hekateFound,
      action: hekateFound ? "howto" : "install",
      explanation: SWITCH_ROW_DEFAULTS.hekate.explanation,
    },
    sysbotbase: {
      id: "sysbotbase",
      title: "sys-botbase",
      detail: "Needed for input and screenshots.",
      found: sysBotbaseFound,
      action: sysBotbaseFound ? "howto" : "install",
      explanation: sysBotbaseCheck?.explanation ?? SWITCH_ROW_DEFAULTS.sysbotbase.explanation,
    },
    sysdvr: {
      id: "sysdvr",
      title: "SysDVR",
      detail: "Needed for video and audio.",
      found: sysDvrFound,
      action: sysDvrFound ? "howto" : "install",
      explanation: sysDvrCheck?.explanation ?? SWITCH_ROW_DEFAULTS.sysdvr.explanation,
    },
    ftp: {
      id: "ftp",
      title: "FTP on console IP",
      detail: ftpFound && ip.trim() !== "" ? `Reachable at ${ip.trim()}.` : "Needed for files and saves.",
      found: ftpFound,
      action: ftpFound ? "howto" : "install",
      explanation: ftpCheck?.explanation ?? SWITCH_ROW_DEFAULTS.ftp.explanation,
    },
    homebrew: {
      id: "homebrew",
      title: "Homebrew menu opens",
      detail: homebrewFound
        ? "hbmenu found · title takeover key ready"
        : hbmenuCheck?.status !== "ok"
          ? "hbmenu.nro is missing from the SD card root."
          : "Title takeover key is not set.",
      found: homebrewFound,
      action: homebrewFound ? "open-homebrew" : "install",
      explanation:
        [hbmenuCheck?.explanation, takeoverCheck?.explanation].filter((part): part is string => part !== undefined).join(" ") ||
        SWITCH_ROW_DEFAULTS.homebrew.explanation,
    },
  };
  return SWITCH_ROW_ORDER.map((id) => rows[id]);
}
