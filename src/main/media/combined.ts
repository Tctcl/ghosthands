import { cameraNameFor } from "../../shared/camera.js";
import {
  COMBINED_FPS,
  COMBINED_HEIGHT,
  COMBINED_WIDTH,
  type CombinedFrame,
  type CombinedStartResult,
} from "../../shared/media.js";
import type { VirtualCameraBackend } from "../camera/backend.js";
import type { CameraFleet } from "../camera/fleet.js";
import type { MediaRelay } from "./relay.js";

const OWNER = "combined";

export interface CombinedCameraDeps {
  readonly virtualCamera: Pick<VirtualCameraBackend, "available">;
  readonly webcam: CameraFleet["webcam"];
  readonly relay: Pick<MediaRelay, "combinedFrame" | "combinedStopped">;
  readonly cameraName: () => string;
  readonly log?: (line: string) => void;
}

/** Hands the picture the window composes from several sources to the virtual camera and to OBS. */
export class CombinedCamera {
  private running = false;

  constructor(private readonly deps: CombinedCameraDeps) {}

  isRunning(): boolean {
    return this.running;
  }

  async start(webcam: boolean): Promise<CombinedStartResult> {
    this.stop();
    this.running = true;
    if (!webcam) return { ok: true, webcam: false };
    const state = await this.deps.virtualCamera.available();
    if (!state.available) return { ok: true, webcam: false, message: state.reason ?? "The virtual camera is not available." };
    try {
      await this.deps.webcam.start(OWNER, {
        width: COMBINED_WIDTH,
        height: COMBINED_HEIGHT,
        fps: COMBINED_FPS,
        pixelFormat: "h264",
        name: cameraNameFor(undefined, this.deps.cameraName()),
      });
      // Stopped while the virtual camera was starting.
      if (!this.running) await this.deps.webcam.stop(OWNER);
      return { ok: true, webcam: this.running };
    } catch (error) {
      const inUse = this.deps.webcam.holder() !== undefined;
      return {
        ok: true,
        webcam: false,
        message: inUse
          ? "Another phone is the webcam. Turn off its Use as webcam switch, then start again."
          : error instanceof Error
            ? error.message
            : String(error),
      };
    }
  }

  frame(frame: CombinedFrame): void {
    if (!this.running) return;
    this.deps.relay.combinedFrame(frame, { width: COMBINED_WIDTH, height: COMBINED_HEIGHT });
    try {
      this.deps.webcam.push(OWNER, { data: frame.data, pts: frame.pts, format: "h264" });
    } catch (error) {
      // OBS keeps its picture when the virtual camera drops out.
      this.deps.log?.(`Virtual camera stopped: ${error instanceof Error ? error.message : String(error)}`);
      void this.deps.webcam.stop(OWNER);
    }
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    void this.deps.webcam.stop(OWNER);
    this.deps.relay.combinedStopped();
  }
}
