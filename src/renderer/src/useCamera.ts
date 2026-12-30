import { useCallback, useEffect, useState } from "react";
import type {
  CameraActionResult,
  CameraModeInfo,
  CameraModeState,
  CameraSettings,
  CameraStreamStatus,
  PictureTurn,
} from "../../shared/camera.js";
import { turnedSize } from "../../shared/pro-camera.js";

export interface CameraStream {
  readonly status: CameraStreamStatus | "idle";
  /** The upright picture width; swapped for a sideways turn. */
  readonly width?: number | undefined;
  /** The upright picture height; swapped for a sideways turn. */
  readonly height?: number | undefined;
  readonly turn?: PictureTurn | undefined;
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
    let turn: PictureTurn = 0;
    let coded: { readonly width: number; readonly height: number } | undefined;
    const clear = (): void => {
      frames = 0;
      bytes = 0;
      turn = 0;
      coded = undefined;
      setStream({ status: "stopped" });
    };
    const changeTurn = (next: PictureTurn): void => {
      if (next === turn) return;
      turn = next;
      setStream((current) => ({
        ...current,
        turn,
        ...(coded === undefined ? {} : turnedSize(coded.width, coded.height, turn)),
      }));
    };
    const readState = (): void => {
      window.ghosthands.cameraState(serial).then(
        (next) => {
          if (cancelled) return;
          setState(next);
          if (serial !== undefined) {
            if (!next.running) clear();
            else changeTurn(next.turn ?? 0);
          }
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
            clear();
          } else {
            changeTurn(event.state.turn ?? 0);
          }
          break;
        case "status":
          if (event.status === "error") {
            setStream((current) => ({ ...current, status: "error", message: event.message ?? "The camera stopped." }));
          } else if (event.status === "stopped") {
            clear();
          } else {
            setStream((current) => ({ ...current, status: event.status }));
          }
          break;
        case "config": {
          const size = turnedSize(event.width, event.height, turn);
          coded = { width: event.width, height: event.height };
          setStream((current) => ({
            ...current,
            status: "running",
            ...size,
            turn,
            message: undefined,
          }));
          break;
        }
        case "turn":
          changeTurn(event.turn);
          setState((current) => (current === undefined ? current : { ...current, turn: event.turn }));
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
