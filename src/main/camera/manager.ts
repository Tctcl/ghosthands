import type { Duplex } from "node:stream";
import {
  cameraNameFor,
  micNameFor,
  resolveAudioSource,
  sanitizeDeviceName,
  type AudioSource,
  type CameraModeEvent,
  type CameraListResult,
  type CameraModeInfo,
  type CameraModeState,
  type CameraPhotoOutcome,
  type CameraPhotoPreview,
  type CameraSettings,
  type CameraStreamStatus,
} from "../../shared/camera.js";
import {
  DEFAULT_PRO_SETTINGS,
  RESTART_SETTINGS,
  fitChange,
  fitSettings,
  lensFactor,
  proChangeSchema,
  proSettingsSchema,
  type Lens,
  type Measured,
  type PhotoRequest,
  type PhotoTaken,
  type PictureTurn,
  type ProChange,
  type ProSettings,
} from "../../shared/pro-camera.js";
import { defaultLensForFacing, lensFacing } from "../../shared/actions/camera.js";
import type { AdbRunner, AdbSpawner } from "../adb.js";
import type { ForwardTracker } from "../forwards.js";
import { CameraSession, type CameraSessionDeps, type CameraSessionEvent, type CameraSessionOptions } from "../scrcpy/camera-session.js";
import {
  PRO_FIRST_FRAME_TIMEOUT_MS,
  ProCameraSession,
  type ManagedProCameraSession,
  type ProCameraSessionDeps,
  type ProCameraSessionEvent,
  type ProCameraSessionOptions,
} from "../scrcpy/pro-camera-session.js";
import { audioFormatFor, PcmStreamConverter, SCRCPY_AUDIO_LAYOUT } from "./audio-format.js";
import type { AudioSinkBackend, VirtualCameraBackend } from "./backend.js";
import { cameraBaseName, nodeCameraFileSystem, writeUniqueCameraFile, type CameraFileSystem } from "./camera-files.js";
import { parseCameraList } from "./cameras.js";
import { extractParameterSets } from "./mp4.js";
import { lensCameraInfos, type ProLensService } from "./pro-lenses.js";
import { CameraRecorder } from "./pro-recorder.js";
import type { ProSettingsStore } from "./pro-settings-store.js";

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

export type ProCameraSessionFactory = (
  serial: string,
  deps: ProCameraSessionDeps,
  onEvent: (event: ProCameraSessionEvent) => void,
) => ManagedProCameraSession;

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
  readonly proSessionFactory?: ProCameraSessionFactory;
  readonly proLenses?: Pick<ProLensService, "lenses" | "retain" | "forget"> | undefined;
  readonly proStore?: ProSettingsStore | undefined;
  readonly dexPath?: string | undefined;
  readonly exists?: (path: string) => boolean;
  readonly cameraFolder?: string | undefined;
  readonly cameraFiles?: CameraFileSystem | undefined;
  readonly resizeJpeg?:
    | ((jpeg: Uint8Array, maxSide: number) => Promise<CameraPhotoPreview> | CameraPhotoPreview)
    | undefined;
  readonly now?: (() => Date) | undefined;
  /** Host platform for the setup checklist shown in the window. */
  readonly platform?: string | undefined;
  /** Base name for the virtual camera; defaults to "Ghosthands Camera". */
  readonly cameraBaseName?: string | undefined;
  /** Base name for the virtual microphone; defaults to "Ghosthands Microphone". */
  readonly micBaseName?: string | undefined;
}

interface ProState {
  readonly lenses: readonly Lens[];
  readonly settings: ProSettings;
  readonly measured?: Measured | undefined;
}

function isProSession(session: ManagedCameraSession): session is ManagedProCameraSession {
  return "change" in session && "photo" in session && "latestConfig" in session;
}

function turnKey(serial: string, lens: string): string {
  return `${serial}\u0000${lens}`;
}

function lensZoomLabel(lensId: string, lenses: readonly Lens[]): string {
  const lens = lenses.find((item) => item.id === lensId);
  if (lens === undefined) return lensId;
  const factor = lensFactor(lens, lenses);
  return `${Number(factor.toFixed(1))}x`;
}

