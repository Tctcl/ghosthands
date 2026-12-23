import { connectionKind, displayName, isReady, type Device } from "./devices.js";
import type { WifiDevice } from "./wifi.js";

export const GOOGLE_USB_DRIVER_URL = "https://developer.android.com/studio/run/win-usb";
export const PLATFORM_TOOLS_URL = "https://developer.android.com/tools/releases/platform-tools";

export type ConnectionProblemId =
  | "adb_missing"
  | "no_devices"
  | "unauthorized"
  | "offline"
  | "windows_driver"
  | "wifi_dropped";

export interface DiagnosticLink {
  readonly label: string;
  readonly url: string;
}

/** One connection problem with plain next steps for the user. */
export interface ConnectionDiagnostic {
  readonly id: ConnectionProblemId;
  readonly serial?: string;
  readonly title: string;
  readonly detail: string;
  readonly steps: readonly string[];
  readonly link?: DiagnosticLink;
}

export interface ConnectionCheckInput {
  /** The error listDevices reported, when adb could not list devices. */
  readonly adbError?: string;
  readonly devices: readonly Device[];
  readonly wifiDevices: readonly WifiDevice[];
  /** process.platform of the PC running Ghosthands. */
  readonly platform: string;
}

const WINDOWS_DRIVER_STATES = new Set(["no permissions", "unknown", "authorizing", "host", ""]);

function windowsDriverHint(platform: string): ConnectionDiagnostic["link"] | undefined {
  if (platform !== "win32") return undefined;
  return { label: "Google USB Driver", url: GOOGLE_USB_DRIVER_URL };
}

function deviceName(device: Device): string {
  return displayName(device) === device.serial ? "This phone" : displayName(device);
}

/** Explains the common connection problems in plain words, with next steps. */
export function diagnoseConnection(input: ConnectionCheckInput): ConnectionDiagnostic[] {
  const diagnostics: ConnectionDiagnostic[] = [];
  const adbError = input.adbError?.trim() ?? "";
  if (adbError !== "") {
    diagnostics.push({
      id: "adb_missing",
      title: "adb isn't working",
      detail: adbError,
      steps: [
        "On Windows, open the sidebar prompt and click Download adb to get Google's platform-tools.",
        "Or install Android platform-tools yourself and set ADB_PATH to the full path of adb.",
        "Check that adb runs in a terminal with adb version, then click Check again.",
      ],
      link: { label: "Android SDK Platform-Tools", url: PLATFORM_TOOLS_URL },
    });
    return diagnostics;
  }

  const enabledWifi = input.wifiDevices.filter((device) => device.enabled);
  const readySerials = new Set(input.devices.filter(isReady).map((device) => device.serial));
  const rememberedWifi = new Set(enabledWifi.map((device) => device.address));

  if (input.devices.length === 0 && enabledWifi.length === 0) {
    const link = windowsDriverHint(input.platform);
    diagnostics.push({
      id: "no_devices",
      title: "No phone found",
      detail: "adb is working, but it didn't list any phones or emulators.",
      steps: [
        "Plug the phone in with a USB cable that carries data, and get past its lock screen.",
        "Open Settings, Developer options and turn on USB debugging. Accept the USB debugging prompt on the phone.",
        "If Windows still doesn't list it, install the Google USB Driver for non-Pixel phones or the maker's driver, then try again.",
      ],
      ...(link === undefined ? {} : { link }),
    });
  }

  for (const device of input.devices) {
    const name = deviceName(device);
    if (device.state === "unauthorized") {
      diagnostics.push({
        id: "unauthorized",
        serial: device.serial,
        title: `${name} needs USB debugging approval`,
        detail: "adb can see the phone, but this computer hasn't been allowed to debug it yet.",
        steps: [
          "Unplug the USB cable, plug it back in, and get past the phone's lock screen.",
          "Tap Allow on the USB debugging prompt. Choose Always allow from this computer to skip it next time.",
          "If no prompt appears, open Settings, Developer options, then Revoke USB debugging authorizations. Re-plug the phone and allow this computer again.",
        ],
      });
      continue;
    }
    if (device.state === "offline") {
      if (rememberedWifi.has(device.serial)) continue;
      diagnostics.push({
        id: "offline",
        serial: device.serial,
        title: `${name} is offline`,
        detail: "adb lists the phone, but it isn't answering.",
        steps: [
          `Re-plug the USB cable${connectionKind(device) === "wifi" ? ", or connect the phone and PC to the same Wi-Fi network again" : ""}.`,
          "Turn USB debugging off and on in Developer options.",
          "Try another USB port or cable, and avoid USB hubs.",
        ],
      });
      continue;
    }
    if (input.platform === "win32" && WINDOWS_DRIVER_STATES.has(device.state)) {
      const reported = device.state === "" ? "an unknown state" : device.state;
      diagnostics.push({
        id: "windows_driver",
        serial: device.serial,
        title: "Windows may be missing the phone's USB driver",
        detail: `adb reports ${name} as ${reported}. Windows needs a USB driver before adb can talk to it.`,
        steps: [
          "Install the Google USB Driver from Android Studio's SDK Manager, or download it from the link below. For non-Pixel phones such as Samsung, Xiaomi and OnePlus, use the maker's driver or Google's driver.",
          "Open Device Manager and look for the phone with a warning icon. Right-click it and update the driver.",
          "Re-plug the phone, accept the USB debugging prompt, and click Check again.",
        ],
        link: { label: "Google USB Driver", url: GOOGLE_USB_DRIVER_URL },
      });
    }
  }

  for (const wifi of enabledWifi) {
    if (readySerials.has(wifi.address)) continue;
    const detail =
      wifi.lastError === undefined
        ? `The paired phone at ${wifi.address} isn't connected.`
        : `Ghosthands couldn't reconnect to ${wifi.address}: ${wifi.lastError}`;
    diagnostics.push({
      id: "wifi_dropped",
      serial: wifi.address,
      title: "A Wi-Fi phone dropped off the network",
      detail,
      steps: [
        "Keep the phone on the same Wi-Fi network as this PC, and keep Wireless debugging on.",
        "Wireless debugging turns off when the phone restarts. Turn it back on in Settings, Developer options, Wireless debugging, and Ghosthands reconnects by itself.",
        "The connect port changes when Wireless debugging is turned off and on. Ghosthands looks the phone up on the network by its serial, so you don't need to enter the new port.",
        "Turn Reconnect off and on under Remembered Wi-Fi devices to retry now, or pair the phone again if it still doesn't connect.",
      ],
    });
  }

  return diagnostics;
}
