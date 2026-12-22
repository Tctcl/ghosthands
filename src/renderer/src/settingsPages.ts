import type { IconName } from "./Icons";

export const SETTINGS_PAGES = [
  { id: "general", label: "General", icon: "sliders" },
  { id: "phone", label: "Phone, video and audio", icon: "phone" },
  { id: "agents", label: "Agents and MCP", icon: "key" },
  { id: "scripts", label: "Script API and SDKs", icon: "code" },
  { id: "privacy", label: "Privacy and logs", icon: "shield" },
  { id: "about", label: "About", icon: "info" },
] as const satisfies readonly { readonly id: string; readonly label: string; readonly icon: IconName }[];

export type SettingsPageId = (typeof SETTINGS_PAGES)[number]["id"];

export function settingsPageLabel(id: SettingsPageId): string {
  return SETTINGS_PAGES.find((page) => page.id === id)?.label ?? id;
}
