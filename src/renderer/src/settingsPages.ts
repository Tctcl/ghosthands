import type { IconName } from "./Icons";

export const SETTINGS_PAGES = [
  { id: "general", label: "General", icon: "sliders" },
  { id: "devices", label: "Devices", icon: "phone" },
  { id: "av", label: "Audio and video", icon: "volume" },
  { id: "agents", label: "Agents and permissions", icon: "key" },
  { id: "shortcuts", label: "Shortcuts", icon: "keyboard" },
  { id: "updates", label: "Updates", icon: "refresh" },
  { id: "about", label: "About", icon: "info" },
] as const satisfies readonly { readonly id: string; readonly label: string; readonly icon: IconName }[];

export type SettingsPageId = (typeof SETTINGS_PAGES)[number]["id"];

export function settingsPageLabel(id: SettingsPageId): string {
  return SETTINGS_PAGES.find((page) => page.id === id)?.label ?? id;
}
