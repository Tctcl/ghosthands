import type { CameraEvent, CameraFacing, PictureTurn } from "../../shared/camera.js";
import type { DualCameraEvent } from "../../shared/dual-camera.js";
import { cameraSource, COMBINED_SOURCE, parseMediaSource, screenSource, type MediaPacket } from "../../shared/media.js";
import type { ScreenEvent } from "../../shared/screen.js";
import { avcCodecString } from "../scrcpy/h264.js";

/**
 * Frames since the last key frame are kept for late viewers, up to this size. Many screens can run at once,
 * so each keeps less; past its limit a late viewer waits for the phone to send a new key frame.
 */
const MAX_KEPT_CAMERA_BYTES = 24 * 1024 * 1024;
const MAX_KEPT_SCREEN_BYTES = 8 * 1024 * 1024;

export type MediaSink = (packet: MediaPacket) => void;

interface Viewer {
  readonly sink: MediaSink;
  readonly obs: boolean;
  /** False until this viewer got a key frame, since the frames before one can't be decoded. */
  primed: boolean;
}

interface Source {
  /** The id with the phone's current serial, as the window knows it. */
  liveId: string;
  config: Extract<MediaPacket, { kind: "config" }> | undefined;
  turn: PictureTurn | undefined;
  parameters: Uint8Array | undefined;
  kept: Extract<MediaPacket, { kind: "frame" }>[];
  keptBytes: number;
  readonly viewers: Set<Viewer>;
}

export interface MediaRelayDeps {
  /** A phone's lasting id, so an address keeps working when its Wi-Fi address changes. */
  readonly phoneId: (serial: string) => string;
  /** Asks a running screen for a key frame, when none is kept. A still phone can take seconds to answer. */
  readonly refreshScreen: (serial: string, display: string) => void;
  /** Called when OBS starts or stops showing something. */
  readonly obsChanged: (sources: readonly string[]) => void;
}

function join(first: Uint8Array, second: Uint8Array): Uint8Array {
  const merged = new Uint8Array(first.length + second.length);
  merged.set(first);
  merged.set(second, first.length);
  return merged;
}

/** The SPS and PPS at the start of an Annex-B frame, or undefined when it has none. */
export function leadingParameterSets(data: Uint8Array): Uint8Array | undefined {
  let found = false;
  for (let index = 0; index + 3 < data.length; index += 1) {
    if (data[index] !== 0 || data[index + 1] !== 0 || data[index + 2] !== 1) continue;
    const type = (data[index + 3] ?? 0) & 0x1f;
    if (type === 7) found = true;
    if (type === 1 || type === 5) {
      const end = index > 0 && data[index - 1] === 0 ? index - 1 : index;
      return found ? data.slice(0, end) : undefined;
    }
    index += 3;
  }
  return found ? data.slice() : undefined;
}

/**
 * Passes running screens and cameras on to viewers outside their panel: OBS, the combined camera and
 * agents' camera pictures. It never starts anything; a viewer of something that is off waits.
 */
export class MediaRelay {
  private readonly sources = new Map<string, Source>();

  constructor(private readonly deps: MediaRelayDeps) {}

  /** Watches a source. The returned function stops watching. */
  watch(id: string, sink: MediaSink, options: { readonly obs?: boolean } = {}): () => void {
    const key = this.canonical(id);
    const source = this.source(key, id);
    const viewer: Viewer = { sink, obs: options.obs === true, primed: false };
    source.viewers.add(viewer);
    if (source.config !== undefined) {
      sink(source.config);
      if (source.turn !== undefined) sink({ kind: "turn", turn: source.turn });
      for (const frame of source.kept) {
        viewer.primed = true;
        sink(frame);
      }
      if (!viewer.primed) {
        const live = parseMediaSource(source.liveId);
        if (live?.kind === "screen") this.deps.refreshScreen(live.phone, live.part);
      }
    }
    if (viewer.obs) this.announce();
    return () => {
      if (!source.viewers.delete(viewer)) return;
      if (source.viewers.size === 0 && source.config === undefined) this.sources.delete(key);
      if (viewer.obs) this.announce();
    };
  }

  isLive(id: string): boolean {
    return this.sources.get(this.canonical(id))?.config !== undefined;
  }

  /** Running sources that OBS shows. */
  obsSources(): string[] {
    return [...this.sources.values()]
      .filter((source) => source.config !== undefined && [...source.viewers].some((viewer) => viewer.obs))
      .map((source) => source.liveId);
  }

  screenEvent(event: ScreenEvent): void {
    const id = screenSource(event.serial, event.display);
    if (event.kind === "config") this.config(id, event.codec, event.width, event.height);
    else if (event.kind === "frame") this.frame(id, event.key, event.pts, event.data, MAX_KEPT_SCREEN_BYTES);
    else if (event.kind === "status" && (event.status === "stopped" || event.status === "error")) this.stopped(id);
  }

