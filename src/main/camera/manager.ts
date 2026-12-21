import type { Duplex } from "node:stream";
import {
  resolveAudioSource,
  type CameraEvent,
  type CameraListResult,
  type CameraModeInfo,
  type CameraModeState,
  type CameraSettings,
  type CameraStreamStatus,
} from "../../shared/camera.js";
import type { AdbRunner, AdbSpawner } from "../adb.js";
import type { ForwardTracker } from "../forwards.js";
import { CameraSession, type CameraSessionDeps, type CameraSessionEvent, type CameraSessionOptions } from "../scrcpy/camera-session.js";
import type { AudioSinkBackend, VirtualCameraBackend } from "./backend.js";
import { parseCameraList } from "./cameras.js";

/** The parts of a camera session the manager drives, so tests can use fakes. */
export interface ManagedCameraSession {
  start(): void | Promise<void>;
  stop(): void;
}

export type CameraSessionFactory = (
  serial: string,
  options: CameraSessionOptions,
  onEvent: (event: CameraSessionEvent) => void,
) => ManagedCameraSession;

export interface CameraManagerDeps {
  readonly runAdb: AdbRunner;
  readonly spawnAdb: AdbSpawner;
  readonly connect: (port: number) => Duplex;
  readonly serverPath: string;
  readonly serverVersion: string;
  readonly virtualCamera: VirtualCameraBackend;
  readonly audioSink: AudioSinkBackend;
  readonly emit: (event: CameraEvent) => void;
  readonly forwards?: ForwardTracker;
  readonly log?: (line: string) => void;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly sessionFactory?: CameraSessionFactory;
}

const AUDIO_FORMAT = { sampleRate: 48_000, channels: 2, encoding: "s16le" } as const;

/** Owns the one camera session in camera and audio mode and reports backend availability. */
export class CameraManager {
  private session: ManagedCameraSession | undefined;
  private serial: string | undefined;
  private settings: CameraSettings | undefined;
  private virtualStarted = false;
  private audioStarted = false;
  private stopping = false;

  constructor(private readonly deps: CameraManagerDeps) {}

  async info(): Promise<CameraModeInfo> {
    const [virtualCamera, virtualMic] = await Promise.all([
      this.deps.virtualCamera.available(),
      this.deps.audioSink.available(),
    ]);
    return { virtualCamera, virtualMic };
  }

  state(): CameraModeState {
    if (this.session === undefined) return { running: false, mic: false, phoneSpeaker: false };
    return {
      running: true,
      ...(this.serial === undefined ? {} : { serial: this.serial }),
      mic: this.settings?.mic ?? false,
      phoneSpeaker: this.settings?.phoneSpeaker ?? false,
    };
  }

