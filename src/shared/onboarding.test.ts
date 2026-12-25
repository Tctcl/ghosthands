import { describe, expect, it } from "vitest";
import { WHATS_NEW } from "./whats-new.js";
import {
  completeSetup,
  completeTour,
  DEFAULT_ONBOARDING_PROGRESS,
  dismissSetup,
  dismissTour,
  firstIncompleteSetupStep,
  markModeTourSeen,
  normalizeOnboardingProgress,
  onboardingProgressSchema,
  parseOnboardingProgress,
  restartSetup,
  restartTour,
  SETUP_STEP_IDS,
  withSetupStep,
  withTourStep,
} from "./onboarding.js";

describe("onboarding progress", () => {
  it("accepts the default state and valid updates in the strict schema", () => {
    expect(onboardingProgressSchema.safeParse(DEFAULT_ONBOARDING_PROGRESS).success).toBe(true);
    const progress = {
      setupCompleted: true,
      setupDismissed: false,
      setupSteps: ["welcome", "adb", "connect", "choice"],
      tourCompleted: false,
      tourDismissed: false,
      tourSteps: ["top-bar", "pause"],
      seenModeTours: ["games", "agents"],
    };
    const parsed = onboardingProgressSchema.safeParse(progress);
    expect(parsed.success).toBe(true);
    expect(onboardingProgressSchema.parse(progress)).toEqual(progress);
  });

  it("rejects unknown steps, modes and extra keys", () => {
    const base = {
      ...DEFAULT_ONBOARDING_PROGRESS,
      setupSteps: ["welcome"],
      tourSteps: ["top-bar"],
      seenModeTours: ["games"],
    };
    expect(onboardingProgressSchema.safeParse({ ...base, setupSteps: ["nope"] }).success).toBe(false);
    expect(onboardingProgressSchema.safeParse({ ...base, tourSteps: ["sidebar"] }).success).toBe(false);
    expect(onboardingProgressSchema.safeParse({ ...base, seenModeTours: ["use"] }).success).toBe(false);
    expect(onboardingProgressSchema.safeParse({ ...base, extra: true }).success).toBe(false);
    expect(onboardingProgressSchema.safeParse({ ...base, setupSteps: Array(10).fill("welcome") }).success).toBe(false);
  });

  it("tolerates broken or partial saved data", () => {
    expect(parseOnboardingProgress(undefined)).toEqual(DEFAULT_ONBOARDING_PROGRESS);
    expect(parseOnboardingProgress("not json")).toEqual(DEFAULT_ONBOARDING_PROGRESS);
    expect(parseOnboardingProgress("[]")).toEqual(DEFAULT_ONBOARDING_PROGRESS);
    expect(
      normalizeOnboardingProgress({
        setupCompleted: true,
        setupSteps: ["welcome", "welcome", "nope", "adb"],
        tourDismissed: "yes",
        tourSteps: ["pause", 7, "pause", "settings"],
        seenModeTours: ["games", "use", "games"],
      }),
    ).toEqual({
      setupCompleted: true,
      setupDismissed: false,
      setupSteps: ["welcome", "adb"],
      tourCompleted: false,
      tourDismissed: false,
      tourSteps: ["pause", "settings"],
      seenModeTours: ["games"],
    });
  });

  it("tracks setup steps, dismissal and completion without duplicates", () => {
    let progress = withSetupStep(DEFAULT_ONBOARDING_PROGRESS, "welcome");
    progress = withSetupStep(progress, "welcome");
    progress = withSetupStep(progress, "adb");
    expect(progress.setupSteps).toEqual(["welcome", "adb"]);
    expect(firstIncompleteSetupStep(progress)).toBe("connect");
    expect(firstIncompleteSetupStep(completeSetup(progress))).toBe("choice");
    expect(completeSetup(progress).setupCompleted).toBe(true);
    expect(dismissSetup(progress).setupDismissed).toBe(true);
    // Only people who update see what's new, not those who just started.
    expect(completeSetup(progress).seenNews).toBe(WHATS_NEW.id);
    expect(normalizeOnboardingProgress({ setupCompleted: true }).seenNews).toBeUndefined();
    expect(normalizeOnboardingProgress(completeSetup(progress)).seenNews).toBe(WHATS_NEW.id);
    const restarted = restartSetup({ ...progress, setupCompleted: true, setupDismissed: true });
    expect(restarted.setupCompleted).toBe(false);
    expect(restarted.setupDismissed).toBe(false);
    expect(restarted.setupSteps).toEqual([]);
    expect(firstIncompleteSetupStep(restarted)).toBe("welcome");
  });

  it("tracks the guide, dismissal, restart and mode tours", () => {
    let progress = withTourStep(DEFAULT_ONBOARDING_PROGRESS, "top-bar");
    progress = withTourStep(progress, "top-bar");
    progress = withTourStep(progress, "pause");
    expect(progress.tourSteps).toEqual(["top-bar", "pause"]);
    expect(completeTour(progress).tourCompleted).toBe(true);
    expect(dismissTour(progress).tourDismissed).toBe(true);
    const restarted = restartTour({ ...progress, tourCompleted: true, tourDismissed: true });
    expect(restarted.tourCompleted).toBe(false);
    expect(restarted.tourDismissed).toBe(false);
    expect(restarted.tourSteps).toEqual([]);
    const seen = markModeTourSeen(markModeTourSeen(progress, "games"), "games");
    expect(seen.seenModeTours).toEqual(["games"]);
    expect(seen.tourSteps).toEqual(["top-bar", "pause"]);
  });
});

describe("optional camera and audio step", () => {
  it("is the last setup step and is marked done by completing setup", () => {
    expect(SETUP_STEP_IDS.at(-1)).toBe("media");
    expect(completeSetup(DEFAULT_ONBOARDING_PROGRESS).setupSteps).toContain("media");
  });

  it("is accepted in saved progress", () => {
    const parsed = normalizeOnboardingProgress({ setupSteps: ["welcome", "media", "nope"] });
    expect(parsed.setupSteps).toEqual(["welcome", "media"]);
  });
});
