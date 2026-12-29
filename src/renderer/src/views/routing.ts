import type { IconName } from "../Icons";
import { SETTINGS_PAGES } from "../settingsPages";

export const WORKSPACE_SECTIONS = [
  { id: "overview", label: "Overview", icon: "phone" },
  { id: "doctor", label: "Doctor", icon: "info" },
  { id: "files", label: "Files", icon: "copy" },
  { id: "mods", label: "Mods", icon: "layers" },
  { id: "backups", label: "Backups", icon: "shield" },
  { id: "rescue", label: "Rescue", icon: "plug" },
] as const satisfies readonly { readonly id: string; readonly label: string; readonly icon: IconName }[];

export const SETTINGS_SECTIONS = SETTINGS_PAGES;

export type WorkspaceSectionId = (typeof WORKSPACE_SECTIONS)[number]["id"];
export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]["id"];

export const DEFAULT_WORKSPACE_SECTION: WorkspaceSectionId = "overview";
export const DEFAULT_SETTINGS_SECTION: SettingsSectionId = "general";
export const DEFAULT_AUDIO_FILTER = "all";

export type AppView =
  | { readonly kind: "canvas" }
  | { readonly kind: "workspace"; readonly deviceKey: string; readonly section: string }
  | { readonly kind: "audio"; readonly filter: string }
  | { readonly kind: "macros" }
  | { readonly kind: "flows" }
  | { readonly kind: "rescue" }
  | { readonly kind: "settings"; readonly section: string }
  | { readonly kind: "setup" };

export const INITIAL_VIEW: AppView = { kind: "canvas" };

export type RouteAction =
  | { readonly type: "open-canvas"; readonly fromAgent?: boolean }
  | { readonly type: "open-workspace"; readonly deviceKey: string; readonly section?: string | undefined }
  | { readonly type: "open-audio"; readonly filter?: string | undefined }
  | { readonly type: "open-macros" }
  | { readonly type: "open-flows" }
  | { readonly type: "open-rescue" }
  | { readonly type: "open-settings"; readonly section?: string | undefined }
  | { readonly type: "open-setup" }
  | { readonly type: "back" };

function sectionOrDefault(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? fallback : trimmed;
}

export interface CanvasHostState {
  readonly active: boolean;
  readonly hidden: boolean;
  readonly inert: boolean;
}

/** The canvas stays mounted off-screen on other pages so its screens keep running. */
export function canvasHostState(view: AppView): CanvasHostState {
  const active = view.kind === "canvas";
  return { active, hidden: !active, inert: !active };
}

/** Pure view switch for the shell. Sub-pages always have a breadcrumb back to the canvas. */
export function routeReducer(view: AppView, action: RouteAction): AppView {
  switch (action.type) {
    case "open-canvas":
      return action.fromAgent === true ? view : { kind: "canvas" };
    case "back":
      return { kind: "canvas" };
    case "open-workspace":
      return {
        kind: "workspace",
        deviceKey: action.deviceKey,
        section: sectionOrDefault(action.section, DEFAULT_WORKSPACE_SECTION),
      };
    case "open-audio":
      return { kind: "audio", filter: sectionOrDefault(action.filter, DEFAULT_AUDIO_FILTER) };
    case "open-macros":
      return { kind: "macros" };
    case "open-flows":
      return { kind: "flows" };
    case "open-rescue":
      return { kind: "rescue" };
    case "open-settings":
      return { kind: "settings", section: sectionOrDefault(action.section, DEFAULT_SETTINGS_SECTION) };
    case "open-setup":
      return { kind: "setup" };
  }
}

export function workspaceSectionLabel(section: string): string {
  return WORKSPACE_SECTIONS.find((item) => item.id === section)?.label ?? section;
}

export function settingsSectionLabel(section: string): string {
  return SETTINGS_SECTIONS.find((item) => item.id === section)?.label ?? section;
}

export function workspaceSectionIcon(section: string): IconName {
  return WORKSPACE_SECTIONS.find((item) => item.id === section)?.icon ?? "phone";
}

export function settingSectionIcon(section: string): IconName {
  return SETTINGS_SECTIONS.find((item) => item.id === section)?.icon ?? "sliders";
}
