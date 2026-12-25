import { z } from "zod";
import { WHATS_NEW } from "./whats-new.js";

/** Steps of the first-launch setup flow, in order. The last one, camera and audio, is optional. */
export const SETUP_STEP_IDS = ["welcome", "adb", "connect", "choice", "media"] as const;
export type SetupStepId = (typeof SETUP_STEP_IDS)[number];
export const setupStepIdSchema = z.enum(SETUP_STEP_IDS);

/** What the user wants to do first at the end of setup. */
export const SETUP_CHOICES = ["use", "agents", "automate", "games", "camera", "rescue"] as const;
export type SetupChoice = (typeof SETUP_CHOICES)[number];
export const setupChoiceSchema = z.enum(SETUP_CHOICES);

/** Steps of the general interactive guide. */
export const TOUR_STEP_IDS = [
  "top-bar",
  "mode-switcher",
  "control-switch",
  "pause",
  "stage-controls",
  "mode-panel",
  "timeline",
  "settings",
] as const;
export type TourStepId = (typeof TOUR_STEP_IDS)[number];
export const tourStepIdSchema = z.enum(TOUR_STEP_IDS);

/** Modes that have a short first-time tour. */
export const TOUR_MODES = ["agents", "camera", "games", "rescue", "many"] as const;
export type TourMode = (typeof TOUR_MODES)[number];
export const tourModeSchema = z.enum(TOUR_MODES);

export interface OnboardingProgress {
  readonly setupCompleted: boolean;
  readonly setupDismissed: boolean;
  readonly setupSteps: readonly SetupStepId[];
  readonly tourCompleted: boolean;
  readonly tourDismissed: boolean;
  readonly tourSteps: readonly TourStepId[];
  readonly seenModeTours: readonly TourMode[];
  /** The last "What's new" the user has seen. */
  readonly seenNews?: string | undefined;
}

export const DEFAULT_ONBOARDING_PROGRESS: OnboardingProgress = {
  setupCompleted: false,
  setupDismissed: false,
  setupSteps: [],
  tourCompleted: false,
  tourDismissed: false,
  tourSteps: [],
  seenModeTours: [],
};

export const onboardingProgressSchema: z.ZodType<OnboardingProgress> = z
  .object({
    setupCompleted: z.boolean(),
    setupDismissed: z.boolean(),
    setupSteps: z.array(setupStepIdSchema).max(SETUP_STEP_IDS.length),
    tourCompleted: z.boolean(),
    tourDismissed: z.boolean(),
    tourSteps: z.array(tourStepIdSchema).max(TOUR_STEP_IDS.length),
    seenModeTours: z.array(tourModeSchema).max(TOUR_MODES.length),
    seenNews: z.string().max(40).optional(),
  })
  .strict();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function uniqueKnown<T extends string>(items: readonly string[], allowed: readonly T[]): T[] {
  const chosen: T[] = [];
  for (const item of items) {
    const known = allowed.find((candidate) => candidate === item);
    if (known !== undefined && !chosen.includes(known)) {
      chosen.push(known);
    }
  }
  return chosen;
}

/** Tolerant parser for the saved progress. Unknown or malformed fields become defaults. */
export function normalizeOnboardingProgress(value: unknown): OnboardingProgress {
  if (!isRecord(value)) {
    return { ...DEFAULT_ONBOARDING_PROGRESS, setupSteps: [], tourSteps: [], seenModeTours: [] };
  }
  return {
    setupCompleted: value["setupCompleted"] === true,
    setupDismissed: value["setupDismissed"] === true,
    setupSteps: uniqueKnown(stringList(value["setupSteps"]), SETUP_STEP_IDS),
    tourCompleted: value["tourCompleted"] === true,
    tourDismissed: value["tourDismissed"] === true,
    tourSteps: uniqueKnown(stringList(value["tourSteps"]), TOUR_STEP_IDS),
    seenModeTours: uniqueKnown(stringList(value["seenModeTours"]), TOUR_MODES),
    ...(typeof value["seenNews"] === "string" ? { seenNews: value["seenNews"].slice(0, 40) } : {}),
  };
}

/** Reads saved progress from a JSON string; broken data falls back to the defaults. */
export function parseOnboardingProgress(raw: string | undefined): OnboardingProgress {
  if (raw === undefined || raw.trim() === "") {
    return { ...DEFAULT_ONBOARDING_PROGRESS, setupSteps: [], tourSteps: [], seenModeTours: [] };
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_ONBOARDING_PROGRESS, setupSteps: [], tourSteps: [], seenModeTours: [] };
  }
  return normalizeOnboardingProgress(value);
}

function addUnique<T>(items: readonly T[], item: T): T[] {
  return items.includes(item) ? [...items] : [...items, item];
}

export function isSetupStepId(value: string): value is SetupStepId {
  return SETUP_STEP_IDS.some((step) => step === value);
}

export function isTourStepId(value: string): value is TourStepId {
  return TOUR_STEP_IDS.some((step) => step === value);
}

export function firstIncompleteSetupStep(progress: OnboardingProgress): SetupStepId {
  for (const step of SETUP_STEP_IDS) {
    if (!progress.setupSteps.includes(step)) return step;
  }
  return "choice";
}

export function withSetupStep(progress: OnboardingProgress, step: SetupStepId): OnboardingProgress {
  return { ...progress, setupSteps: addUnique(progress.setupSteps, step) };
}

export function completeSetup(progress: OnboardingProgress): OnboardingProgress {
  return {
    ...progress,
    setupCompleted: true,
    setupDismissed: false,
    setupSteps: [...SETUP_STEP_IDS],
    // Nothing is new to someone who just started.
    seenNews: WHATS_NEW.id,
  };
}

export function dismissSetup(progress: OnboardingProgress): OnboardingProgress {
  return { ...progress, setupDismissed: true, seenNews: WHATS_NEW.id };
}

export function restartSetup(progress: OnboardingProgress): OnboardingProgress {
  return { ...progress, setupCompleted: false, setupDismissed: false, setupSteps: [] };
}

export function withTourStep(progress: OnboardingProgress, step: TourStepId): OnboardingProgress {
  return { ...progress, tourSteps: addUnique(progress.tourSteps, step) };
}

export function completeTour(progress: OnboardingProgress): OnboardingProgress {
  return { ...progress, tourCompleted: true, tourDismissed: false };
}

export function dismissTour(progress: OnboardingProgress): OnboardingProgress {
  return { ...progress, tourDismissed: true };
}

export function restartTour(progress: OnboardingProgress): OnboardingProgress {
  return { ...progress, tourCompleted: false, tourDismissed: false, tourSteps: [] };
}

export function markModeTourSeen(progress: OnboardingProgress, mode: TourMode): OnboardingProgress {
  return { ...progress, seenModeTours: addUnique(progress.seenModeTours, mode) };
}
