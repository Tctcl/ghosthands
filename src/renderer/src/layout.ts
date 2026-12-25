import type { ModeStorage } from "./modes";

export type Theme = "dark" | "light";
export type MotionPreference = "system" | "reduced";

/** How much of the activity list at the right edge shows. */
export type ActivityView = "full" | "minimal" | "hidden";

export interface LayoutState {
  readonly panelHidden: boolean;
  readonly activityView: ActivityView;
  readonly rotated: boolean;
  readonly theme: Theme;
  readonly motion: MotionPreference;
}

export const LAYOUT_STORAGE_KEY = "ghosthands.layout";

export const DEFAULT_LAYOUT: LayoutState = {
  panelHidden: false,
  activityView: "full",
  rotated: false,
  theme: "dark",
  motion: "system",
};

export type LayoutAction =
  | { readonly type: "toggle-panel" }
  | { readonly type: "set-panel"; readonly hidden: boolean }
  | { readonly type: "set-activity"; readonly view: ActivityView }
  | { readonly type: "toggle-rotate" }
  | { readonly type: "reset-stage" }
  | { readonly type: "set-theme"; readonly theme: Theme }
  | { readonly type: "set-motion"; readonly motion: MotionPreference };

export function layoutReducer(state: LayoutState, action: LayoutAction): LayoutState {
  switch (action.type) {
    case "toggle-panel":
      return { ...state, panelHidden: !state.panelHidden };
    case "set-panel":
      return { ...state, panelHidden: action.hidden };
    case "set-activity":
      return { ...state, activityView: action.view };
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

function parseActivityView(value: Record<string, unknown>): ActivityView {
  const view = value["activityView"];
  if (view === "full" || view === "minimal" || view === "hidden") return view;
  // Saved while the list was a strip at the bottom that could only collapse.
  return value["timelineCollapsed"] === true ? "minimal" : DEFAULT_LAYOUT.activityView;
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
    panelHidden: typeof value["panelHidden"] === "boolean" ? value["panelHidden"] : DEFAULT_LAYOUT.panelHidden,
    activityView: parseActivityView(value),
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
