import type {
  CameraEvent,
  CameraListResult,
  CameraModeEvent,
  CameraModeInfo,
  CameraModeState,
  CameraPhotoOutcome,
  CameraSettings,
} from "../../shared/camera.js";
import type { Lens, PhotoRequest, ProChange, ProSettings } from "../../shared/pro-camera.js";
import type { DualCameraEvent } from "../../shared/dual-camera.js";
import type { AudioFormat, AudioFrame, AudioSinkBackend, CameraFrame, VideoFormat, VirtualCameraBackend } from "./backend.js";
import { DualCameraManager, type DualCameraManagerDeps } from "./dual-manager.js";
import { CameraManager, type CameraManagerDeps, type CameraRunOptions } from "./manager.js";

/** The PC has one virtual camera and one virtual mic. Whoever starts one first keeps it until they stop. */
export class SharedOutput<Format, Frame> {
  private owner: string | undefined;

  constructor(
    private readonly backend: {
      start(format: Format): void | Promise<void>;
      pushFrame(frame: Frame): void;
      stop(): void | Promise<void>;
    },
    private readonly label: string,
  ) {}

  holder(): string | undefined {
    return this.owner;
  }

  async start(who: string, format: Format): Promise<void> {
    if (this.owner !== undefined && this.owner !== who) throw new Error(`The ${this.label} is already in use.`);
    this.owner = who;
    try {
      await this.backend.start(format);
    } catch (error) {
      if (this.owner === who) this.owner = undefined;
      throw error;
    }
  }

  push(who: string, frame: Frame): void {
    if (this.owner === who) this.backend.pushFrame(frame);
  }

  stop(who: string): void | Promise<void> {
    if (this.owner !== who) return;
    this.owner = undefined;
    return this.backend.stop();
  }
}

export interface CameraFleetDeps extends Omit<CameraManagerDeps, "emit" | "onAudio"> {
  readonly emit: (event: CameraEvent) => void;
  /** Raw phone sound of a running session: 48 kHz, signed 16-bit, stereo. */
  readonly onAudio?: (serial: string, pcm: Uint8Array) => void;
}

const STOPPED: CameraModeState = { running: false, mic: false, phoneSpeaker: false };

/** One camera session per phone, so several phones can film at once. */
export class CameraFleet {
  private readonly managers = new Map<string, CameraManager>();
  readonly webcam: SharedOutput<VideoFormat, CameraFrame>;
  private readonly mic: SharedOutput<AudioFormat, AudioFrame>;
  private names: readonly [string | undefined, string | undefined];

  constructor(private readonly deps: CameraFleetDeps) {
    this.webcam = new SharedOutput(deps.virtualCamera, "virtual camera");
    this.mic = new SharedOutput(deps.audioSink, "virtual microphone");
    this.names = [deps.cameraBaseName, deps.micBaseName];
  }

  setDeviceNames(cameraName: string, micName: string): void {
    this.names = [cameraName, micName];
    for (const manager of this.managers.values()) manager.setDeviceNames(cameraName, micName);
  }

  async info(): Promise<CameraModeInfo> {
    const [virtualCamera, virtualMic] = await Promise.all([this.deps.virtualCamera.available(), this.deps.audioSink.available()]);
    return { virtualCamera, virtualMic, ...(this.deps.platform === undefined ? {} : { platform: this.deps.platform }) };
  }

  /** A phone's session. Without a phone: the one other programs see, else any running one. */
  state(serial?: string): CameraModeState {
    if (serial !== undefined) {
      const manager = this.managers.get(serial);
      return manager === undefined ? STOPPED : this.withWebcam(serial, manager.state());
    }
    const running = this.states();
    return running.find((state) => state.webcam === true) ?? running[0] ?? STOPPED;
  }

  /** Every running session. */
  states(): CameraModeState[] {
    return [...this.managers].map(([serial, manager]) => this.withWebcam(serial, manager.state())).filter((state) => state.running);
  }

  listCameras(serial: string): Promise<CameraListResult> {
    return this.manager(serial).listCameras(serial);
  }

  lenses(serial: string): Promise<readonly Lens[]> {
    return this.manager(serial).lenses(serial);
  }

  retainLenses(serials: readonly string[]): void {
    this.deps.proLenses?.retain(serials);
  }

  change(serial: string, change: ProChange): Promise<ProSettings> {
    return this.manager(serial).change(serial, change);
  }

