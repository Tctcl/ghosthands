import { randomUUID } from "node:crypto";
import type { MediaEvent, PictureResult } from "../../shared/media.js";
import type { MediaRelay } from "./relay.js";

/** The parts of a window's web contents this needs, so tests can use fakes. */
export interface MediaWindow {
  readonly id: number;
  isDestroyed(): boolean;
  send(event: MediaEvent): void;
}

/** Sends sources to the windows that asked for them, once per window and source. */
export class WindowViewers {
  private readonly stops = new Map<number, Map<string, () => void>>();

  constructor(private readonly relay: Pick<MediaRelay, "watch">) {}

  watch(window: MediaWindow, id: string): void {
    const mine = this.stops.get(window.id) ?? new Map<string, () => void>();
    this.stops.set(window.id, mine);
    // Watching again starts over, which gives the window a key frame to begin with.
    mine.get(id)?.();
    mine.set(
      id,
      this.relay.watch(id, (packet) => {
        if (!window.isDestroyed()) window.send({ kind: "packet", id, packet });
      }),
    );
  }

  unwatch(windowId: number, id: string): void {
    const mine = this.stops.get(windowId);
    mine?.get(id)?.();
    mine?.delete(id);
  }

  /** For a window that closed or reloaded. */
  forget(windowId: number): void {
    for (const stop of this.stops.get(windowId)?.values() ?? []) stop();
    this.stops.delete(windowId);
  }
}

export interface CameraPicture {
  readonly jpeg: Uint8Array;
  readonly width: number;
  readonly height: number;
}

/** Asks the window, which can decode video, for one picture of a running camera. */
export class PictureRequests {
  private readonly open = new Map<string, (result: PictureResult) => void>();

  constructor(
    private readonly send: (event: MediaEvent) => boolean,
    private readonly timeoutMs = 10_000,
  ) {}

  take(source: string): Promise<CameraPicture> {
    return new Promise((resolve, reject) => {
      const requestId = randomUUID();
      const timer = setTimeout(() => {
        this.open.delete(requestId);
        reject(new Error("The camera sent no picture in time. Try again in a moment."));
      }, this.timeoutMs);
      this.open.set(requestId, (result) => {
        clearTimeout(timer);
        this.open.delete(requestId);
        if (result.ok) resolve({ jpeg: result.data, width: result.width, height: result.height });
        else reject(new Error(result.error));
      });
      if (!this.send({ kind: "picture", requestId, source })) {
        this.open.get(requestId)?.({ requestId, ok: false, error: "Open the Ghosthands window, then try again." });
      }
    });
  }

  answer(result: PictureResult): void {
    this.open.get(result.requestId)?.(result);
  }
}
