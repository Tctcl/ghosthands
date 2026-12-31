import { useSyncExternalStore } from "react";
import { combinedRects, type CombinedLayoutId } from "../../../shared/combined-layout.js";
import { COMBINED_FPS, COMBINED_HEIGHT, COMBINED_WIDTH } from "../../../shared/media.js";
import { drawOn, playSource } from "./player";

export interface CombinedState {
  readonly status: "off" | "starting" | "on";
  readonly sources: readonly string[];
  readonly layout: CombinedLayoutId;
  /** The user wants other programs to see it as the virtual camera. */
  readonly wantWebcam: boolean;
  readonly isWebcam: boolean;
  readonly message?: string | undefined;
}

const KEY_FRAME_EVERY = COMBINED_FPS * 2;
const CODECS = ["avc1.4d401f", "avc1.42e01f"] as const;

let state: CombinedState = { status: "off", sources: [], layout: "side", wantWebcam: true, isWebcam: false };
const listeners = new Set<() => void>();
const players = new Map<string, { readonly canvas: HTMLCanvasElement; readonly stop: () => void; live: boolean }>();
const picture = document.createElement("canvas");
picture.width = COMBINED_WIDTH;
picture.height = COMBINED_HEIGHT;
let stopEncoding: (() => void) | undefined;
/** Counts starts, so one that finishes after a stop knows it is out of date. */
let run = 0;

function update(change: Partial<CombinedState>): void {
  state = { ...state, ...change };
  for (const listener of listeners) listener();
}

function syncPlayers(): void {
  const wanted = state.status === "off" ? [] : state.sources;
  for (const [source, player] of players) {
    if (wanted.includes(source)) continue;
    player.stop();
    players.delete(source);
  }
  for (const source of wanted) {
    if (players.has(source)) continue;
    const player = { canvas: document.createElement("canvas"), stop: (): void => undefined, live: false };
    player.stop = playSource(source, {
      onFrame: (frame, turn) => {
        drawOn(player.canvas, frame, turn);
        player.live = true;
      },
      onStop: () => {
        player.live = false;
      },
    });
    players.set(source, player);
  }
}

function compose(): void {
  const context = picture.getContext("2d", { alpha: false });
  if (context === null) return;
  context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--ground");
  context.fillRect(0, 0, COMBINED_WIDTH, COMBINED_HEIGHT);
  const showing = state.sources.flatMap((source) => {
    const player = players.get(source);
    return player?.live === true ? [player.canvas] : [];
  });
  const rects = combinedRects(state.layout, showing, picture);
  showing.forEach((canvas, index) => {
    const rect = rects[index];
    if (rect !== undefined) context.drawImage(canvas, rect.x, rect.y, rect.width, rect.height);
  });
}

async function encoderConfig(): Promise<VideoEncoderConfig | undefined> {
  for (const codec of CODECS) {
    const config: VideoEncoderConfig = {
      codec,
      width: COMBINED_WIDTH,
      height: COMBINED_HEIGHT,
      bitrate: 6_000_000,
      framerate: COMBINED_FPS,
      latencyMode: "realtime",
      avc: { format: "annexb" },
    };
    const support = await VideoEncoder.isConfigSupported(config);
    if (support.supported === true) return config;
  }
  return undefined;
}

async function start(): Promise<void> {
  run += 1;
  const mine = run;
  update({ status: "starting", message: undefined });
  try {
    const config = await encoderConfig();
    if (config === undefined) throw new Error("This computer can't encode H.264 video, so the combined camera can't run.");
    const result = await window.ghosthands.startCombined(state.wantWebcam);
    if (mine !== run) return;
    if (!result.ok) throw new Error(result.message ?? "The combined camera did not start.");
    const encoder = new VideoEncoder({
      output: (chunk) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        window.ghosthands.sendCombinedFrame({ key: chunk.type === "key", pts: Math.max(0, chunk.timestamp), data });
      },
      error: (error) => {
        stop();
        update({ message: `The combined camera stopped: ${error.message}` });
      },
    });
    encoder.configure(config);
    let count = 0;
    const timer = setInterval(() => {
      // A busy PC drops a picture rather than falling behind.
      if (encoder.state !== "configured" || encoder.encodeQueueSize > 2) return;
      compose();
      const frame = new VideoFrame(picture, { timestamp: Math.round(performance.now() * 1000) });
      encoder.encode(frame, { keyFrame: count % KEY_FRAME_EVERY === 0 });
      frame.close();
      count += 1;
    }, 1000 / COMBINED_FPS);
    stopEncoding = () => {
      clearInterval(timer);
      if (encoder.state !== "closed") encoder.close();
    };
    update({ status: "on", isWebcam: result.webcam, message: result.message });
    syncPlayers();
  } catch (error) {
    if (mine !== run) return;
    stop();
    update({ message: error instanceof Error ? error.message : String(error) });
  }
}

function stop(): void {
  run += 1;
  stopEncoding?.();
  stopEncoding = undefined;
  if (state.status !== "off") void window.ghosthands.stopCombined().catch(() => undefined);
  update({ status: "off", isWebcam: false, message: undefined });
  syncPlayers();
}

/** The combined camera. It lives outside React so it goes on while the user is on another page. */
export const combinedCamera = {
  start: (): void => void start(),
  stop,
  toggleSource(source: string): void {
    const has = state.sources.includes(source);
    update({ sources: has ? state.sources.filter((item) => item !== source) : [...state.sources, source] });
    syncPlayers();
  },
  setLayout: (layout: CombinedLayoutId): void => update({ layout }),
  setWantWebcam(wantWebcam: boolean): void {
    update({ wantWebcam });
    if (state.status !== "off") {
      stop();
      void start();
    }
  },
  /** Draws what goes out right now. */
  drawPreview(canvas: HTMLCanvasElement): void {
    canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
  },
};

export function useCombinedCamera(): CombinedState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}
