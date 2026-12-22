import type { ModeStorage } from "./modes";

export type Theme = "dark" | "light";
export type MotionPreference = "system" | "reduced";

export interface LayoutState {
  readonly sidebarCollapsed: boolean;
  readonly panelHidden: boolean;
  readonly timelineCollapsed: boolean;
  readonly rotated: boolean;
  readonly theme: Theme;
  readonly motion: MotionPreference;
}

export const LAYOUT_STORAGE_KEY = "ghosthands.layout";

export const DEFAULT_LAYOUT: LayoutState = {
  sidebarCollapsed: false,
  panelHidden: false,
  timelineCollapsed: false,
  rotated: false,
  theme: "dark",
  motion: "system",
};

export type LayoutAction =
  | { readonly type: "toggle-sidebar" }
  | { readonly type: "set-sidebar"; readonly collapsed: boolean }
  | { readonly type: "toggle-panel" }
  | { readonly type: "set-panel"; readonly hidden: boolean }
  | { readonly type: "toggle-timeline" }
  | { readonly type: "set-timeline"; readonly collapsed: boolean }
  | { readonly type: "toggle-rotate" }
  | { readonly type: "reset-stage" }
  | { readonly type: "set-theme"; readonly theme: Theme }
  | { readonly type: "set-motion"; readonly motion: MotionPreference };

export function layoutReducer(state: LayoutState, action: LayoutAction): LayoutState {
  switch (action.type) {
    case "toggle-sidebar":
      return { ...state, sidebarCollapsed: !state.sidebarCollapsed };
    case "set-sidebar":
      return { ...state, sidebarCollapsed: action.collapsed };
    case "toggle-panel":
      return { ...state, panelHidden: !state.panelHidden };
    case "set-panel":
      return { ...state, panelHidden: action.hidden };
    case "toggle-timeline":
      return { ...state, timelineCollapsed: !state.timelineCollapsed };
    case "set-timeline":
      return { ...state, timelineCollapsed: action.collapsed };
    case "toggle-rotate":
      return { ...state, rotated: !state.rotated };
    case "reset-stage":
      return { ...state, rotated: false };
    case "set-theme":
      return { ...state, theme: action.theme };
    case "set-motion":
      return { ...state, motion: action.motion };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads a saved layout, keeping defaults for any missing or malformed field. */
export function parseLayout(raw: string | null | undefined): LayoutState {
  if (raw === null || raw === undefined || raw.trim() === "") return DEFAULT_LAYOUT;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return DEFAULT_LAYOUT;
  }
  if (!isRecord(value)) return DEFAULT_LAYOUT;
  return {
    sidebarCollapsed: typeof value["sidebarCollapsed"] === "boolean" ? value["sidebarCollapsed"] : DEFAULT_LAYOUT.sidebarCollapsed,
    panelHidden: typeof value["panelHidden"] === "boolean" ? value["panelHidden"] : DEFAULT_LAYOUT.panelHidden,
    timelineCollapsed:
      typeof value["timelineCollapsed"] === "boolean" ? value["timelineCollapsed"] : DEFAULT_LAYOUT.timelineCollapsed,
    rotated: typeof value["rotated"] === "boolean" ? value["rotated"] : DEFAULT_LAYOUT.rotated,
    theme: value["theme"] === "light" ? "light" : "dark",
    motion: value["motion"] === "reduced" ? "reduced" : "system",
  };
}

export function loadLayout(storage: ModeStorage): LayoutState {
  try {
    return parseLayout(storage.getItem(LAYOUT_STORAGE_KEY));
  } catch {
    return DEFAULT_LAYOUT;
  }
}

/** The remembered theme, or the system preference when the user has not chosen one yet. */
export function storedTheme(storage: ModeStorage, prefersLight: boolean): Theme {
  try {
    const raw = storage.getItem(LAYOUT_STORAGE_KEY);
    if (raw !== null) {
      const value: unknown = JSON.parse(raw);
      if (typeof value === "object" && value !== null && !Array.isArray(value)) {
        const theme = (value as Record<string, unknown>)["theme"];
        if (theme === "light" || theme === "dark") return theme;
      }
    }
  } catch {
    // Storage can be unavailable or malformed; fall through to the system preference.
  }
  return prefersLight ? "light" : "dark";
}

export function saveLayout(storage: ModeStorage, state: LayoutState): void {
  try {
    storage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage can be unavailable; the layout still works for this window.
  }
}

/** What the stage toolbar shows for the current panel and sidebar state. */
export function panelsVisible(state: LayoutState): { readonly sidebar: boolean; readonly panel: boolean } {
  return { sidebar: !state.sidebarCollapsed, panel: !state.panelHidden };
}
