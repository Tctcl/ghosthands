import type { CameraEvent } from "../../shared/camera.js";
import type { DualCameraEvent } from "../../shared/dual-camera.js";
import { screenKey, type ScreenEvent } from "../../shared/screen.js";

export type MilestoneLog = (level: "info" | "error", message: string) => void;

interface ScreenSession {
  readonly startedAt: number;
  firstPictureLogged: boolean;
}

/** Milestone lines for screen start, first picture, stop and failure. */
export class ScreenMilestones {
  private readonly sessions = new Map<string, ScreenSession>();

  constructor(
    private readonly log: MilestoneLog,
    private readonly now: () => number = Date.now,
  ) {}

  observe(event: ScreenEvent): void {
    const key = screenKey(event.serial, event.display);
    if (event.kind === "status") {
      if (event.status === "starting") {
        this.sessions.set(key, { startedAt: this.now(), firstPictureLogged: false });
        this.log("info", `Screen starting: ${event.serial} ${event.display}`);
        return;
      }
      if (event.status === "running") {
        if (!this.sessions.has(key)) {
          this.sessions.set(key, { startedAt: this.now(), firstPictureLogged: false });
        }
        return;
      }
      if (event.status === "stopped") {
        this.sessions.delete(key);
        this.log("info", `Screen stopped: ${event.serial} ${event.display}`);
        return;
      }
      this.sessions.delete(key);
      this.log("error", `Screen failed: ${event.serial} ${event.display}: ${event.message ?? "unknown error"}`);
      return;
    }
    if (event.kind !== "frame") return;
    const session = this.sessions.get(key);
    if (session === undefined || session.firstPictureLogged) return;
    session.firstPictureLogged = true;
    this.log(
      "info",
      `First picture: ${event.serial} ${event.display} after ${Math.max(0, this.now() - session.startedAt)} ms`,
    );
  }

  reset(): void {
    this.sessions.clear();
  }
}

/** Milestone lines for camera and dual-camera sessions. */
export class CameraMilestones {
  constructor(private readonly log: MilestoneLog) {}

  observeCamera(event: CameraEvent): void {
    if (event.kind !== "status") return;
    if (event.status === "error") {
      this.log("error", `Camera failed: ${event.message ?? "unknown error"}`);
      return;
    }
    if (event.status === "starting") this.log("info", "Camera starting");
    else if (event.status === "running") this.log("info", "Camera running");
    else if (event.status === "stopped") this.log("info", "Camera stopped");
  }

  observeDualCamera(event: DualCameraEvent): void {
    if (event.type !== "status") return;
    if (event.status === "error") {
      this.log("error", `Dual camera failed: ${event.message ?? "unknown error"}`);
      return;
    }
    if (event.status === "starting") this.log("info", `Dual camera starting: ${event.serial}`);
    else if (event.status === "running") this.log("info", `Dual camera running: ${event.serial}`);
    else if (event.status === "stopped") this.log("info", `Dual camera stopped: ${event.serial}`);
  }
}
