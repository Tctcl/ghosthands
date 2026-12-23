import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_USAGE_SETTINGS,
  type UsageDeleteResult,
  type UsageSettings,
  type UsageSharingState,
  type UsageUiEvent,
} from "../../../shared/usage/index.js";

/** Shown when sharing cannot be read: setup and settings then leave sharing out. */
const UNAVAILABLE: UsageSharingState = { available: false, settings: DEFAULT_USAGE_SETTINGS, sharedRuns: 0 };

export interface UsageController {
  /** Undefined until the first read finishes. */
  readonly state: UsageSharingState | undefined;
  /** The last error from reading or saving, in words the user can act on. */
  readonly error: string | undefined;
  /** Saves settings and returns true on success. */
  readonly save: (settings: UsageSettings) => Promise<boolean>;
  readonly refresh: () => Promise<void>;
  readonly preview: () => Promise<string>;
  readonly deleteShared: () => Promise<UsageDeleteResult>;
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Something went wrong with sharing. Try again.";
}

/** Reads and saves usage sharing through the main process. */
export function useUsage(): UsageController {
  const [state, setState] = useState<UsageSharingState>();
  const [error, setError] = useState<string>();

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setState(await window.ghosthands.usageState());
      setError(undefined);
    } catch (cause) {
      setState(UNAVAILABLE);
      setError(messageOf(cause));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.usageState().then(
      (next) => {
        if (cancelled) return;
        setState(next);
        setError(undefined);
      },
      (cause: unknown) => {
        if (cancelled) return;
        setState(UNAVAILABLE);
        setError(messageOf(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const save = useCallback(async (settings: UsageSettings): Promise<boolean> => {
    try {
      setState(await window.ghosthands.setUsageSettings(settings));
      setError(undefined);
      return true;
    } catch (cause) {
      setError(messageOf(cause));
      return false;
    }
  }, []);

  const preview = useCallback(() => window.ghosthands.usagePreview(), []);

  const deleteShared = useCallback(async (): Promise<UsageDeleteResult> => {
    try {
      const result = await window.ghosthands.deleteSharedUsage();
      await refresh();
      return result;
    } catch (cause) {
      return { ok: false, error: messageOf(cause) };
    }
  }, [refresh]);

  return { state, error, save, refresh, preview, deleteShared };
}

/** Sends one window event to the main process. Never throws: a page must not break because of it. */
export function recordUsage(event: UsageUiEvent): void {
  try {
    window.ghosthands.recordUsage(event);
  } catch {
    // Recording is best effort. The screen keeps working.
  }
}
