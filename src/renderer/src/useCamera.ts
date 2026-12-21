import { useCallback, useEffect, useState } from "react";
import type {
  CameraActionResult,
  CameraModeInfo,
  CameraModeState,
  CameraSettings,
} from "../../shared/camera.js";

export interface CameraView {
  readonly state: CameraModeState | undefined;
  readonly info: CameraModeInfo | undefined;
  readonly start: (settings: CameraSettings) => Promise<CameraActionResult>;
  readonly stop: () => Promise<void>;
  readonly refreshInfo: () => Promise<void>;
}

/** Camera mode state and backend availability as the window sees them. */
export function useCamera(): CameraView {
  const [state, setState] = useState<CameraModeState>();
  const [info, setInfo] = useState<CameraModeInfo>();

  const refreshInfo = useCallback(async () => {
    try {
      setInfo(await window.ghosthands.cameraInfo());
    } catch {
      // The mode still works with the settings and preview when info is unavailable.
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.cameraState().then((next) => {
      if (!cancelled) setState(next);
    });
    void window.ghosthands
      .cameraInfo()
      .then((next) => {
        if (!cancelled) setInfo(next);
      })
      .catch(() => undefined);
    const unsubscribe = window.ghosthands.onCameraEvent((event) => {
      if (event.kind === "state") setState(event.state);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const start = useCallback(
    async (settings: CameraSettings) => {
      const result = await window.ghosthands.startCamera(settings);
      if (result.ok) void refreshInfo();
      return result;
    },
    [refreshInfo],
  );

  const stop = useCallback(async () => {
    await window.ghosthands.stopCamera();
  }, []);

  return { state, info, start, stop, refreshInfo };
}
