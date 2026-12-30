import type { ActivityEntry } from "../../shared/agents.js";
import type { IconName } from "./Icons";
import type { ScreenRefKind } from "./canvas/screens";

/** The kinds of things that can have a panel, a row in the dock, an activity row or a question. */
export type DeviceKind = "phone" | "browser" | "app";

const KIND_ICONS: Readonly<Record<DeviceKind, IconName>> = {
  phone: "phone",
  browser: "globe",
  app: "monitor",
};

/** The one icon each kind of device uses everywhere in the window. */
export function kindIcon(kind: DeviceKind): IconName {
  return KIND_ICONS[kind];
}

export function screenKind(screen: { readonly kind: ScreenRefKind }): DeviceKind {
  if (screen.kind === "browser" || screen.kind === "own-browser") return "browser";
  if (screen.kind === "app") return "app";
  return "phone";
}

/**
 * Reads the kind from a device key. Phone serials are adb serials, browser sessions are
 * browser ids such as "browser-1", and apps are "app-1" or the desktop keys the hub uses.
 */
export function deviceKindForKey(key: string | undefined): DeviceKind {
  const value = (key ?? "").trim().toLowerCase();
  if (value === "") return "phone";
  if (value === "browser" || value.startsWith("browser-") || value.startsWith("browser@") || value.startsWith("browser:")) {
    return "browser";
  }
  if (
    value === "desktop" ||
    value.startsWith("desktop:") ||
    value === "pc" ||
    value.startsWith("app-") ||
    value.endsWith("#app")
  ) {
    return "app";
  }
  return "phone";
}

/** The kind of device behind an activity row, from its serial and tool. */
export function activityDeviceKind(
  entry: Pick<ActivityEntry, "serial" | "tool" | "deviceName">,
): DeviceKind {
  const fromTool = entry.tool.toLowerCase();
  if (fromTool.startsWith("browser")) return "browser";
  if (fromTool.startsWith("desktop")) return "app";
  const fromKey = deviceKindForKey(entry.serial);
  if (fromKey !== "phone") return fromKey;
  const name = entry.deviceName.toLowerCase();
  if (name.startsWith("browser ") || name.startsWith("browser-")) return "browser";
  if (name === "this pc" || name === "this computer" || name.startsWith("apps on this computer")) return "app";
  return "phone";
}

/** The kind of a question, from the serial or device name the asking agent gave. */
export function questionDeviceKind(
  serial: string | undefined,
  deviceName: string | undefined,
): DeviceKind | undefined {
  if (serial === undefined && deviceName === undefined) return undefined;
  const fromKey = deviceKindForKey(serial);
  if (fromKey !== "phone") return fromKey;
  const name = (deviceName ?? "").trim().toLowerCase();
  if (name === "this pc" || name === "this computer" || name.startsWith("apps on this computer")) return "app";
  if (name === "browser" || name.startsWith("browser ") || name.startsWith("browser-") || name.startsWith("browser@")) {
    return "browser";
  }
  return "phone";
}