  photo(serial: string, request: PhotoRequest, previewMaxSide?: number): Promise<CameraPhotoOutcome> {
    return this.manager(serial).photo(serial, request, previewMaxSide);
  }

  recordStart(serial: string): Promise<{ readonly folder?: string | undefined }> {
    return this.manager(serial).recordStart(serial);
  }

  recordStop(serial: string): Promise<{ readonly files: readonly string[] }> {
    return this.manager(serial).recordStop(serial);
  }

  start(settings: CameraSettings, startedBy?: string, options?: CameraRunOptions): Promise<void> {
    return this.manager(settings.serial).start(settings, startedBy, options);
  }

  /** Stops one phone's session, or all of them. */
  stop(serial?: string): void {
    if (serial !== undefined) this.managers.get(serial)?.stop();
    else for (const manager of this.managers.values()) manager.stop();
  }

  stopAll(): void {
    this.stop();
  }

  /** Makes a running phone the webcam, taking it from any other phone, or frees the webcam. The preview goes on. */
  async setWebcam(serial: string, on: boolean): Promise<void> {
    const holder = this.webcam.holder();
    if (on === (holder === serial)) return;
    if (on) {
      const state = await this.deps.virtualCamera.available();
      if (!state.available) throw new Error(state.reason ?? "The virtual camera is not set up on this PC.");
    }
    if (holder !== undefined) {
      if (on && !this.managers.has(holder)) throw new Error("The combined camera is the webcam. Stop it first.");
      await this.webcam.stop(holder);
      this.deps.emit({ kind: "state", serial: holder, state: this.state(holder) });
    }
    if (!on) return;
    const manager = this.managers.get(serial);
    const settings = manager?.current();
    if (manager === undefined || settings === undefined) throw new Error("Start this camera first.");
    // The virtual camera needs the video from its beginning.
    await manager.start(settings, manager.state().startedBy);
  }

  private withWebcam(serial: string, state: CameraModeState): CameraModeState {
    return state.running && this.webcam.holder() === serial ? { ...state, webcam: true } : state;
  }

  private manager(serial: string): CameraManager {
    const existing = this.managers.get(serial);
    if (existing !== undefined) return existing;
    const { onAudio, emit, virtualCamera, audioSink, cameraBaseName: _camera, micBaseName: _mic, ...rest } = this.deps;
    const [cameraBaseName, micBaseName] = this.names;
    const created = new CameraManager({
      ...rest,
      cameraBaseName,
      micBaseName,
      virtualCamera: {
        available: () => virtualCamera.available(),
        start: (format) => this.webcam.start(serial, format),
        pushFrame: (frame) => this.webcam.push(serial, frame),
        stop: () => this.webcam.stop(serial),
      } satisfies VirtualCameraBackend,
      audioSink: {
        available: () => audioSink.available(),
        start: (format) => this.mic.start(serial, format),
        pushFrame: (frame) => this.mic.push(serial, frame),
        stop: () => this.mic.stop(serial),
      } satisfies AudioSinkBackend,
      emit: (event: CameraModeEvent) =>
        emit(event.kind === "state" ? { ...event, serial, state: this.withWebcam(serial, event.state) } : { ...event, serial }),
      ...(onAudio === undefined ? {} : { onAudio: (pcm: Uint8Array) => onAudio(serial, pcm) }),
    });
    this.managers.set(serial, created);
    return created;
  }
}

/** Front and back at once, on several phones. */
export class DualCameraFleet {
  private readonly managers = new Map<string, DualCameraManager>();

  constructor(private readonly deps: DualCameraManagerDeps & { readonly emit: (event: DualCameraEvent) => void }) {}

  isRunning(): boolean {
    return [...this.managers.values()].some((manager) => manager.state().running);
  }

  isRunningOn(serial: string): boolean {
    return this.managers.get(serial)?.isRunningOn(serial) === true;
  }

  async start(serial: string): Promise<void> {
    let manager = this.managers.get(serial);
    if (manager === undefined) {
      manager = new DualCameraManager(this.deps);
      this.managers.set(serial, manager);
    }
    await manager.start(serial);
  }

  stop(serial?: string): void {
    if (serial !== undefined) this.managers.get(serial)?.stop();
    else for (const manager of this.managers.values()) manager.stop();
  }

  stopAll(): void {
    this.stop();
  }
}
