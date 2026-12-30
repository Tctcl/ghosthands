import type { MediaPacket } from "../../../shared/media.js";
import { turnedSize, type PictureTurn } from "../../../shared/pro-camera.js";

type PacketListener = (packet: MediaPacket) => void;

/** One subscription in main per source, shared by everything in this window that shows it. */
const watched = new Map<string, Set<PacketListener>>();
let listening = false;

function listen(): void {
  if (listening) return;
  listening = true;
  window.ghosthands.onMediaEvent((event) => {
    if (event.kind !== "packet") return;
    for (const listener of watched.get(event.id) ?? []) listener(event.packet);
  });
}

function watchPackets(source: string, listener: PacketListener): () => void {
  listen();
  const listeners = watched.get(source) ?? new Set<PacketListener>();
  watched.set(source, listeners);
  listeners.add(listener);
  // Asking again starts the video over for everyone here, so this listener gets a key frame too.
  void window.ghosthands.watchMedia(source).catch(() => undefined);
  return () => {
    if (!listeners.delete(listener) || listeners.size > 0) return;
    watched.delete(source);
    void window.ghosthands.unwatchMedia(source).catch(() => undefined);
  };
}

export interface PlayerHandlers {
  /** Gets each picture and the turn it needs to stand upright, and must close it. */
  readonly onFrame: (frame: VideoFrame, turn: PictureTurn) => void;
  /** The screen or camera stopped, or its video could not be decoded. */
  readonly onStop?: (problem?: string) => void;
}

/** Decodes a running screen or camera until the returned function is called. Waits while it is off. */
export function playSource(source: string, { onFrame, onStop }: PlayerHandlers): () => void {
  let decoder: VideoDecoder | undefined;
  let codec: string | undefined;
  let waitingForKey = true;
  let turn: PictureTurn = 0;
  const close = (): void => {
    if (decoder !== undefined && decoder.state !== "closed") decoder.close();
    decoder = undefined;
    waitingForKey = true;
  };
  const open = (): void => {
    close();
    if (codec === undefined) return;
    decoder = new VideoDecoder({
      output: (frame) => onFrame(frame, turn),
      error: (error) => {
        decoder = undefined;
        onStop?.(`Video decoding failed: ${error.message}`);
      },
    });
    decoder.configure({ codec, optimizeForLatency: true });
  };
  const unwatch = watchPackets(source, (packet) => {
    if (packet.kind === "stopped") {
      close();
      codec = undefined;
      turn = 0;
      onStop?.();
      return;
    }
    if (packet.kind === "config") {
      codec = packet.codec;
      open();
      return;
    }
    if (packet.kind === "turn") {
      turn = packet.turn;
      return;
    }
    if (packet.kind !== "frame") return;
    if (decoder === undefined && packet.key) open();
    if (decoder === undefined || decoder.state !== "configured" || (waitingForKey && !packet.key)) return;
    waitingForKey = false;
    decoder.decode(new EncodedVideoChunk({ type: packet.key ? "key" : "delta", timestamp: packet.pts, data: packet.data }));
  });
  return () => {
    unwatch();
    close();
  };
}

/** Draws pictures on a canvas at their own size, turned clockwise to stand upright. */
export function drawOn(canvas: HTMLCanvasElement | null, frame: VideoFrame, turn: PictureTurn = 0): void {
  const context = canvas?.getContext("2d");
  if (canvas !== null && context !== null && context !== undefined) {
    const size = turnedSize(frame.displayWidth, frame.displayHeight, turn);
    if (canvas.width !== size.width || canvas.height !== size.height) {
      canvas.width = size.width;
      canvas.height = size.height;
    }
    if (turn === 0) {
      context.drawImage(frame, 0, 0);
    } else {
      context.save();
      context.translate(size.width / 2, size.height / 2);
      context.rotate((turn * Math.PI) / 180);
      context.drawImage(frame, -frame.displayWidth / 2, -frame.displayHeight / 2);
      context.restore();
    }
  }
  frame.close();
}

const PICTURE_MAX_SIDE = 1280;

/** One JPEG of a running camera, for an agent. */
export function takePicture(source: string, waitMs = 8_000): Promise<{ data: Uint8Array; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement("canvas");
    let settle: ReturnType<typeof setTimeout> | undefined;
    let latest: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    const finish = (result: () => void): void => {
      if (done) return;
      done = true;
      clearTimeout(deadline);
      clearTimeout(latest);
      clearTimeout(settle);
      stop();
      result();
    };
    const save = (): void =>
      finish(() => {
        const scale = Math.min(1, PICTURE_MAX_SIDE / Math.max(canvas.width, canvas.height));
        const width = Math.round(canvas.width * scale);
        const height = Math.round(canvas.height * scale);
        const target = new OffscreenCanvas(width, height);
        target.getContext("2d")?.drawImage(canvas, 0, 0, width, height);
        target
          .convertToBlob({ type: "image/jpeg", quality: 0.8 })
          .then((blob) => blob.arrayBuffer())
          .then((data) => resolve({ data: new Uint8Array(data), width, height }), reject);
      });
    const deadline = setTimeout(() => finish(() => reject(new Error("The camera sent no picture in time. Try again in a moment."))), waitMs);
    const stop = playSource(source, {
      onFrame: (frame, turn) => {
        drawOn(canvas, frame, turn);
        // Kept frames are decoded first, so the newest one is the last of a quick run.
        // A 60 fps camera never pauses that long, so stop waiting after a while.
        latest ??= setTimeout(save, 1_500);
        clearTimeout(settle);
        settle = setTimeout(save, 25);
      },
      onStop: (problem) => {
        finish(() => reject(new Error(problem ?? "The camera stopped.")));
      },
    });
  });
}
