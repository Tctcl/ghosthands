import { isReady, type Device } from "../../shared/devices.js";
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

/**
 * One entry per physical phone: the same phone over USB and Wi-Fi, or found twice on Wi-Fi, shares
 * a hardware id. A ready connection wins, then the one already in use, then the first.
 */
export function onePerPhone(
  devices: readonly Device[],
  looks: Readonly<Record<string, DeviceLook>>,
  inUse: (serial: string) => boolean = () => false,
): readonly Device[] {
  const rank = (device: Device): number => (isReady(device) ? 2 : 0) + (inUse(device.serial) ? 1 : 0);
  const byPhone = new Map<string, Device>();
  for (const device of devices) {
    const phone = looks[device.serial]?.hardwareId ?? device.serial;
    const known = byPhone.get(phone);
    if (known === undefined || rank(device) > rank(known)) byPhone.set(phone, device);
  }
  return [...byPhone.values()];
}
