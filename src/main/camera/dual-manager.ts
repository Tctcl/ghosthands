import type { Duplex } from "node:stream";
import { DEFAULT_CAMERA_SETTINGS } from "../../shared/camera.js";
import type { DualCameraEvent, DualCameraState } from "../../shared/dual-camera.js";
import type { AdbRunner, AdbSpawner } from "../adb.js";
import type { ForwardTracker } from "../forwards.js";
import {
  DualCameraSession,
  type DualCameraSessionFactory,
  type ManagedDualCameraSession,
} from "../scrcpy/dual-camera-session.js";

export interface DualCameraManagerDeps {
  readonly runAdb: AdbRunner;
  readonly spawnAdb: AdbSpawner;
  readonly connect: (port: number) => Duplex;
  readonly dexPath: string | undefined;
  readonly exists: (path: string) => boolean;
  readonly emit: (event: DualCameraEvent) => void;
  readonly forwards?: ForwardTracker;
  readonly log?: (line: string) => void;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly sessionFactory?: DualCameraSessionFactory;
}

/** Owns one phone's concurrent front and back camera session. */
export class DualCameraManager {
  private session: ManagedDualCameraSession | undefined;
  private serial: string | undefined;

  constructor(private readonly deps: DualCameraManagerDeps) {}

  state(): DualCameraState {
    return this.session === undefined || this.serial === undefined
      ? { running: false }
      : { running: true, serial: this.serial };
  }

  isRunningOn(serial: string): boolean {
    return this.session !== undefined && this.serial === serial;
  }

  async start(serial: string): Promise<DualCameraState> {
    if (this.session !== undefined) {
      throw new Error(`Both cameras are already running on ${this.serial ?? "a phone"}. Stop them first.`);
    }
    const factory: DualCameraSessionFactory =
      this.deps.sessionFactory ??
      ((deviceSerial, onEvent) =>
        new DualCameraSession(
          deviceSerial,
          {
            runAdb: this.deps.runAdb,
            spawnAdb: this.deps.spawnAdb,
            connect: this.deps.connect,
            dexPath: this.deps.dexPath,
            exists: this.deps.exists,
            width: DEFAULT_CAMERA_SETTINGS.width,
            height: DEFAULT_CAMERA_SETTINGS.height,
            bitRate: 8_000_000,
            fps: DEFAULT_CAMERA_SETTINGS.fps,
            ...(this.deps.forwards === undefined ? {} : { forwards: this.deps.forwards }),
            ...(this.deps.log === undefined ? {} : { log: this.deps.log }),
            ...(this.deps.sleep === undefined ? {} : { sleep: this.deps.sleep }),
          },
          onEvent,
        ));
    let session: ManagedDualCameraSession;
    try {
      session = factory(serial, (event) => {
        if (event.type === "status" && (event.status === "error" || event.status === "stopped")) {
          if (this.session === session) {
            this.session = undefined;
            this.serial = undefined;
          }
        }
        this.deps.emit(event);
      });
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : String(error), { cause: error });
    }
    this.session = session;
    this.serial = serial;
    try {
      await session.start();
    } catch (error) {
      if (this.session === session) {
        this.session = undefined;
        this.serial = undefined;
      }
      throw error;
    }
    return this.state();
  }

  stop(): DualCameraState {
    const session = this.session;
    if (session === undefined) return this.state();
    this.session = undefined;
    this.serial = undefined;
    session.stop();
    return this.state();
  }

  stopAll(): void {
    this.stop();
  }
}
