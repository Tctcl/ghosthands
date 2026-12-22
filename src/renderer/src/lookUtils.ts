import type { Device } from "../../shared/devices.js";
import { defaultDeviceLook, type DeviceIcon, type DeviceLook } from "../../shared/looks.js";
import type { IconName } from "./Icons";

const ICON_NAMES: Readonly<Record<DeviceIcon, IconName>> = {
  phone: "phone",
  tablet: "phone",
  switch: "gamepad",
  handheld: "gamepad",
  tv: "video",
  watch: "phone",
};

/** The closest shell icon for a saved look icon. */
export function lookIcon(icon: DeviceIcon): IconName {
  return ICON_NAMES[icon];
}

/** Reads a device's look from the supplied map, falling back to its model name and default icon. */
export function resolveDeviceLook(device: Device, looks?: Readonly<Record<string, DeviceLook>>): DeviceLook {
  return looks?.[device.serial] ?? defaultDeviceLook(device.serial, device.model, "android");
}