  /** `facing` is the side the phone's camera session uses. */
  cameraEvent(event: CameraEvent, facing: CameraFacing | undefined): void {
    if (event.kind === "status" && (event.status === "stopped" || event.status === "error")) {
      for (const side of ["front", "back"] as const) this.stopped(cameraSource(event.serial, side));
      return;
    }
    if (facing === undefined) return;
    const id = cameraSource(event.serial, facing);
    if (event.kind === "config") this.config(id, event.codec, event.width, event.height);
    else if (event.kind === "frame") this.frame(id, event.key, event.pts, event.data);
    else if (event.kind === "turn") this.turn(id, event.turn);
  }

  dualCameraEvent(event: DualCameraEvent): void {
    if (event.type === "status") {
      if (event.status !== "stopped" && event.status !== "error") return;
      this.stopped(cameraSource(event.serial, "front"));
      this.stopped(cameraSource(event.serial, "back"));
      return;
    }
    const id = cameraSource(event.serial, event.facing);
    if (event.type === "config") {
      const codec = avcCodecString(event.data);
      if (codec === undefined) return;
      this.config(id, codec, event.width, event.height);
      this.source(this.canonical(id), id).parameters = event.data;
      return;
    }
    this.frame(id, event.key, event.pts, event.data);
  }

  combinedFrame(frame: { readonly key: boolean; readonly pts: number; readonly data: Uint8Array }, size: { readonly width: number; readonly height: number }): void {
    if (!this.isLive(COMBINED_SOURCE)) {
      const codec = frame.key ? avcCodecString(frame.data) : undefined;
      if (codec === undefined) return;
      this.config(COMBINED_SOURCE, codec, size.width, size.height);
    }
    this.frame(COMBINED_SOURCE, frame.key, frame.pts, frame.data);
  }

  combinedStopped(): void {
    this.stopped(COMBINED_SOURCE);
  }

  private canonical(id: string): string {
    const source = parseMediaSource(id);
    if (source === undefined || source.kind === "combined") return id;
    const phone = encodeURIComponent(this.deps.phoneId(source.phone));
    return `${source.kind}/${phone}/${encodeURIComponent(source.part)}`;
  }

  private source(key: string, liveId: string): Source {
    const existing = this.sources.get(key);
    if (existing !== undefined) return existing;
    const created: Source = {
      liveId,
      config: undefined,
      turn: undefined,
      parameters: undefined,
      kept: [],
      keptBytes: 0,
      viewers: new Set(),
    };
    this.sources.set(key, created);
    return created;
  }

  private config(id: string, codec: string, width: number, height: number): void {
    const source = this.source(this.canonical(id), id);
    const started = source.config === undefined;
    source.liveId = id;
    source.config = { kind: "config", codec, width, height };
    source.parameters = undefined;
    source.kept = [];
    source.keptBytes = 0;
    for (const viewer of source.viewers) {
      viewer.primed = false;
      viewer.sink(source.config);
      if (source.turn !== undefined) viewer.sink({ kind: "turn", turn: source.turn });
    }
    if (started && [...source.viewers].some((viewer) => viewer.obs)) this.announce();
  }

  private turn(id: string, turn: PictureTurn): void {
    const source = this.source(this.canonical(id), id);
    if (source.turn === turn) return;
    source.turn = turn;
    if (source.config === undefined) return;
    const packet = { kind: "turn", turn } as const;
    for (const viewer of source.viewers) viewer.sink(packet);
  }

  private frame(id: string, key: boolean, pts: number, raw: Uint8Array, maxKept = MAX_KEPT_CAMERA_BYTES): void {
    const source = this.sources.get(this.canonical(id));
    if (source?.config === undefined) return;
    let data = raw;
    if (key) {
      const own = leadingParameterSets(raw);
      if (own !== undefined) source.parameters = own;
      else if (source.parameters !== undefined) data = join(source.parameters, raw);
    }
    const packet = { kind: "frame", key, pts, data } as const;
    if (key) {
      source.kept = [packet];
      source.keptBytes = data.length;
    } else if (source.kept.length > 0) {
      source.keptBytes += data.length;
      if (source.keptBytes > maxKept) source.kept = [];
      else source.kept.push(packet);
    }
    for (const viewer of source.viewers) {
      if (key) viewer.primed = true;
      if (viewer.primed) viewer.sink(packet);
    }
  }

  private stopped(id: string): void {
    const key = this.canonical(id);
    const source = this.sources.get(key);
    if (source?.config === undefined) {
      if (source !== undefined) {
        source.turn = undefined;
        if (source.viewers.size === 0) this.sources.delete(key);
      }
      return;
    }
    source.config = undefined;
    source.turn = undefined;
    source.parameters = undefined;
    source.kept = [];
    source.keptBytes = 0;
    for (const viewer of source.viewers) {
      viewer.primed = false;
      viewer.sink({ kind: "stopped" });
    }
    if (source.viewers.size === 0) this.sources.delete(key);
    else this.announce();
  }

  private announce(): void {
    this.deps.obsChanged(this.obsSources());
  }
}
