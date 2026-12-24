import { useCallback, useEffect, useState } from "react";
import type { CameraStreamStatus } from "../../shared/camera.js";

export interface DualCameraViewState {
  readonly status: CameraStreamStatus | "idle";
  readonly message?: string;
}

export interface DualCameraView {
  /** Front and back at once on one phone. */
  readonly stateFor: (serial: string) => DualCameraViewState;
  readonly start: (serial: string) => Promise<string | undefined>;
  readonly stop: (serial: string) => Promise<void>;
}

const IDLE: DualCameraViewState = { status: "idle" };

/** Follows the phones that show both cameras, for the lifetime of the app. */
export function useDualCamera(): DualCameraView {
  const [states, setStates] = useState<Readonly<Record<string, DualCameraViewState>>>({});

  const note = useCallback((serial: string, state: DualCameraViewState) => {
    setStates((current) => ({ ...current, [serial]: state }));
  }, []);

  useEffect(
    () =>
      window.ghosthands.onDualCameraEvent((event) => {
        if (event.type !== "status") return;
        note(event.serial, {
          status: event.status,
          ...(event.message === undefined ? {} : { message: event.message }),
        });
      }),
    [note],
  );

  const start = useCallback(
    async (serial: string): Promise<string | undefined> => {
      let problem: string;
      try {
        const result = await window.ghosthands.dualCameraStart(serial);
        if (result.ok) return undefined;
        problem = result.error;
      } catch (error) {
        problem = error instanceof Error ? error.message : String(error);
      }
      note(serial, { status: "error", message: problem });
      return problem;
    },
    [note],
  );

  const stop = useCallback((serial: string) => window.ghosthands.dualCameraStop(serial), []);
  const stateFor = useCallback((serial: string) => states[serial] ?? IDLE, [states]);

  return { stateFor, start, stop };
}
