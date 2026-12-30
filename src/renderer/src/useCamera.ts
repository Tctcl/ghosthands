import { useCallback, useEffect, useState } from "react";
import type {
  CameraActionResult,
  CameraModeInfo,
  CameraModeState,
  CameraSettings,
  CameraStreamStatus,
} from "../../shared/camera.js";

export interface CameraStream {
  readonly status: CameraStreamStatus | "idle";
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly fps?: number | undefined;
  readonly bitrateKbps?: number | undefined;
  readonly message?: string | undefined;
}

export interface CameraView {
  readonly state: CameraModeState | undefined;
  readonly info: CameraModeInfo | undefined;
  readonly stream: CameraStream;
  readonly start: (settings: CameraSettings) => Promise<CameraActionResult>;
  readonly stop: () => Promise<void>;
  readonly refreshInfo: () => Promise<void>;
}

/**
 * One phone's camera state, stream health and backend availability as the window sees them.
 * Without a serial: the phone in use as webcam, else any running one.
 */
export function useCamera(serial?: string): CameraView {
  const [state, setState] = useState<CameraModeState>();
  const [info, setInfo] = useState<CameraModeInfo>();
  const [stream, setStream] = useState<CameraStream>({ status: "idle" });

  const refreshInfo = useCallback(async () => {
    try {
      setInfo(await window.ghosthands.cameraInfo());
    } catch {
      // The mode still works with the settings and preview when info is unavailable.
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let frames = 0;
    let bytes = 0;
    const readState = (): void => {
      window.ghosthands.cameraState(serial).then(
        (next) => {
          if (!cancelled) setState(next);
        },
        () => undefined,
      );
    };
    readState();
    void window.ghosthands
      .cameraInfo()
      .then((next) => {
        if (!cancelled) setInfo(next);
      })
      .catch(() => undefined);
    const unsubscribe = window.ghosthands.onCameraEvent((event) => {
      if (serial === undefined) {
        if (event.kind === "state") readState();
        return;
      }
      if (event.serial !== serial) return;
      switch (event.kind) {
        case "state":
          setState(event.state);
          if (!event.state.running) {
            frames = 0;
            bytes = 0;
            setStream({ status: "stopped" });
          }
          break;
        case "status":
          if (event.status === "error") {
            setStream((current) => ({ ...current, status: "error", message: event.message ?? "The camera stopped." }));
          } else if (event.status === "stopped") {
            frames = 0;
            bytes = 0;
            setStream({ status: "stopped" });
          } else {
            setStream((current) => ({ ...current, status: event.status }));
          }
          break;
        case "config":
          setStream((current) => ({
            ...current,
            status: "running",
            width: event.width,
            height: event.height,
            message: undefined,
          }));
          break;
        case "frame":
          frames += 1;
          bytes += event.data.length;
          break;
        case "measured":
          setState((current) =>
            current?.pro === undefined || current.pro === false
              ? current
              : { ...current, pro: { ...current.pro, measured: event.measured } },
          );
          break;
      }
    });
    const timer = setInterval(() => {
      if (frames === 0) return;
      const fps = frames;
      const bitrateKbps = Math.round((bytes * 8) / 1000);
      frames = 0;
      bytes = 0;
      setStream((current) =>
        current.status === "running" ? { ...current, fps, bitrateKbps } : current,
      );
    }, 1_000);
    return () => {
      cancelled = true;
      unsubscribe();
      clearInterval(timer);
    };
  }, [serial]);

  const start = useCallback(
    async (settings: CameraSettings) => {
      const result = await window.ghosthands.startCamera(settings);
      if (result.ok) void refreshInfo();
      return result;
    },
    [refreshInfo],
  );

  const stop = useCallback(async () => {
    await window.ghosthands.stopCamera(serial);
  }, [serial]);

  return { state, info, stream, start, stop, refreshInfo };
}
