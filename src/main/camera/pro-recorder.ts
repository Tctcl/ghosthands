import type { PictureTurn } from "../../shared/pro-camera.js";
import { cameraBaseName, uniqueCameraPath, type CameraFileSystem } from "./camera-files.js";
import { FragmentedMp4Muxer, extractParameterSets, type Mp4AudioConfig } from "./mp4.js";

export interface CameraRecorderDeps {
  readonly folder: string;
  readonly files: CameraFileSystem;
  readonly now?: (() => Date) | undefined;
}

export interface CameraRecorderStart {
  readonly deviceName: string | undefined;
  readonly lensLabel: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly turn?: PictureTurn | undefined;
  readonly audio?: Mp4AudioConfig | undefined;
  readonly parameterSets?: { readonly sps: readonly Uint8Array[]; readonly pps: readonly Uint8Array[] } | undefined;
}

interface VideoSample {
  readonly key: boolean;
  readonly pts: number;
  readonly data: Uint8Array;
}

interface Part {
  readonly baseName: string;
  width: number;
  height: number;
  fps: number;
  readonly turn: PictureTurn;
  lensLabel: string;
  audio: Mp4AudioConfig | undefined;
  path: string | undefined;
  muxer: FragmentedMp4Muxer | undefined;
  sps: readonly Uint8Array[] | undefined;
  pps: readonly Uint8Array[] | undefined;
  timeBaseUs: number;
  pending: VideoSample | undefined;
  audioFrames: number;
}

/** Records the phone's H.264 stream and optional PCM sound into fragmented MP4 files. */
export class CameraRecorder {
  private active = false;
  private deviceName: string | undefined;
  private current: Part | undefined;
  private readonly filesWritten: string[] = [];

  constructor(private readonly deps: CameraRecorderDeps) {}

  get recording(): boolean {
    return this.active;
  }

  start(options: CameraRecorderStart): void {
    if (this.active) throw new Error("A camera recording is already running.");
    this.active = true;
    this.deviceName = options.deviceName;
    this.filesWritten.length = 0;
    const sets = options.parameterSets;
    this.current = this.newPart(
      {
        width: options.width,
        height: options.height,
        fps: options.fps,
        turn: options.turn ?? 0,
        lensLabel: options.lensLabel,
        audio: options.audio,
      },
      sets,
    );
  }

  /** Ends the current file part and begins a new one, for a stream restart. */
  streamRestarted(options?: {
    readonly width?: number | undefined;
    readonly height?: number | undefined;
    readonly fps?: number | undefined;
    readonly turn?: PictureTurn | undefined;
    readonly lensLabel?: string | undefined;
  }): void {
    if (!this.active || this.current === undefined) return;
    this.flushPending(this.current);
    const previous = this.current;
    this.current = this.newPart(
      {
        width: options?.width ?? previous.width,
        height: options?.height ?? previous.height,
        fps: options?.fps ?? previous.fps,
        turn: options?.turn ?? previous.turn,
        lensLabel: options?.lensLabel ?? previous.lensLabel,
        audio: previous.audio,
      },
      undefined,
    );
  }

  pushFrame(frame: VideoSample): void {
    const part = this.current;
    if (!this.active || part === undefined) return;
    if (part.muxer === undefined) {
      const sets = extractParameterSets(frame.data);
      if (sets.sps.length > 0 && sets.pps.length > 0) {
        part.sps = sets.sps;
        part.pps = sets.pps;
      }
      if (!frame.key || part.sps === undefined || part.pps === undefined) return;
      this.openPart(part);
      part.timeBaseUs = frame.pts;
      part.pending = frame;
      return;
    }
    const previous = part.pending;
    if (previous !== undefined) {
      this.writeSample(part, previous, frame.pts - previous.pts);
    }
    part.pending = frame;
  }

  pushAudio(pcm: Uint8Array): void {
    const part = this.current;
    if (!this.active || part === undefined || part.muxer === undefined || part.path === undefined || part.audio === undefined) {
      return;
    }
    const frameBytes = part.audio.channels * 2;
    const usable = Math.floor(pcm.length / frameBytes) * frameBytes;
    if (usable <= 0) return;
    const frames = usable / frameBytes;
    const data = pcm.subarray(0, usable);
    const fragment = part.muxer.audioFragment(data, part.audioFrames, frames);
    part.audioFrames += frames;
    this.deps.files.append(part.path, fragment);
  }

  stop(): readonly string[] {
    if (!this.active) return this.filesWritten;
    this.active = false;
    if (this.current !== undefined) this.flushPending(this.current);
    this.current = undefined;
    return this.filesWritten;
  }

  private newPart(
    options: {
      readonly width: number;
      readonly height: number;
      readonly fps: number;
      readonly turn: PictureTurn;
      readonly lensLabel: string;
      readonly audio: Mp4AudioConfig | undefined;
    },
    sets: { readonly sps: readonly Uint8Array[]; readonly pps: readonly Uint8Array[] } | undefined,
  ): Part {
    const now = this.deps.now?.() ?? new Date();
    return {
      baseName: cameraBaseName(now, this.deviceName, options.lensLabel),
      width: options.width,
      height: options.height,
      fps: options.fps,
      turn: options.turn,
      lensLabel: options.lensLabel,
      audio: options.audio,
      path: undefined,
      muxer: undefined,
      sps: sets?.sps,
      pps: sets?.pps,
      timeBaseUs: 0,
      pending: undefined,
      audioFrames: 0,
    };
  }

  private openPart(part: Part): void {
    if (part.sps === undefined || part.pps === undefined) return;
    const muxer = new FragmentedMp4Muxer({
      width: part.width,
      height: part.height,
      turn: part.turn,
      sps: part.sps,
      pps: part.pps,
      ...(part.audio === undefined ? {} : { audio: part.audio }),
    });
    const init = muxer.initSegment();
    this.deps.files.createFolder(this.deps.folder);
    for (let copy = 1; ; copy++) {
      const path = uniqueCameraPath(this.deps.folder, part.baseName, "mp4", this.deps.files.exists);
      try {
        this.deps.files.writeNew(path, init);
        part.path = path;
        part.muxer = muxer;
        this.filesWritten.push(path);
        return;
      } catch (error) {
        if ((error as { code?: string }).code === "EEXIST") continue;
        throw error;
      }
    }
  }

  private flushPending(part: Part): void {
    const pending = part.pending;
    if (pending === undefined || part.muxer === undefined) return;
    part.pending = undefined;
    this.writeSample(part, pending, 1_000_000 / Math.max(1, part.fps));
  }

  private writeSample(part: Part, sample: VideoSample, durationUs: number): void {
    if (part.muxer === undefined || part.path === undefined) return;
    const fragment = part.muxer.videoFragment({
      data: sample.data,
      key: sample.key,
      ptsUs: Math.max(0, sample.pts - part.timeBaseUs),
      durationUs: Math.max(1, durationUs),
    });
    if (fragment !== undefined) this.deps.files.append(part.path, fragment);
  }
}
