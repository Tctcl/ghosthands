import { useCallback, useEffect, useState } from "react";
import type { MacroRecordingState } from "../../../shared/macros.js";

export interface MacroRecordingView {
  readonly state: MacroRecordingState;
  readonly busy: boolean;
  readonly error: string | undefined;
  readonly start: () => Promise<void>;
  readonly stop: () => Promise<MacroRecordingState | undefined>;
  readonly discard: () => Promise<void>;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The main process recording state, shared by the Macros panel and the left rail. */
export function useMacroRecording(): MacroRecordingView {
  const [state, setState] = useState<MacroRecordingState>({ recording: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => window.ghosthands.onMacroRecording((next) => setState(next)), []);

  const start = useCallback(async (): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      await window.ghosthands.startMacroRecording();
      setState((current) => ({ ...current, recording: true }));
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }, []);

  const stop = useCallback(async (): Promise<MacroRecordingState | undefined> => {
    setBusy(true);
    setError(undefined);
    try {
      const next = await window.ghosthands.stopMacroRecording();
      setState(next);
      return next;
    } catch (cause) {
      setError(errorText(cause));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);

  const discard = useCallback(async (): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      await window.ghosthands.discardMacroRecording();
      setState({ recording: false });
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }, []);

  return { state, busy, error, start, stop, discard };
}
