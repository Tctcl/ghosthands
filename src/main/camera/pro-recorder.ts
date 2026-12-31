import type { PictureTurn } from "../../shared/pro-camera.js";
import { cameraBaseName, uniqueCameraPath, type CameraFileSystem, type CameraFileWriter } from "./camera-files.js";
import { FragmentedMp4Muxer, extractParameterSets, type Mp4AudioConfig } from "./mp4.js";

export interface CameraRecorderDeps {
  readonly folder: string;
  readonly files: CameraFileSystem;
  readonly now?: (() => Date) | undefined;
  /** Called once when the video can't be written any more. The recording has stopped by then. */
  readonly onError?: ((message: string) => void) | undefined;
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

/** Smaller differences come from the network and even out by themselves. */
const SOUND_GAP_SECONDS = 0.25;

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
  writer: CameraFileWriter | undefined;
  muxer: FragmentedMp4Muxer | undefined;
  sps: readonly Uint8Array[] | undefined;
  pps: readonly Uint8Array[] | undefined;
  timeBaseUs: number;
  pending: VideoSample | undefined;
  audioFrames: number;
}

function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as { readonly code?: unknown }).code)
    : undefined;
}

function errorText(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== "") return error.message;
  return String(error);
}

/** Records the phone's H.264 stream and optional PCM sound into fragmented MP4 files. */
export class CameraRecorder {
  private active = false;
  private deviceName: string | undefined;
  private current: Part | undefined;
  private readonly filesWritten: string[] = [];
  private failureReported = false;

  constructor(private readonly deps: CameraRecorderDeps) {}

  get recording(): boolean {
    return this.active;
  }

  start(options: CameraRecorderStart): void {
    if (this.active) throw new Error("A camera recording is already running.");
    this.active = true;
    this.failureReported = false;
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
    const previous = this.current;
    if (!this.active || previous === undefined) return;
    this.flushPending(previous);
    if (!this.active || this.current !== previous) return;
    this.current = undefined;
    this.closeWriter(previous, true);
    if (!this.active) return;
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
      if (!this.openPart(part)) return;
      part.timeBaseUs = frame.pts;
      part.pending = frame;
      return;
    }
    const previous = part.pending;
    if (previous !== undefined) {
      this.writeSample(part, previous, frame.pts - previous.pts);
      if (!this.active || this.current !== part) return;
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
    // Sound that starts late or breaks off must not move forward in time, so the gap to the video becomes silence.
    const videoFrames = Math.round((((part.pending?.pts ?? part.timeBaseUs) - part.timeBaseUs) / 1e6) * part.audio.sampleRate);
    const missing = videoFrames - frames - part.audioFrames;
    if (missing > part.audio.sampleRate * SOUND_GAP_SECONDS) {
      const silence = part.muxer.audioFragment(new Uint8Array(missing * frameBytes), part.audioFrames, missing);
      part.audioFrames += missing;
      if (!this.appendPart(part, silence)) return;
    }
    const fragment = part.muxer.audioFragment(data, part.audioFrames, frames);
    part.audioFrames += frames;
    this.appendPart(part, fragment);
  }

  stop(): readonly string[] {
    if (!this.active) return this.filesWritten;
    const part = this.current;
    if (part === undefined) {
      this.active = false;
      return this.filesWritten;
    }
    this.flushPending(part);
    if (!this.active || this.current !== part) return this.filesWritten;
    this.active = false;
    this.current = undefined;
    this.closeWriter(part, true);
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
      writer: undefined,
      muxer: undefined,
      sps: sets?.sps,
      pps: sets?.pps,
      timeBaseUs: 0,
      pending: undefined,
      audioFrames: 0,
    };
  }

  private openPart(part: Part): boolean {
    if (part.sps === undefined || part.pps === undefined) return false;
    const muxer = new FragmentedMp4Muxer({
      width: part.width,
      height: part.height,
      turn: part.turn,
      sps: part.sps,
      pps: part.pps,
      ...(part.audio === undefined ? {} : { audio: part.audio }),
    });
    const init = muxer.initSegment();
    try {
      this.deps.files.createFolder(this.deps.folder);
    } catch (error) {
      this.fail(error);
      return false;
    }
    for (let copy = 1; ; copy++) {
      const path = uniqueCameraPath(this.deps.folder, part.baseName, "mp4", this.deps.files.exists);
      try {
        if (this.deps.files.open !== undefined) {
          const writer = this.deps.files.open(path);
          try {
            writer.write(init);
          } catch (error) {
            try {
              writer.close();
            } catch {
              // The file is already failing.
            }
            throw error;
          }
          part.writer = writer;
          part.path = path;
          part.muxer = muxer;
          this.filesWritten.push(path);
          return true;
        }
        this.deps.files.writeNew(path, init);
        part.path = path;
        part.muxer = muxer;
        this.filesWritten.push(path);
        return true;
      } catch (error) {
        if (errorCode(error) === "EEXIST") continue;
        this.fail(error);
        return false;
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
    if (fragment !== undefined) this.appendPart(part, fragment);
  }

  private appendPart(part: Part, data: Uint8Array): boolean {
    if (part.path === undefined) return false;
    try {
      if (part.writer !== undefined) part.writer.write(data);
      else this.deps.files.append(part.path, data);
      return true;
    } catch (error) {
      this.fail(error);
      return false;
    }
  }

  private closeWriter(part: Part, report: boolean): void {
    const writer = part.writer;
    part.writer = undefined;
    if (writer === undefined) return;
    try {
      writer.close();
    } catch (error) {
      if (report) this.fail(error);
    }
  }

  private fail(error: unknown): void {
    if (this.failureReported) return;
    this.failureReported = true;
    this.active = false;
    const part = this.current;
    this.current = undefined;
    if (part !== undefined) this.closeWriter(part, false);
    this.deps.onError?.(
      `Recording stopped because the video file could not be written (${errorText(error)}). The parts already saved are kept.`,
    );
  }
}
