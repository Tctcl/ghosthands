import type { IconName } from "./Icons";

export const SETTINGS_PAGES = [
  { id: "general", label: "General", icon: "sliders" },
  { id: "devices", label: "Devices", icon: "phone" },
  { id: "av", label: "Audio and video", icon: "volume" },
  { id: "agents", label: "Agents and permissions", icon: "key" },
  { id: "adapters", label: "App adapters", icon: "layers" },
  { id: "helpers", label: "Helpers", icon: "shield" },
  { id: "knowledge", label: "Knowledge", icon: "files" },
  { id: "shortcuts", label: "Shortcuts", icon: "keyboard" },
  { id: "updates", label: "Updates", icon: "refresh" },
  { id: "sharing", label: "Sharing", icon: "timeline" },
  { id: "about", label: "About", icon: "info" },
] as const satisfies readonly { readonly id: string; readonly label: string; readonly icon: IconName }[];

export type SettingsPageId = (typeof SETTINGS_PAGES)[number]["id"];

/** Pages shown in this build. Sharing is listed only while usage sharing is available. */
export function settingsPagesFor(options: { readonly sharing: boolean }): readonly (typeof SETTINGS_PAGES)[number][] {
  return SETTINGS_PAGES.filter((page) => page.id !== "sharing" || options.sharing);
}

export function settingsPageLabel(id: SettingsPageId): string {
  return SETTINGS_PAGES.find((page) => page.id === id)?.label ?? id;
}
