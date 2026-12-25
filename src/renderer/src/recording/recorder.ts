import type { RecordingLayer } from "../../../shared/recordings.js";
import { screenKey } from "../../../shared/screen.js";
import { drawnCanvas, framesDrawn } from "../capture";
import { drawCursors, hasCursors, type Placement } from "./drawCursors";

export interface RecordingState {
  /** The screen being recorded, from screenKey. */
  readonly screen: string;
  readonly startedAt: number;
}

const FRAMES = 60;
const PIECE_MS = 1000;
const OPAQUE = ["video/mp4;codecs=avc1.640033", "video/mp4;codecs=avc1", "video/webm;codecs=vp9"];
/** MP4 has no transparency here, so the cursor layer is always WebM. */
const TRANSPARENT = ["video/webm;codecs=vp9", "video/webm;codecs=vp8"];

let state: RecordingState | undefined;
let finish: (() => Promise<string | undefined>) | undefined;
const listeners = new Set<() => void>();

function setState(next: RecordingState | undefined): void {
  state = next;
  for (const listener of listeners) listener();
}

export const recordingState = (): RecordingState | undefined => state;
export function onRecordingState(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const typeFor = (layer: RecordingLayer): string | undefined =>
  (layer === "cursors" ? TRANSPARENT : OPAQUE).find((type) => MediaRecorder.isTypeSupported(type));
const even = (value: number): number => Math.max(2, Math.round(value / 2) * 2);

function fit(canvas: HTMLCanvasElement, width: number, height: number): Placement {
  const scale = Math.min(width / canvas.width, height / canvas.height);
  const across = canvas.width * scale;
  const down = canvas.height * scale;
  return { x: (width - across) / 2, y: (height - down) / 2, width: across, height: down };
}

/** Starts one recording. Returns what went wrong, in words for the user. */
export async function startRecording(
  serial: string,
  display: string,
  name: string,
  layers: readonly RecordingLayer[],
): Promise<string | undefined> {
  if (state !== undefined) return "A recording is already running. Stop it first.";
  const first = drawnCanvas(serial, display);
  if (first === undefined) return "Show the phone's screen first, then record it.";
  const types = new Map<RecordingLayer, string>();
  for (const layer of layers) {
    const type = typeFor(layer);
    if (type === undefined) return "This PC can't record video in a format Ghosthands uses.";
    types.set(layer, type);
  }
  setState({ screen: screenKey(serial, display), startedAt: Date.now() });

  const streams = new Map<RecordingLayer, MediaStream>();
  const stopStreams = (): void => {
    for (const stream of streams.values()) for (const track of stream.getTracks()) track.stop();
  };
  let drawing = true;
  const canvases = new Map<RecordingLayer, CanvasRenderingContext2D>();
  try {
    if (types.has("app")) {
      streams.set("app", await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: FRAMES }, audio: false }));
    }
    const width = even(first.width);
    const height = even(first.height);
    for (const layer of types.keys()) {
      if (layer === "app") continue;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { alpha: layer === "cursors" });
      if (context === null) throw new Error("no canvas");
      canvases.set(layer, context);
      streams.set(layer, canvas.captureStream(FRAMES));
    }
    const started = await window.ghosthands.recordingStart({
      name,
      files: [...types].map(([layer, type]) => ({ layer, extension: type.startsWith("video/mp4") ? "mp4" : "webm" })),
    });
    if (!started.ok) throw new Error(started.error);
    const { id } = started;

    let lost: string | undefined;
    const recorders = [...streams].map(([layer, stream]) => {
      const pieces: Promise<unknown>[] = [];
      const recorder = new MediaRecorder(stream, {
        videoBitsPerSecond: layer === "cursors" ? 4_000_000 : 16_000_000,
        ...(types.has(layer) ? { mimeType: types.get(layer) ?? "" } : {}),
      });
      recorder.addEventListener("dataavailable", (event) => {
        if (event.data.size === 0) return;
        const piece = event.data
          .arrayBuffer()
          .then((data) => window.ghosthands.recordingChunk({ id, layer, data: new Uint8Array(data) }))
          .then((result) => {
            if (!result.ok) lost ??= result.error;
          });
        pieces.push(piece);
      });
      const stopped = new Promise<void>((resolve) => recorder.addEventListener("stop", () => resolve(), { once: true }));
      return { recorder, stopped, pieces };
    });

    let drawnFrame = -1;
    let drawnFrom: HTMLCanvasElement | undefined;
    let hadCursors = false;
    const draw = (): void => {
      if (!drawing) return;
      requestAnimationFrame(draw);
      // A screen that restarts gets a new canvas. Until it draws, the last frame stays.
      const canvas = drawnCanvas(serial, display);
      if (canvas === undefined || canvas.width === 0) return;
      const frame = framesDrawn(canvas);
      const newPicture = frame !== drawnFrame || canvas !== drawnFrom;
      const cursors = hasCursors(canvas);
      // One more round after the last cursor left, to clear it away.
      const newCursors = cursors || hadCursors;
      drawnFrame = frame;
      drawnFrom = canvas;
      hadCursors = cursors;
      const at = fit(canvas, width, height);
      for (const [layer, context] of canvases) {
        if (!(newPicture && layer !== "cursors") && !(newCursors && layer !== "phone")) continue;
        context.clearRect(0, 0, width, height);
        if (layer !== "cursors") {
          context.fillStyle = "#000";
          context.fillRect(0, 0, width, height);
          context.drawImage(canvas, at.x, at.y, at.width, at.height);
        }
        if (layer !== "phone") drawCursors(context, canvas, at);
      }
    };
    draw();
    for (const { recorder } of recorders) recorder.start(PIECE_MS);

    finish = async () => {
      finish = undefined;
      for (const { recorder } of recorders) if (recorder.state !== "inactive") recorder.stop();
      await Promise.all(recorders.map(({ stopped }) => stopped));
      drawing = false;
      stopStreams();
      await Promise.allSettled(recorders.flatMap(({ pieces }) => pieces));
      await window.ghosthands.recordingStop(id);
      setState(undefined);
      return lost;
    };
    return undefined;
  } catch (error) {
    drawing = false;
    stopStreams();
    setState(undefined);
    return error instanceof Error && error.message !== "" ? `The recording could not start: ${error.message}` : "The recording could not start.";
  }
}

/** Stops the recording and waits until its files are complete. Returns what went wrong, if anything. */
export async function stopRecording(): Promise<string | undefined> {
  return finish?.();
}
