import { connectionKind, type Device } from "../../shared/devices.js";

export const MANY_GROUPS = [
  { id: "all", label: "All" },
  { id: "usb", label: "USB" },
  { id: "wifi", label: "Wi-Fi" },
  { id: "emulator", label: "Emulator" },
] as const;

export type ManyGroup = (typeof MANY_GROUPS)[number]["id"];

export function deviceInGroup(device: Device | undefined, serial: string, group: ManyGroup): boolean {
  if (group === "all") return true;
  const kind = connectionKind(device ?? { serial, state: "device" });
  return kind === group;
}
