import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { MediaEvent, MediaPacket } from "../../../shared/media.js";
import type { PictureTurn } from "../../../shared/pro-camera.js";
import { drawOn, playSource } from "./player.js";

interface DrawOp {
  readonly name: string;
  readonly args: readonly unknown[];
}

function fakeCanvas() {
  const ops: DrawOp[] = [];
  const context = {
    save: () => ops.push({ name: "save", args: [] }),
    restore: () => ops.push({ name: "restore", args: [] }),
    translate: (x: number, y: number) => ops.push({ name: "translate", args: [x, y] }),
    rotate: (angle: number) => ops.push({ name: "rotate", args: [angle] }),
    drawImage: (...args: unknown[]) => ops.push({ name: "drawImage", args }),
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => context,
  } as unknown as HTMLCanvasElement;
  return { canvas, ops };
}

function fakeFrame(width = 320, height = 180) {
  let closed = false;
  const frame = {
    displayWidth: width,
    displayHeight: height,
    close: () => {
      closed = true;
    },
  } as unknown as VideoFrame;
  return { frame, closed: () => closed };
}

describe("drawOn", () => {
  it("draws an unturned frame at its own size", () => {
    const { canvas, ops } = fakeCanvas();
    const { frame, closed } = fakeFrame();
    drawOn(canvas, frame, 0);
    expect(canvas.width).toBe(320);
    expect(canvas.height).toBe(180);
    expect(ops).toEqual([{ name: "drawImage", args: [frame, 0, 0] }]);
    expect(closed()).toBe(true);
  });

  it("swaps the canvas size and turns the picture clockwise for 90 and 270", () => {
    for (const turn of [90, 270] as const) {
      const { canvas, ops } = fakeCanvas();
      const { frame, closed } = fakeFrame();
      drawOn(canvas, frame, turn);
      expect(canvas.width).toBe(180);
      expect(canvas.height).toBe(320);
      expect(ops).toEqual([
        { name: "save", args: [] },
        { name: "translate", args: [90, 160] },
        { name: "rotate", args: [(turn * Math.PI) / 180] },
        { name: "drawImage", args: [frame, -160, -90] },
        { name: "restore", args: [] },
      ]);
      expect(closed()).toBe(true);
    }
  });

  it("keeps the canvas size for a half turn and turns the picture around its centre", () => {
    const { canvas, ops } = fakeCanvas();
    const { frame, closed } = fakeFrame();
    drawOn(canvas, frame, 180);
    expect(canvas.width).toBe(320);
    expect(canvas.height).toBe(180);
    expect(ops).toEqual([
      { name: "save", args: [] },
      { name: "translate", args: [160, 90] },
      { name: "rotate", args: [Math.PI] },
      { name: "drawImage", args: [frame, -160, -90] },
      { name: "restore", args: [] },
    ]);
    expect(closed()).toBe(true);
  });
});

describe("playSource", () => {
  let mediaListener: ((event: MediaEvent) => void) | undefined;
  const watchMedia = vi.fn<(source: string) => Promise<void>>(async () => undefined);
  const unwatchMedia = vi.fn<(source: string) => Promise<void>>(async () => undefined);

  beforeAll(() => {
    vi.stubGlobal("window", {
      ghosthands: {
        onMediaEvent: (listener: (event: MediaEvent) => void) => {
          mediaListener = listener;
          return () => undefined;
        },
        watchMedia,
        unwatchMedia,
      },
    });
    class FakeChunk {
      constructor(readonly init: { readonly type: string; readonly timestamp: number; readonly data: Uint8Array }) {}
    }
    class FakeDecoder {
      state = "configured";
      constructor(private readonly init: { readonly output: (frame: VideoFrame) => void }) {}
      configure(): void {
        this.state = "configured";
      }
      decode(): void {
        const { frame } = fakeFrame();
        this.init.output(frame);
      }
      close(): void {
        this.state = "closed";
      }
    }
    vi.stubGlobal("EncodedVideoChunk", FakeChunk);
    vi.stubGlobal("VideoDecoder", FakeDecoder);
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("keeps the turn from packets and hands it to every decoded frame", () => {
    const source = "camera/A/front";
    const frames: PictureTurn[] = [];
    const stops: (string | undefined)[] = [];
    const packet = (eventPacket: MediaPacket): void => mediaListener?.({ kind: "packet", id: source, packet: eventPacket });
    const stop = playSource(source, {
      onFrame: (frame, turn) => {
        frames.push(turn);
        frame.close();
      },
      onStop: (problem) => stops.push(problem),
    });
    expect(watchMedia).toHaveBeenCalledWith(source);

    packet({ kind: "config", codec: "avc1.42001f", width: 320, height: 180 });
    packet({ kind: "turn", turn: 90 });
    packet({ kind: "frame", key: true, pts: 1, data: new Uint8Array([1]) });
    packet({ kind: "turn", turn: 270 });
    packet({ kind: "frame", key: false, pts: 2, data: new Uint8Array([2]) });
    expect(frames).toEqual([90, 270]);

    packet({ kind: "stopped" });
    expect(stops).toEqual([undefined]);
    stop();
    expect(unwatchMedia).toHaveBeenCalledWith(source);
  });
});