/** Owns one phone's session in camera and audio mode and reports backend availability. */
/** A camera that breaks again this soon is reported instead of started again. */
const PRO_RESTART_AGAIN_MS = 60_000;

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
  private proState: ProState | undefined;
  private proRequested = false;
  private proFallback = false;
  private proSeenVideo = false;
  private lastProRestartAt: number | undefined;
  private fallbackPromise: Promise<void> | undefined;
  private parameterSets: { readonly sps: readonly Uint8Array[]; readonly pps: readonly Uint8Array[] } | undefined;
  private recorder: CameraRecorder | undefined;
  private recordingSince = 0;
  private recordError: string | undefined;
  private lastRecordingFiles: readonly string[] = [];
  private proFirstFrameTimer: ReturnType<typeof setTimeout> | undefined;
  private changingRestart = false;
  private configDuringChange = false;
  private skipConfigRestart = false;
  private currentOptions: CameraRunOptions = {};
  private audioSource: AudioSource | undefined;
  private fallbackSettings: CameraSettings | undefined;
  private readonly turns = new Map<string, PictureTurn>();
  private currentTurn: PictureTurn | undefined;
  /** Undefined after a lens change: the other side's viewers haven't heard any turn yet. */
  private lastSentTurn: PictureTurn | undefined = 0;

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
    const pro: ProState | false | undefined =
      this.proState !== undefined
        ? {
            lenses: this.proState.lenses,
            settings: this.proState.settings,
            ...(this.proState.measured === undefined ? {} : { measured: this.proState.measured }),
          }
        : this.proRequested && this.proFallback
          ? false
          : undefined;
    const fallbackFacing = settings?.camera.kind === "facing" ? settings.camera.facing : settings?.camera.facing;
    const facing =
      this.proState !== undefined
        ? lensFacing(this.proState.lenses, this.proState.settings.lens, fallbackFacing ?? "back")
        : fallbackFacing ?? "back";
    return {
      running: true,
      ...(this.serial === undefined ? {} : { serial: this.serial }),
      mic: settings?.mic ?? false,
      phoneSpeaker: settings?.phoneSpeaker ?? false,
      ...(settings?.audioOnly === true ? { audioOnly: true } : {}),
      ...(this.startedBy === undefined ? {} : { startedBy: this.startedBy }),
      cameraFacing: facing,
      ...(this.deviceName === undefined ? {} : { deviceName: this.deviceName }),
      ...(pro === undefined ? {} : { pro }),
      ...(this.proState !== undefined && this.currentTurn !== undefined ? { turn: this.currentTurn } : {}),
      ...(this.recorder?.recording === true ? { recording: { since: this.recordingSince } } : {}),
      ...(this.recordError === undefined ? {} : { recordError: this.recordError }),
    };
  }

  async listCameras(serial: string): Promise<CameraListResult> {
    if (this.deps.proLenses !== undefined) {
      try {
        const lenses = await this.deps.proLenses.lenses(serial);
        if (lenses.length > 0) return { ok: true, cameras: lensCameraInfos(lenses) };
      } catch (error) {
        this.deps.log?.(`Pro lens list failed, reading the camera dump instead: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    try {
      const output = await this.deps.runAdb(["-s", serial, "shell", "dumpsys", "media.camera"], { timeoutMs: 5_000 });
      return { ok: true, cameras: parseCameraList(output.toString("utf8")) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  async lenses(serial: string): Promise<readonly Lens[]> {
    if (this.deps.proLenses === undefined) throw new Error("Lens listing isn't available in this Ghosthands build.");
    return this.deps.proLenses.lenses(serial);
  }

  retainLenses(serials: readonly string[]): void {
    this.deps.proLenses?.retain(serials);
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
    this.currentOptions = options;
    this.proState = undefined;
    this.proFallback = false;
    this.proSeenVideo = false;
    this.fallbackPromise = undefined;
    this.parameterSets = undefined;
    this.clearProFirstFrameTimer();
    this.recorder = undefined;
    this.recordingSince = 0;
    this.recordError = undefined;
    this.lastRecordingFiles = [];
    this.changingRestart = false;
    this.configDuringChange = false;
    this.skipConfigRestart = false;
    this.fallbackSettings = undefined;
    this.lastProRestartAt = undefined;
    this.currentTurn = undefined;
    this.lastSentTurn = 0;
    const audioSource = resolveAudioSource(settings);
    this.audioSource = audioSource;
    this.proRequested = settings.pro !== undefined && !settings.audioOnly;
    if (settings.audioOnly && audioSource === undefined) {
      this.fail(settings, "Pick the microphone or phone audio for audio-only mode.");
      return;
    }
    if (this.proRequested) {
      await this.startPro(settings, startedBy, options, audioSource);
      return;
    }
    await this.startPlain(settings, options, audioSource);
  }

  private async startPlain(
    settings: CameraSettings,
    options: CameraRunOptions,
    audioSource: AudioSource | undefined,
  ): Promise<void> {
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
        this.finishRecorder();
        this.deps.emit({ kind: "status", status: "error", message: error instanceof Error ? error.message : String(error) });
        this.emitState();
      }
    }
  }

  private async startPro(
    settings: CameraSettings,
    startedBy: string | undefined,
    options: CameraRunOptions,
    audioSource: AudioSource | undefined,
  ): Promise<void> {
    const fallbackFacing = settings.camera.kind === "facing" ? settings.camera.facing : settings.camera.facing ?? "back";
    this.fallbackSettings = {
      ...settings,
      camera: { kind: "facing", facing: fallbackFacing },
    };
    const before = this.session;
    let lenses: readonly Lens[];
    try {
      lenses = await this.requireLenses(settings.serial);
      if (this.session !== before) return;
    } catch (error) {
      this.deps.log?.(`Pro camera unavailable: ${error instanceof Error ? error.message : String(error)}; using the plain camera.`);
      this.proFallback = true;
      await this.startPlain(this.fallbackSettings, options, audioSource);
      return;
    }
    const change = settings.pro ?? {};
    const lens =
      change.lens === undefined
        ? defaultLensForFacing(lenses, fallbackFacing)
        : lenses.find((item) => item.id === change.lens);
    if (lens === undefined) {
      this.deps.log?.(`Pro camera lens ${change.lens ?? "default"} is not on this phone; using the plain camera.`);
      this.proFallback = true;
      await this.startPlain(this.fallbackSettings, options, audioSource);
      return;
    }
    this.fallbackSettings = {
      ...this.fallbackSettings,
      camera: { kind: "facing", facing: lens.facing === "front" ? "front" : "back" },
    };
    const remembered = this.deps.proStore?.get(settings.serial, lens.id);
    let proSettings: ProSettings;
    try {
      const merged = {
        ...DEFAULT_PRO_SETTINGS,
        ...remembered,
        ...Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined)),
        lens: lens.id,
      };
      proSettings = fitSettings(proSettingsSchema.parse(merged), lens);
    } catch (error) {
      this.deps.log?.(`Pro camera settings were not valid: ${error instanceof Error ? error.message : String(error)}; using the plain camera.`);
      this.proFallback = true;
      await this.startPlain(this.fallbackSettings, options, audioSource);
      return;
    }
    this.proState = { lenses, settings: proSettings };
    this.currentTurn = this.turns.get(turnKey(settings.serial, proSettings.lens)) ?? 0;
    this.proSeenVideo = false;
    const proOptions: ProCameraSessionOptions = {
      settings: proSettings,
      camera: settings.camera,
      facing: lens.facing === "front" ? "front" : "back",
      width: proSettings.width,
      height: proSettings.height,
      fps: proSettings.fps,
      ...(audioSource === undefined ? {} : { audioSource }),
    };
    const proDeps: ProCameraSessionDeps = {
      runAdb: this.deps.runAdb,
      spawnAdb: this.deps.spawnAdb,
      connect: this.deps.connect,
      serverPath: this.deps.serverPath,
      serverVersion: this.deps.serverVersion,
      dexPath: this.deps.dexPath,
      exists: this.deps.exists ?? (() => false),
      options: proOptions,
      ...(this.deps.forwards === undefined ? {} : { forwards: this.deps.forwards }),
      ...(this.deps.log === undefined ? {} : { log: this.deps.log }),
      ...(this.deps.sleep === undefined ? {} : { sleep: this.deps.sleep }),
    };
    const create: ProCameraSessionFactory =
      this.deps.proSessionFactory ?? ((serial, wanted, onEvent) => new ProCameraSession(serial, wanted, onEvent));
    let session: ManagedProCameraSession;
    try {
      session = create(settings.serial, proDeps, (event) => this.onProEvent(session, event));
    } catch (error) {
      this.deps.log?.(`Pro camera could not start: ${error instanceof Error ? error.message : String(error)}; using the plain camera.`);
      this.proFallback = true;
      this.proState = undefined;
      this.resetTurn();
      await this.startPlain(this.fallbackSettings, options, audioSource);
      return;
    }
    this.session = session;
    this.noteTurn();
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
    const effective: CameraSettings = {
      ...settings,
      width: proSettings.width,
      height: proSettings.height,
      fps: proSettings.fps,
    };
    if (options.toPc !== false) await this.startBackends(effective, audioSource !== undefined, session, deviceName);
    if (this.session !== session) return;
    if (this.virtualStarted) this.emitState();
    try {
      await session.start();
    } catch (error) {
      this.handleProFailure(session, error instanceof Error ? error.message : String(error));
    }
    if (this.session !== session || this.proFallback) {
      await this.fallbackPromise;
      return;
    }
    if (!this.proSeenVideo) this.startProFirstFrameTimer(session);
    this.deps.proStore?.set(settings.serial, proSettings.lens, proSettings);
  }

  private async requireLenses(serial: string): Promise<readonly Lens[]> {
    if (this.deps.proLenses === undefined) throw new Error("Lens listing isn't available in this Ghosthands build.");
    const lenses = await this.deps.proLenses.lenses(serial);
    if (lenses.length === 0) throw new Error("The phone reported no camera lenses.");
    return lenses;
  }

  async change(serial: string, change: ProChange): Promise<ProSettings> {
    const session = this.session;
    if (session === undefined || this.serial !== serial) throw new Error("Camera mode is not running on this phone.");
    if (this.proState === undefined || !isProSession(session)) {
      throw new Error("This phone uses the plain camera. Manual camera settings aren't available.");
    }
    const parsed = proChangeSchema.parse(change);
    const previous = this.proState.settings;
    const targetLens =
      this.proState.lenses.find((lens) => lens.id === (parsed.lens ?? previous.lens)) ??
      this.proState.lenses.find((lens) => lens.id === previous.lens);
    const fitted = targetLens === undefined ? parsed : fitChange(parsed, previous, targetLens);
    const restarts = RESTART_SETTINGS.some((key) => parsed[key] !== undefined);
    const recording = this.recorder?.recording === true;
    if (restarts && recording) {
      this.changingRestart = true;
      this.configDuringChange = false;
      this.skipConfigRestart = false;
    }
    let settings: ProSettings;
    try {
      settings = await session.change(fitted);
    } catch (error) {
      if (restarts && recording) {
        this.changingRestart = false;
        this.configDuringChange = false;
        this.skipConfigRestart = false;
      }
      throw error;
    }
    if (this.session !== session || this.proState === undefined) throw new Error("The camera stopped while changing the setting.");
    this.proState = { ...this.proState, settings };
    if (this.settings !== undefined) {
      this.settings = { ...this.settings, width: settings.width, height: settings.height, fps: settings.fps, pro: settings };
    }
    if (settings.lens !== previous.lens) {
      const rememberedTurn = this.turns.get(turnKey(serial, settings.lens));
      this.lastSentTurn = undefined;
      if (rememberedTurn !== undefined) {
        this.currentTurn = rememberedTurn;
        this.noteTurn();
      }
    }
    if (previous.width !== settings.width || previous.height !== settings.height) {
      await this.restartVirtualCamera(settings, session);
    }
    if (restarts && recording && this.recorder?.recording === true) {
      const configDuringChange = this.configDuringChange;
      this.changingRestart = false;
      this.configDuringChange = false;
      this.skipConfigRestart = !configDuringChange;
      this.recorder.streamRestarted({
        width: settings.width,
        height: settings.height,
        fps: settings.fps,
        lensLabel: lensZoomLabel(settings.lens, this.proState.lenses),
        turn: this.currentTurn ?? 0,
      });
    }
    this.deps.proStore?.set(serial, settings.lens, settings);
    this.emitState();
    return settings;
  }

  async photo(serial: string, request: PhotoRequest, previewMaxSide = 1280): Promise<CameraPhotoOutcome> {
    const session = this.session;
    if (session === undefined || this.serial !== serial) throw new Error("Camera mode is not running on this phone.");
    if (this.proState === undefined || !isProSession(session)) {
      throw new Error("This phone uses the plain camera. Full photos aren't available.");
    }
    const folder = this.deps.cameraFolder;
    if (folder === undefined) throw new Error("The camera folder is not set.");
    const pictures = await session.photo(request);
    if (this.session !== session || this.proState === undefined) throw new Error("The camera stopped while taking the picture.");
    const files: string[] = [];
    const taken: PhotoTaken[] = [];
    const now = this.deps.now?.() ?? new Date();
    const baseName = cameraBaseName(now, this.deviceName, lensZoomLabel(this.proState.settings.lens, this.proState.lenses));
    const filesSystem = this.deps.cameraFiles ?? nodeCameraFileSystem;
    for (const picture of pictures) {
      const extension = picture.photo.format === "raw" ? "dng" : "jpg";
      files.push(writeUniqueCameraFile(folder, baseName, extension, picture.data, filesSystem));
      taken.push(picture.photo);
    }
    const firstJpeg = pictures.find((picture) => picture.photo.format === "jpeg");
    let preview: CameraPhotoPreview | undefined;
    if (firstJpeg !== undefined) {
      const maxSide = Math.max(160, Math.round(previewMaxSide));
      try {
        preview =
          this.deps.resizeJpeg === undefined
            ? { jpeg: firstJpeg.data, width: firstJpeg.photo.width, height: firstJpeg.photo.height }
            : await this.deps.resizeJpeg(firstJpeg.data, maxSide);
      } catch (error) {
        this.deps.log?.(`The photo preview could not be made smaller: ${error instanceof Error ? error.message : String(error)}`);
        preview = { jpeg: firstJpeg.data, width: firstJpeg.photo.width, height: firstJpeg.photo.height };
      }
    }
    return {
      files,
      taken,
      settings: this.proState.settings,
      ...(preview === undefined ? {} : { preview }),
    };
  }

  async recordStart(serial: string): Promise<{ readonly folder?: string | undefined }> {
    const session = this.session;
    if (session === undefined || this.serial !== serial) throw new Error("Camera mode is not running on this phone.");
    if (this.proState === undefined || !isProSession(session)) {
      throw new Error("This phone uses the plain camera. Video recording isn't available.");
    }
    if (this.recorder?.recording === true) throw new Error("A camera recording is already running.");
    if (this.recorder !== undefined) this.finishRecorder();
    this.recordError = undefined;
    const folder = this.deps.cameraFolder;
    if (folder === undefined) throw new Error("The camera folder is not set.");
    const settings = this.proState.settings;
    let parameterSets = this.parameterSets;
    if (parameterSets === undefined) {
      const latest = session.latestConfig();
      if (latest !== undefined) {
        const sets = extractParameterSets(latest);
        if (sets.sps.length > 0 && sets.pps.length > 0) parameterSets = { sps: sets.sps, pps: sets.pps };
      }
    }
    let recorder: CameraRecorder | undefined;
    recorder = new CameraRecorder({
      folder,
      files: this.deps.cameraFiles ?? nodeCameraFileSystem,
      ...(this.deps.now === undefined ? {} : { now: this.deps.now }),
      onError: (message) => {
        if (recorder !== undefined) this.recorderFailed(recorder, message);
      },
    });
    recorder.start({
      deviceName: this.deviceName,
      lensLabel: lensZoomLabel(settings.lens, this.proState.lenses),
      width: settings.width,
      height: settings.height,
      fps: settings.fps,
      turn: this.currentTurn ?? 0,
      ...(this.audioSource === undefined ? {} : { audio: { sampleRate: 48_000, channels: 2 } }),
      ...(parameterSets === undefined ? {} : { parameterSets }),
    });
    this.recorder = recorder;
    this.recordingSince = (this.deps.now?.() ?? new Date()).getTime();
    this.recordError = undefined;
    this.emitState();
    return { folder };
  }

  async recordStop(serial: string): Promise<{ readonly files: readonly string[] }> {
    if (this.serial !== serial) throw new Error("Camera mode is not running on this phone.");
    const recorder = this.recorder;
    if (recorder === undefined || !recorder.recording) {
      if (this.lastRecordingFiles.length > 0) {
        const files = this.lastRecordingFiles;
        this.lastRecordingFiles = [];
        this.emitState();
        return { files };
      }
      throw new Error("No camera recording is running.");
    }
    const files = [...recorder.stop()];
    if (this.recorder === recorder) this.recorder = undefined;
    this.emitState();
    return { files };
  }

  stop(): void {
    const session = this.session;
    if (session === undefined) return;
    this.stopping = true;
    this.session = undefined;
    this.startedBy = undefined;
    this.deviceName = undefined;
    this.converter = undefined;
    this.proState = undefined;
    this.proRequested = false;
    this.proFallback = false;
    this.proSeenVideo = false;
    this.parameterSets = undefined;
    this.clearProFirstFrameTimer();
    this.recordError = undefined;
    this.changingRestart = false;
    this.configDuringChange = false;
    this.skipConfigRestart = false;
    this.currentOptions = {};
    this.audioSource = undefined;
    this.fallbackSettings = undefined;
    this.currentTurn = undefined;
    this.lastSentTurn = 0;
    this.finishRecorder();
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

  private async restartVirtualCamera(settings: ProSettings, session: ManagedCameraSession): Promise<void> {
    if (!this.virtualStarted) return;
    try {
      await this.deps.virtualCamera.stop();
    } catch (error) {
      this.deps.log?.(`Virtual camera could not stop: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.virtualStarted = false;
    if (this.session !== session) return;
    const state = await this.deps.virtualCamera.available().catch(() => ({ available: false }));
    if (!state.available) return;
    try {
      await this.deps.virtualCamera.start({
        width: settings.width,
        height: settings.height,
        fps: settings.fps,
        pixelFormat: "h264",
        name: cameraNameFor(this.deviceName, this.cameraName),
      });
      this.virtualStarted = true;
    } catch (error) {
      this.deps.log?.(`Virtual camera could not start: ${error instanceof Error ? error.message : String(error)}`);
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
        this.forwardFrame(event);
        break;
      case "audio":
        this.forwardAudio(event);
        break;
      case "audioError":
        this.deps.log?.(`Camera audio: ${event.message}`);
        break;
    }
  }

  private onProEvent(session: ManagedProCameraSession, event: ProCameraSessionEvent): void {
    if (this.session !== session) return;
    switch (event.type) {
      case "status":
        if (event.status === "running") {
          this.deps.emit({ kind: "status", status: "running" });
          return;
        }
        if (event.status === "error") {
          if (!this.proSeenVideo && !this.stopping) {
            this.handleProFailure(session, event.message ?? "The camera program stopped.");
            return;
          }
          if (this.restartPro(session, event.message ?? "The camera program stopped.")) return;
          this.onStatus(session, event.status, event.message);
          return;
        }
        this.onStatus(session, event.status, event.message);
        return;
      case "measured":
        if (this.proState !== undefined) this.proState = { ...this.proState, measured: event.measured };
        this.applyTurn(event.measured.rotation);
        this.deps.emit({ kind: "measured", measured: event.measured });
        return;
      case "config": {
        const latest = session.latestConfig();
        if (latest !== undefined) {
          const sets = extractParameterSets(latest);
          if (sets.sps.length > 0 && sets.pps.length > 0) this.parameterSets = { sps: sets.sps, pps: sets.pps };
        }
        if (this.changingRestart) {
          this.configDuringChange = true;
        } else if (this.skipConfigRestart) {
          this.skipConfigRestart = false;
        } else if (this.recorder?.recording === true) {
          const settings = this.proState?.settings;
          this.recorder.streamRestarted(
            settings === undefined
              ? { turn: this.currentTurn ?? 0 }
              : {
                  width: settings.width,
                  height: settings.height,
                  fps: settings.fps,
                  lensLabel: lensZoomLabel(settings.lens, this.proState?.lenses ?? []),
                  turn: this.currentTurn ?? 0,
                },
          );
        }
        this.deps.emit({ kind: "config", codec: event.codec, width: event.width, height: event.height });
        return;
      }
      case "frame": {
        this.proSeenVideo = true;
        this.clearProFirstFrameTimer();
        const sets = extractParameterSets(event.data);
        if (sets.sps.length > 0 && sets.pps.length > 0) this.parameterSets = { sps: sets.sps, pps: sets.pps };
        try {
          if (!this.changingRestart) this.recorder?.pushFrame({ key: event.key, pts: event.pts, data: event.data });
        } catch (error) {
          this.recorderThrew(error);
        }
        this.forwardFrame(event);
        return;
      }
      case "audio":
        try {
          if (!this.changingRestart) this.recorder?.pushAudio(event.pcm);
        } catch (error) {
          this.recorderThrew(error);
        }
        this.forwardAudio(event);
        return;
      case "audioError":
        this.deps.log?.(`Camera audio: ${event.message}`);
        return;
    }
  }

  private applyTurn(turn: PictureTurn): void {
    // The picked lens counts: the automatic camera reports whichever lens it uses right now.
    const lens = this.proState?.settings.lens;
    if (lens !== undefined && this.serial !== undefined) this.turns.set(turnKey(this.serial, lens), turn);
    this.currentTurn = turn;
    if (this.noteTurn()) this.emitState();
  }

  private noteTurn(): boolean {
    const turn = this.currentTurn;
    if (turn === undefined || turn === this.lastSentTurn) return false;
    this.lastSentTurn = turn;
    this.deps.emit({ kind: "turn", turn });
    return true;
  }

  private resetTurn(): void {
    this.currentTurn = undefined;
    this.lastSentTurn = 0;
  }

  private forwardFrame(event: { readonly key: boolean; readonly pts: number; readonly data: Uint8Array }): void {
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
  }

  private forwardAudio(event: { readonly pts: number; readonly pcm: Uint8Array }): void {
    this.deps.onAudio?.(event.pcm);
    if (this.audioStarted) {
      const converted = this.converter?.push(event.pcm) ?? event.pcm;
      if (converted.length > 0) this.deps.audioSink.pushFrame({ data: converted, pts: event.pts });
    }
  }

  private handleProFailure(session: ManagedCameraSession, message: string): void {
    if (this.session !== session || this.stopping || this.fallbackPromise !== undefined) return;
    this.deps.log?.(`Pro camera fell back to the plain camera: ${message}`);
    this.clearProFirstFrameTimer();
    this.proFallback = true;
    this.proState = undefined;
    this.proSeenVideo = false;
    this.parameterSets = undefined;
    this.changingRestart = false;
    this.configDuringChange = false;
    this.skipConfigRestart = false;
    this.session = undefined;
    this.resetTurn();
    session.stop();
    this.stopBackends();
    this.converter = undefined;
    this.finishRecorder();
    const settings = this.fallbackSettings;
    if (settings === undefined) return;
    const options = this.currentOptions;
    const audioSource = this.audioSource;
    this.fallbackPromise = (async () => {
      try {
        await this.startPlain(settings, options, audioSource);
      } finally {
        this.fallbackPromise = undefined;
      }
    })();
  }

  /**
   * A camera that already worked and then broke, for example because another app needed it for a moment, starts again
   * once with the settings that worked. False when it broke again shortly after.
   */
  private restartPro(session: ManagedCameraSession, message: string): boolean {
    const settings = this.fallbackSettings;
    const pro = this.proState?.settings;
    if (this.stopping || settings === undefined || pro === undefined) return false;
    const now = (this.deps.now?.() ?? new Date()).getTime();
    if (this.lastProRestartAt !== undefined && now - this.lastProRestartAt < PRO_RESTART_AGAIN_MS) return false;
    this.lastProRestartAt = now;
    this.deps.log?.(`Pro camera starts again: ${message}`);
    this.clearProFirstFrameTimer();
    this.proSeenVideo = false;
    this.parameterSets = undefined;
    this.changingRestart = false;
    this.configDuringChange = false;
    this.skipConfigRestart = false;
    this.stopBackends();
    this.converter = undefined;
    if (this.recorder?.recording === true) {
      this.finishRecorder();
      this.recordError = "Recording stopped because the camera broke off. The parts already saved are kept.";
    }
    this.deps.emit({ kind: "status", status: "starting" });
    this.emitState();
    // The broken session stays in place until the new one replaces it, so stopping the camera still works meanwhile.
    void this.startPro({ ...settings, pro }, this.startedBy, this.currentOptions, this.audioSource).catch((error: unknown) => {
      if (this.session === session) this.onStatus(session, "error", error instanceof Error ? error.message : String(error));
    });
    return true;
  }

  private startProFirstFrameTimer(session: ManagedProCameraSession): void {
    this.clearProFirstFrameTimer();
    this.proFirstFrameTimer = setTimeout(() => {
      this.proFirstFrameTimer = undefined;
      if (this.session !== session || this.proSeenVideo || this.stopping) return;
      this.handleProFailure(session, "The camera program sent no picture in time.");
    }, PRO_FIRST_FRAME_TIMEOUT_MS);
  }

  private clearProFirstFrameTimer(): void {
    if (this.proFirstFrameTimer === undefined) return;
    clearTimeout(this.proFirstFrameTimer);
    this.proFirstFrameTimer = undefined;
  }

  private recorderFailed(recorder: CameraRecorder, message: string): void {
    if (this.recorder !== recorder) return;
    this.recorder = undefined;
    const files = [...recorder.stop()];
    if (files.length > 0) this.lastRecordingFiles = files;
    this.recordError = message;
    this.emitState();
  }

  private recorderThrew(error: unknown): void {
    const recorder = this.recorder;
    if (recorder === undefined) return;
    const detail = error instanceof Error && error.message.trim() !== "" ? error.message : String(error);
    this.recorderFailed(
      recorder,
      `Recording stopped because the video file could not be written (${detail}). The parts already saved are kept.`,
    );
  }

  private finishRecorder(): void {
    const recorder = this.recorder;
    if (recorder === undefined) return;
    const files = [...recorder.stop()];
    if (this.recorder === recorder) this.recorder = undefined;
    if (files.length > 0) this.lastRecordingFiles = files;
  }

  private onStatus(session: ManagedCameraSession, status: CameraStreamStatus, message?: string): void {
    if (status === "error") {
      this.clearProFirstFrameTimer();
      this.session = undefined;
      this.proState = undefined;
      this.resetTurn();
      this.stopBackends();
      this.converter = undefined;
      this.finishRecorder();
      this.deps.emit(message === undefined ? { kind: "status", status } : { kind: "status", status, message });
      this.emitState();
      return;
    }
    if (status === "stopped") {
      if (this.stopping) return;
      this.clearProFirstFrameTimer();
      this.session = undefined;
      this.proState = undefined;
      this.resetTurn();
      this.stopBackends();
      this.converter = undefined;
      this.finishRecorder();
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
    this.resetTurn();
    this.deps.emit({ kind: "status", status: "error", message });
    this.emitState();
  }

  private emitState(): void {
    this.deps.emit({ kind: "state", state: this.state() });
  }
}
