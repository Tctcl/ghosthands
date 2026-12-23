import type { CameraStreamStatus } from "./camera.js";

export type DualCameraFacing = "front" | "back";

export type DualCameraEvent =
  | {
      readonly type: "status";
      readonly serial: string;
      readonly status: CameraStreamStatus;
      readonly message?: string;
    }
  | {
      readonly type: "config" | "frame";
      readonly serial: string;
      readonly facing: DualCameraFacing;
      readonly key: boolean;
      readonly pts: number;
      readonly data: Uint8Array;
      readonly width: number;
      readonly height: number;
    };

export interface DualCameraState {
  readonly running: boolean;
  readonly serial?: string;
}
