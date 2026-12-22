/**
 * Legacy render-only mode labels kept for components the canvas merge step has not replaced yet
 * (Stage, DeviceScreen, SettingsPanels). The shell itself has no mode switch or mode routing.
 */
export const MODES = [
  { id: "use", label: "Use" },
  { id: "agents", label: "Agents" },
  { id: "camera", label: "Camera and audio" },
  { id: "games", label: "Games" },
  { id: "rescue", label: "Rescue" },
  { id: "many", label: "Many phones" },
] as const;

export type Mode = (typeof MODES)[number]["id"];

export interface ModeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function modeLabel(mode: Mode): string {
  return MODES.find((item) => item.id === mode)?.label ?? mode;
}