  async listCameras(serial: string): Promise<CameraListResult> {
    try {
      const output = await this.deps.runAdb(["-s", serial, "shell", "dumpsys", "media.camera"], { timeoutMs: 5_000 });
      return { ok: true, cameras: parseCameraList(output.toString("utf8")) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  async start(settings: CameraSettings): Promise<void> {
    if (this.session !== undefined) this.stop();
    this.stopping = false;
    this.settings = settings;
    this.serial = settings.serial;
    const options: CameraSessionOptions = {
      camera: settings.camera,
      width: settings.width,
      height: settings.height,
      fps: settings.fps,
      audioSource: resolveAudioSource(settings),
    };
    const create: CameraSessionFactory =
      this.deps.sessionFactory ??
      ((serial, sessionOptions, onEvent) => new CameraSession(serial, this.sessionDeps(sessionOptions), onEvent));
    let session: ManagedCameraSession;
    try {
      session = create(settings.serial, options, (event) => this.onSessionEvent(session, event));
    } catch (error) {
      this.fail(settings, error instanceof Error ? error.message : String(error));
      return;
    }
    this.session = session;
    this.emitState();

    await this.startBackends(settings, options.audioSource !== undefined, session);
    if (this.session !== session) return;
    try {
      await session.start();
    } catch (error) {
      if (this.session === session) {
        this.session = undefined;
        this.stopBackends();
        this.deps.emit({ kind: "status", status: "error", message: error instanceof Error ? error.message : String(error) });
        this.emitState();
      }
    }
  }

  stop(): void {
    const session = this.session;
    if (session === undefined) return;
    this.stopping = true;
    this.session = undefined;
    session.stop();
    this.stopBackends();
    this.emitState();
    this.deps.emit({ kind: "status", status: "stopped" });
  }

  stopAll(): void {
    this.stop();
  }

  private sessionDeps(options: CameraSessionOptions): CameraSessionDeps {
    return {
      runAdb: this.deps.runAdb,
      spawnAdb: this.deps.spawnAdb,
      connect: this.deps.connect,
      serverPath: this.deps.serverPath,
      serverVersion: this.deps.serverVersion,
      options,
      ...(this.deps.forwards === undefined ? {} : { forwards: this.deps.forwards }),
      ...(this.deps.log === undefined ? {} : { log: this.deps.log }),
      ...(this.deps.sleep === undefined ? {} : { sleep: this.deps.sleep }),
    };
  }

  private async startBackends(settings: CameraSettings, hasAudio: boolean, session: ManagedCameraSession): Promise<void> {
    const cameraState = await this.deps.virtualCamera.available();
    if (this.session !== session) return;
    if (cameraState.available) {
      const pixelFormat = this.deps.virtualCamera.kind === "v4l2loopback" ? "h264" : "nv12";
      try {
        await this.deps.virtualCamera.start({
          width: settings.width,
          height: settings.height,
          fps: settings.fps,
          pixelFormat,
        });
        this.virtualStarted = true;
      } catch (error) {
        this.deps.log?.(`Virtual camera could not start: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (hasAudio && this.session === session) {
      const audioState = await this.deps.audioSink.available();
      if (this.session !== session) return;
      if (audioState.available) {
        try {
          await this.deps.audioSink.start(AUDIO_FORMAT);
          this.audioStarted = true;
        } catch (error) {
          this.deps.log?.(`Virtual microphone could not start: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
  }

  private onSessionEvent(session: ManagedCameraSession, event: CameraSessionEvent): void {
    if (this.session !== session) return;
    switch (event.type) {
      case "status":
        this.onStatus(session, event.status, event.message);
        break;
      case "config":
        this.deps.emit({ kind: "config", codec: event.codec, width: event.width, height: event.height });
        break;
      case "frame":
        if (this.virtualStarted) {
          const format = this.deps.virtualCamera.kind === "v4l2loopback" ? "h264" : "nv12";
          this.deps.virtualCamera.pushFrame({ data: event.data, pts: event.pts, format });
        }
        this.deps.emit({ kind: "frame", key: event.key, pts: event.pts, data: event.data });
        break;
      case "audio":
        if (this.audioStarted) {
          this.deps.audioSink.pushFrame({ data: event.pcm, pts: event.pts });
        }
        break;
      case "audioError":
        this.deps.log?.(`Camera audio: ${event.message}`);
        break;
    }
  }

  private onStatus(session: ManagedCameraSession, status: CameraStreamStatus, message?: string): void {
    if (status === "error") {
      this.session = undefined;
      this.stopBackends();
      this.deps.emit(message === undefined ? { kind: "status", status } : { kind: "status", status, message });
      this.emitState();
      return;
    }
    if (status === "stopped") {
      if (this.stopping) return;
      this.session = undefined;
      this.stopBackends();
      this.deps.emit({ kind: "status", status });
      this.emitState();
      return;
    }
    this.deps.emit(message === undefined ? { kind: "status", status } : { kind: "status", status, message });
  }

  private stopBackends(): void {
    if (this.virtualStarted) {
      this.virtualStarted = false;
      try {
        void this.deps.virtualCamera.stop();
      } catch (error) {
        this.deps.log?.(`Virtual camera could not stop: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (this.audioStarted) {
      this.audioStarted = false;
      try {
        void this.deps.audioSink.stop();
      } catch (error) {
        this.deps.log?.(`Virtual microphone could not stop: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  private fail(settings: CameraSettings, message: string): void {
    this.settings = settings;
    this.serial = settings.serial;
    this.session = undefined;
    this.deps.emit({ kind: "status", status: "error", message });
    this.emitState();
  }

  private emitState(): void {
    this.deps.emit({ kind: "state", state: this.state() });
  }
}
