import type { Duplex } from "node:stream";
import {
  cameraNameFor,
  micNameFor,
  resolveAudioSource,
  sanitizeDeviceName,
  type CameraModeEvent,
  type CameraListResult,
  type CameraModeInfo,
  type CameraModeState,
  type CameraSettings,
  type CameraStreamStatus,
} from "../../shared/camera.js";
import type { AdbRunner, AdbSpawner } from "../adb.js";
import type { ForwardTracker } from "../forwards.js";
import { CameraSession, type CameraSessionDeps, type CameraSessionEvent, type CameraSessionOptions } from "../scrcpy/camera-session.js";
import { audioFormatFor, PcmStreamConverter, SCRCPY_AUDIO_LAYOUT } from "./audio-format.js";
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

export interface CameraRunOptions {
  /** False leaves the virtual camera and microphone alone, for an agent that only listens. */
  readonly toPc?: boolean;
}

export interface CameraManagerDeps {
  readonly runAdb: AdbRunner;
  readonly spawnAdb: AdbSpawner;
  readonly connect: (port: number) => Duplex;
  readonly serverPath: string;
  readonly serverVersion: string;
  readonly virtualCamera: VirtualCameraBackend;
  readonly audioSink: AudioSinkBackend;
  readonly emit: (event: CameraModeEvent) => void;
  /** Raw phone sound of a running session: 48 kHz, signed 16-bit, stereo. */
  readonly onAudio?: (pcm: Uint8Array) => void;
  readonly forwards?: ForwardTracker;
  readonly log?: (line: string) => void;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly sessionFactory?: CameraSessionFactory;
  /** Host platform for the setup checklist shown in the window. */
  readonly platform?: string | undefined;
  /** Base name for the virtual camera; defaults to "Ghosthands Camera". */
  readonly cameraBaseName?: string | undefined;
  /** Base name for the virtual microphone; defaults to "Ghosthands Microphone". */
  readonly micBaseName?: string | undefined;
}

/** Owns one phone's session in camera and audio mode and reports backend availability. */
export class CameraManager {
  private session: ManagedCameraSession | undefined;
  private serial: string | undefined;
  private settings: CameraSettings | undefined;
  private virtualStarted = false;
  private audioStarted = false;
  private stopping = false;
  private startedBy: string | undefined;
  private deviceName: string | undefined;
  private converter: PcmStreamConverter | undefined;
  private cameraName: string | undefined;
  private micName: string | undefined;

  constructor(private readonly deps: CameraManagerDeps) {
    this.cameraName = deps.cameraBaseName;
    this.micName = deps.micBaseName;
  }

  /** Updates the base names other programs see, from saved settings. */
  setDeviceNames(cameraName: string, micName: string): void {
    this.cameraName = cameraName;
    this.micName = micName;
  }

  async info(): Promise<CameraModeInfo> {
    const [virtualCamera, virtualMic] = await Promise.all([
      this.deps.virtualCamera.available(),
      this.deps.audioSink.available(),
    ]);
    return {
      virtualCamera,
      virtualMic,
      ...(this.deps.platform === undefined ? {} : { platform: this.deps.platform }),
    };
  }

  /** The running session's settings, to start it again. */
  current(): CameraSettings | undefined {
    return this.session === undefined ? undefined : this.settings;
  }

