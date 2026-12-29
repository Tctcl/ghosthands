import { FEATURES, TIMELINE_CONTROLS, TIMELINE_PAGES } from "../../../shared/usage/index.js";
import type { AppView } from "../views/routing";

/** Pure mapping from what the window shows to what usage sharing may record. */

export type UsagePage = (typeof TIMELINE_PAGES)[number];
export type UsageControl = (typeof TIMELINE_CONTROLS)[number];
export type UsageFeature = (typeof FEATURES)[number];

/** Setup steps the window reports. Switch and the sharing step are not reported. */
export const USAGE_SETUP_STEP_EVENTS = ["welcome", "adb", "phone", "media", "agents"] as const;
export type UsageSetupStepEvent = (typeof USAGE_SETUP_STEP_EVENTS)[number];

export function usagePageForView(view: AppView): UsagePage {
  switch (view.kind) {
    case "canvas":
      return "canvas";
    case "workspace":
    case "rescue":
      return "device";
    case "audio":
      return "audio";
    case "macros":
      return "macros";
    case "flows":
    case "settings":
      return "settings";
    case "setup":
      return "setup";
  }
}

/** A feature only where its own page or panel is the view: macros, rescue tools and the agents settings. */
export function usageFeatureForView(view: AppView): UsageFeature | undefined {
  if (view.kind === "macros") return "macros";
  if (view.kind === "rescue" || (view.kind === "workspace" && view.section === "rescue")) return "rescue";
  if (view.kind === "settings" && view.section === "agents") return "agents";
  return undefined;
}

export function usageSetupStepEvent(step: string): UsageSetupStepEvent | undefined {
  return USAGE_SETUP_STEP_EVENTS.find((known) => known === step);
}

/** The control for a data-usage value, or undefined when it is not on the list. */
export function usageControlOf(value: string | undefined): UsageControl | undefined {
  return TIMELINE_CONTROLS.find((control) => control === value);
}
