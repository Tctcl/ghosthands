import type { Size } from "../shared/geometry.js";
import type { ScreenEvent, ScreenInput } from "../shared/screen.js";
import { ScrcpySession, type SessionDeps, type SessionEvent } from "./scrcpy/session.js";

export interface ScreenManagerHooks {
  /** Sends screen events to the window. */
  readonly emit: (event: ScreenEvent) => void;
  /** Receives the phone's clipboard after a copy or cut, for the PC clipboard. Never sent to the window. */
  readonly onDeviceClipboard: (serial: string, text: string) => void;
}

interface Waiter {
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
}

/** Keeps at most one main-screen session per device and forwards its events. */
export class ScreenManager {
  private readonly sessions = new Map<string, ScrcpySession>();
  private readonly running = new Set<string>();
  private readonly waiters = new Map<string, Waiter[]>();

  constructor(
    private readonly deps: SessionDeps,
    private readonly hooks: ScreenManagerHooks,
  ) {}

  start(serial: string): void {
    if (this.sessions.has(serial)) return;
    const session = new ScrcpySession(serial, this.deps, (event) => this.onSessionEvent(serial, session, event));
    this.sessions.set(serial, session);
    void session.start();
  }

  stop(serial: string): void {
    this.sessions.get(serial)?.stop();
  }

  isRunning(serial: string): boolean {
    return this.running.has(serial);
  }

  /** The video size touch positions are relative to, once the screen runs. */
  size(serial: string): Size | undefined {
    return this.running.has(serial) ? this.sessions.get(serial)?.size() : undefined;
  }

  /** Resolves when the device's screen is running; rejects if it fails, stops or takes too long. */
  waitRunning(serial: string, timeoutMs: number): Promise<void> {
    if (this.running.has(serial)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.removeWaiter(serial, waiter);
        reject(new Error("The screen took too long to start. Check that the phone is unlocked, then try again."));
      }, timeoutMs);
      const waiter: Waiter = {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      };
      this.waiters.set(serial, [...(this.waiters.get(serial) ?? []), waiter]);
    });
  }

  input(serial: string, input: ScreenInput): void {
    this.sessions.get(serial)?.input(input);
  }

  startApp(serial: string, name: string): void {
    this.sessions.get(serial)?.startApp(name);
  }

  /** Puts PC clipboard text on the device and pastes it. Called only for the user's own paste. */
  paste(serial: string, text: string): void {
    if (text === "") return;
    this.sessions.get(serial)?.setClipboard(text, true);
  }

  /** Puts agent text on the device clipboard and pastes it into the focused field. */
  pasteText(serial: string, text: string): void {
    if (text === "") return;
    this.sessions.get(serial)?.setClipboard(text, true);
  }

  stopAll(): void {
    for (const session of this.sessions.values()) session.stop();
  }

  private onSessionEvent(serial: string, session: ScrcpySession, event: SessionEvent): void {
    if (event.type === "clipboard") {
      this.hooks.onDeviceClipboard(serial, event.text);
      return;
    }
    if (event.type === "status") {
      if (event.status === "running") {
        this.running.add(serial);
        for (const waiter of this.takeWaiters(serial)) waiter.resolve();
      } else if (event.status === "stopped" || event.status === "error") {
        this.running.delete(serial);
        if (this.sessions.get(serial) === session) this.sessions.delete(serial);
        const reason =
          event.status === "error" ? (event.message ?? "The screen stopped.") : "The screen was closed in Ghosthands.";
        for (const waiter of this.takeWaiters(serial)) waiter.reject(new Error(reason));
      }
    }
    this.hooks.emit(toScreenEvent(serial, event));
  }

  private takeWaiters(serial: string): Waiter[] {
    const list = this.waiters.get(serial) ?? [];
    this.waiters.delete(serial);
    return list;
  }

  private removeWaiter(serial: string, waiter: Waiter): void {
    this.waiters.set(
      serial,
      (this.waiters.get(serial) ?? []).filter((w) => w !== waiter),
    );
  }
}

function toScreenEvent(serial: string, event: Exclude<SessionEvent, { type: "clipboard" }>): ScreenEvent {
  switch (event.type) {
    case "status":
      return event.message === undefined
        ? { serial, kind: "status", status: event.status }
        : { serial, kind: "status", status: event.status, message: event.message };
    case "config":
      return { serial, kind: "config", codec: event.codec, width: event.width, height: event.height };
    case "frame":
      return { serial, kind: "frame", key: event.key, pts: event.pts, data: event.data };
  }
}