  state(): CameraModeState {
    if (this.session === undefined) return { running: false, mic: false, phoneSpeaker: false };
    const settings = this.settings;
    return {
      running: true,
      ...(this.serial === undefined ? {} : { serial: this.serial }),
      mic: settings?.mic ?? false,
      phoneSpeaker: settings?.phoneSpeaker ?? false,
      ...(settings?.audioOnly === true ? { audioOnly: true } : {}),
      ...(this.startedBy === undefined ? {} : { startedBy: this.startedBy }),
      ...(settings === undefined ? {} : { cameraFacing: settings.camera.facing ?? "back" }),
      ...(this.deviceName === undefined ? {} : { deviceName: this.deviceName }),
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

  /** Starts the camera or audio-only session. `startedBy` names the user or agent shown on the live badge. */
  async start(settings: CameraSettings, startedBy?: string, options: CameraRunOptions = {}): Promise<void> {
    if (this.session !== undefined) this.stop();
    this.stopping = false;
    this.settings = settings;
    this.serial = settings.serial;
    this.startedBy = startedBy;
    this.deviceName = undefined;
    this.converter = undefined;
    const audioSource = resolveAudioSource(settings);
    if (settings.audioOnly && audioSource === undefined) {
      this.fail(settings, "Pick the microphone or phone audio for audio-only mode.");
      return;
    }
    const sessionOptions: CameraSessionOptions = {
      video: !settings.audioOnly,
      camera: settings.camera,
      width: settings.width,
      height: settings.height,
      fps: settings.fps,
      audioSource,
    };
    const create: CameraSessionFactory =
      this.deps.sessionFactory ??
      ((serial, wanted, onEvent) => new CameraSession(serial, this.sessionDeps(wanted), onEvent));
    let session: ManagedCameraSession;
    try {
      session = create(settings.serial, sessionOptions, (event) => this.onSessionEvent(session, event));
    } catch (error) {
      this.fail(settings, error instanceof Error ? error.message : String(error));
      return;
    }
    this.session = session;
    this.emitState();

    const deviceName = await this.readDeviceName(settings.serial);
    if (this.session !== session) return;
    this.deviceName = deviceName;
    this.emitState();
    if (audioSource !== undefined) {
      this.converter = new PcmStreamConverter(SCRCPY_AUDIO_LAYOUT, {
        sampleRate: settings.audioSampleRate,
        channels: settings.audioChannels,
      });
    }
    if (options.toPc !== false) await this.startBackends(settings, audioSource !== undefined, session, deviceName);
    if (this.session !== session) return;
    if (this.virtualStarted) this.emitState();
    try {
      await session.start();
    } catch (error) {
      if (this.session === session) {
        this.session = undefined;
        this.stopBackends();
        this.converter = undefined;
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
    this.startedBy = undefined;
    this.deviceName = undefined;
    this.converter = undefined;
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

  private async readDeviceName(serial: string): Promise<string | undefined> {
    try {
      const output = await this.deps.runAdb(["-s", serial, "shell", "getprop", "ro.product.model"], { timeoutMs: 3_000 });
      return sanitizeDeviceName(output.toString("utf8").replace(/[\r\n]+/g, " "));
    } catch {
      return undefined;
    }
  }

  private async startBackends(
    settings: CameraSettings,
    hasAudio: boolean,
    session: ManagedCameraSession,
    deviceName: string | undefined,
  ): Promise<void> {
    if (!settings.audioOnly) {
      const cameraState = await this.deps.virtualCamera.available();
      if (this.session !== session) return;
      if (cameraState.available) {
        try {
          await this.deps.virtualCamera.start({
            width: settings.width,
            height: settings.height,
            fps: settings.fps,
            pixelFormat: "h264",
            name: cameraNameFor(deviceName, this.cameraName),
          });
          this.virtualStarted = true;
        } catch (error) {
          this.deps.log?.(`Virtual camera could not start: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    if (hasAudio && this.session === session) {
      const audioState = await this.deps.audioSink.available();
      if (this.session !== session) return;
      if (audioState.available) {
        try {
          await this.deps.audioSink.start(
            audioFormatFor(settings, micNameFor(deviceName, this.micName)),
          );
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
          try {
            this.deps.virtualCamera.pushFrame({ data: event.data, pts: event.pts, format: "h264" });
          } catch (error) {
            // The preview must keep running when the virtual camera drops out.
            this.virtualStarted = false;
            this.deps.log?.(`Virtual camera stopped: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
        this.deps.emit({ kind: "frame", key: event.key, pts: event.pts, data: event.data });
        break;
      case "audio":
        this.deps.onAudio?.(event.pcm);
        if (this.audioStarted) {
          const converted = this.converter?.push(event.pcm) ?? event.pcm;
          if (converted.length > 0) this.deps.audioSink.pushFrame({ data: converted, pts: event.pts });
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
      this.converter = undefined;
      this.deps.emit(message === undefined ? { kind: "status", status } : { kind: "status", status, message });
      this.emitState();
      return;
    }
    if (status === "stopped") {
      if (this.stopping) return;
      this.session = undefined;
      this.stopBackends();
      this.converter = undefined;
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
    this.converter = undefined;
    this.deps.emit({ kind: "status", status: "error", message });
    this.emitState();
  }

  private emitState(): void {
    this.deps.emit({ kind: "state", state: this.state() });
  }
}
