import { useCallback, useEffect, useRef, useState } from "react";
import type { CameraStreamStatus } from "../../shared/camera.js";
import type { DualCameraEvent, DualCameraFacing } from "../../shared/dual-camera.js";

export interface DualCameraViewState {
  readonly serial?: string;
  readonly status: CameraStreamStatus | "idle";
  readonly message?: string;
}

export interface DualCameraView {
  readonly state: DualCameraViewState;
  readonly start: (serial: string) => Promise<string | undefined>;
  readonly stop: () => Promise<void>;
  readonly subscribe: (
    facing: DualCameraFacing,
    listener: (event: Extract<DualCameraEvent, { type: "config" | "frame" }>) => void,
  ) => () => void;
}

type VideoEvent = Extract<DualCameraEvent, { type: "config" | "frame" }>;
interface VideoListener {
  readonly facing: DualCameraFacing;
  readonly listener: (event: VideoEvent) => void;
}

/** Subscribes for the lifetime of the app, caching codec setup so canvas panels can reconnect. */
export function useDualCamera(): DualCameraView {
  const [state, setState] = useState<DualCameraViewState>({ status: "idle" });
  const listeners = useRef(new Set<VideoListener>());
  const configs = useRef<Partial<Record<DualCameraFacing, VideoEvent>>>({});
  const keyframes = useRef<Partial<Record<DualCameraFacing, VideoEvent>>>({});

  useEffect(() => {
    const unsubscribe = window.ghosthands.onDualCameraEvent((event) => {
      if (event.type === "status") {
        setState({
          serial: event.serial,
          status: event.status,
          ...(event.message === undefined ? {} : { message: event.message }),
        });
        if (event.status === "stopped" || event.status === "error") {
          configs.current = {};
          keyframes.current = {};
        }
        return;
      }
      if (event.type === "config") configs.current[event.facing] = event;
      if (event.type === "frame" && event.key) keyframes.current[event.facing] = event;
      for (const listener of listeners.current) {
        if (listener.facing === event.facing) listener.listener(event);
      }
    });
    return unsubscribe;
  }, []);

  const start = useCallback(async (serial: string): Promise<string | undefined> => {
    try {
      const result = await window.ghosthands.dualCameraStart(serial);
      if (result.ok) return undefined;
      setState({ serial, status: "error", message: result.error });
      return result.error;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setState({ serial, status: "error", message });
      return message;
    }
  }, []);

  const stop = useCallback(async (): Promise<void> => {
    await window.ghosthands.dualCameraStop();
  }, []);

  const subscribe = useCallback(
    (facing: DualCameraFacing, listener: (event: VideoEvent) => void): (() => void) => {
      const entry = { facing, listener };
      listeners.current.add(entry);
      const config = configs.current[facing];
      const keyframe = keyframes.current[facing];
      if (config !== undefined) listener(config);
      if (keyframe !== undefined && keyframe.pts !== config?.pts) listener(keyframe);
      return () => listeners.current.delete(entry);
    },
    [],
  );

  return { state, start, stop, subscribe };
}
