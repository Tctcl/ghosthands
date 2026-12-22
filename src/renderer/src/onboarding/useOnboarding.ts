import { useCallback, useEffect, useState } from "react";
import { DEFAULT_ONBOARDING_PROGRESS, type OnboardingProgress } from "../../../shared/onboarding.js";

export interface OnboardingController {
  /** Undefined until the settings IPC finishes loading. */
  readonly progress: OnboardingProgress | undefined;
  /** Saves a new progress value locally and through validated IPC. */
  readonly update: (next: OnboardingProgress) => void;
}

function defaultProgress(): OnboardingProgress {
  return { ...DEFAULT_ONBOARDING_PROGRESS, setupSteps: [], tourSteps: [], seenModeTours: [] };
}

/** Loads and saves onboarding progress in the main process settings file. */
export function useOnboarding(): OnboardingController {
  const [progress, setProgress] = useState<OnboardingProgress>();

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.getOnboarding().then(
      (value) => {
        if (!cancelled) setProgress(value);
      },
      () => {
        if (!cancelled) setProgress(defaultProgress());
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const update = useCallback((next: OnboardingProgress) => {
    setProgress(next);
    void window.ghosthands.setOnboarding(next).then(
      (saved) => {
        setProgress((current) => (current === next ? saved : current));
      },
      () => {
        // Keep the in-memory progress for this window; the next change tries again.
      },
    );
  }, []);

  return { progress, update };
}
