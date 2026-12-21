import type { IconName } from "./Icons";

export const SETTINGS_PAGES = [
  { id: "agents", label: "Agents and MCP", icon: "key" },
  { id: "configure", label: "Configure agents", icon: "terminal" },
  { id: "scripts", label: "Script API and SDKs", icon: "code" },
  { id: "devices", label: "Devices and adb", icon: "usb" },
  { id: "appearance", label: "Appearance", icon: "sun" },
  { id: "about", label: "About", icon: "info" },
] as const satisfies readonly { readonly id: string; readonly label: string; readonly icon: IconName }[];

export type SettingsPageId = (typeof SETTINGS_PAGES)[number]["id"];

export function settingsPageLabel(id: SettingsPageId): string {
  return SETTINGS_PAGES.find((page) => page.id === id)?.label ?? id;
}
