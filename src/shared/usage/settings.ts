import { z } from "zod";
import {
  DEFAULT_SEND_INTERVAL,
  SEND_INTERVALS,
  SETUP_STEPS,
  TIMELINE_CONTROLS,
  TIMELINE_PAGES,
  USAGE_CATEGORIES,
  categoriesForLevel,
  type SendInterval,
  type UsageCategory,
  type UsageLevel,
} from "./enums.js";
import { featureSchema } from "./report.js";

/**
 * Where usage reports go. Undefined until the server is online: then nothing is recorded or sent,
 * and neither setup nor settings mention sharing.
 */
export const USAGE_ENDPOINT: string | undefined = undefined;

export type UsageCategorySwitches = Readonly<Record<UsageCategory, boolean>>;

export interface UsageSettings {
  /** False until the user picked one of the three buttons. Nothing is recorded or sent before that. */
  readonly answered: boolean;
  readonly categories: UsageCategorySwitches;
  readonly interval: SendInterval;
}

export function switchesForLevel(level: UsageLevel): UsageCategorySwitches {
  const on = categoriesForLevel(level);
  return {
    basics: on.includes("basics"),
    phones: on.includes("phones"),
    problems: on.includes("problems"),
    features: on.includes("features"),
    agents: on.includes("agents"),
    timeline: on.includes("timeline"),
  };
}

export const DEFAULT_USAGE_SETTINGS: UsageSettings = {
  answered: false,
  categories: switchesForLevel("none"),
  interval: DEFAULT_SEND_INTERVAL,
};

export const usageSettingsSchema: z.ZodType<UsageSettings> = z
  .object({
    answered: z.boolean(),
    categories: z
      .object({
        basics: z.boolean(),
        phones: z.boolean(),
        problems: z.boolean(),
        features: z.boolean(),
        agents: z.boolean(),
        timeline: z.boolean(),
      })
      .strict(),
    interval: z.enum(SEND_INTERVALS),
  })
  .strict();

export function isSharingAnything(settings: UsageSettings): boolean {
  return settings.answered && USAGE_CATEGORIES.some((category) => settings.categories[category]);
}

/** The level the switches add up to, or undefined for a mix of the user's own. */
export function levelForSwitches(categories: UsageCategorySwitches): UsageLevel | undefined {
  return (["all", "basics", "none"] as const).find((level) => {
    const preset = switchesForLevel(level);
    return USAGE_CATEGORIES.every((category) => preset[category] === categories[category]);
  });
}

/** What the settings page shows. */
export interface UsageSharingState {
  /** False while no server is set up. Setup and settings then leave sharing out. */
  readonly available: boolean;
  readonly settings: UsageSettings;
  /** How many app runs were shared and can still be deleted from the server. */
  readonly sharedRuns: number;
  /** ISO time of the last report that arrived. */
  readonly lastSentAt?: string;
}

export type UsageDeleteResult = { readonly ok: true; readonly deleted: number } | { readonly ok: false; readonly error: string };

/** The only things the window itself reports. Everything else is seen by the main process. */
export const usageUiEventSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("page_opened"), page: z.enum(TIMELINE_PAGES) }).strict(),
  z.object({ kind: z.literal("setup_step"), step: z.enum(SETUP_STEPS) }).strict(),
  z.object({ kind: z.literal("setup_help") }).strict(),
  z.object({ kind: z.literal("button"), control: z.enum(TIMELINE_CONTROLS) }).strict(),
  z.object({ kind: z.literal("feature_opened"), feature: featureSchema }).strict(),
]);
export type UsageUiEvent = z.infer<typeof usageUiEventSchema>;
