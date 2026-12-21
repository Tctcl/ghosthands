import type { Size } from "../shared/geometry.js";
import type { ScreenEvent, ScreenInput } from "../shared/screen.js";
import { ScrcpySession, type SessionDeps, type SessionEvent } from "./scrcpy/session.js";

export interface ScreenManagerHooks {
  /** Sends screen events to the window. */
  readonly emit: (event: ScreenEvent) => void;
  /** Receives the phone's clipboard after a copy or cut, for the PC clipboard. Never sent to the window. */
  readonly onDeviceClipboard: (serial: string, text: string) => void;
}

/** The parts of a session ScreenManager drives, so tests can use fakes. */
export interface ManagedSession {
  start(): void | Promise<void>;
  stop(): void;
  input(input: ScreenInput): void;
  startApp(name: string): void;
  setClipboard(text: string, paste: boolean): void;
  wake(): void;
  size(): Size | undefined;
}

export type SessionFactory = (serial: string, onEvent: (event: SessionEvent) => void) => ManagedSession;

/** Waits before reconnecting after a screen errors, then gives up after the last one. */
export const RECONNECT_DELAYS_MS = [1_000, 3_000, 10_000] as const;

interface Waiter {
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
}

/** Keeps at most one main-screen session per device and forwards its events. */
export class ScreenManager {
  private readonly sessions = new Map<string, ManagedSession>();
  private readonly running = new Set<string>();
  private readonly wanted = new Set<string>();
  private readonly waiters = new Map<string, Waiter[]>();
  private readonly reconnectAttempts = new Map<string, number>();
  private readonly retryTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private readonly deps: SessionDeps,
    private readonly hooks: ScreenManagerHooks,
    private readonly sessionFactory?: SessionFactory,
  ) {}

  start(serial: string): void {
    this.wanted.add(serial);
    if (this.sessions.has(serial)) return;
    const timer = this.retryTimers.get(serial);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.retryTimers.delete(serial);
    }
    this.reconnectAttempts.delete(serial);
    this.openSession(serial);
  }

  stop(serial: string): void {
    const wasWanted = this.wanted.delete(serial);
    this.reconnectAttempts.delete(serial);
    const timer = this.retryTimers.get(serial);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.retryTimers.delete(serial);
    }
    const session = this.sessions.get(serial);
    if (session !== undefined) {
      session.stop();
      return;
    }
    if (wasWanted) {
      this.running.delete(serial);
      this.rejectWaiters(serial, "The screen was closed in Ghosthands.");
      this.emitStatus(serial, "stopped");
    }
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

  wake(serial: string): void {
    this.sessions.get(serial)?.wake();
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
    const serials = new Set([...this.sessions.keys(), ...this.wanted]);
    for (const serial of serials) this.stop(serial);
  }

  private openSession(serial: string): void {
    const create =
      this.sessionFactory ??
      ((createSerial: string, onEvent: (event: SessionEvent) => void): ManagedSession =>
        new ScrcpySession(createSerial, this.deps, onEvent));
    const session = create(serial, (event) => this.onSessionEvent(serial, session, event));
    this.sessions.set(serial, session);
    void session.start();
  }

  private onSessionEvent(serial: string, session: ManagedSession, event: SessionEvent): void {
    if (event.type === "clipboard") {
      this.hooks.onDeviceClipboard(serial, event.text);
      return;
    }
    if (event.type === "status") {
      if (this.sessions.get(serial) !== session) return;
      if (event.status === "running") {
        this.running.add(serial);
        this.reconnectAttempts.delete(serial);
        for (const waiter of this.takeWaiters(serial)) waiter.resolve();
      } else if (event.status === "error") {
        this.running.delete(serial);
        this.sessions.delete(serial);
        this.onSessionError(serial, event.message);
        return;
      } else if (event.status === "stopped") {
        this.running.delete(serial);
        this.sessions.delete(serial);
        this.reconnectAttempts.delete(serial);
        const reason = "The screen was closed in Ghosthands.";
        this.rejectWaiters(serial, reason);
      }
    }
    this.hooks.emit(toScreenEvent(serial, event));
  }

  private onSessionError(serial: string, message: string | undefined): void {
    if (!this.wanted.has(serial)) {
      this.rejectWaiters(serial, message ?? "The screen stopped.");
      this.emitStatus(serial, "error", message);
      return;
    }
    const attempts = this.reconnectAttempts.get(serial) ?? 0;
    if (attempts >= RECONNECT_DELAYS_MS.length) {
      this.wanted.delete(serial);
      this.reconnectAttempts.delete(serial);
      this.rejectWaiters(serial, message ?? "The screen stopped.");
      this.emitStatus(serial, "error", message);
      return;
    }
    const delay = RECONNECT_DELAYS_MS[attempts] ?? 10_000;
    this.reconnectAttempts.set(serial, attempts + 1);
    this.emitStatus(serial, "starting");
    const timer = setTimeout(() => {
      this.retryTimers.delete(serial);
      if (!this.wanted.has(serial) || this.sessions.has(serial)) return;
      this.openSession(serial);
    }, delay);
    this.retryTimers.set(serial, timer);
  }

  private emitStatus(serial: string, status: "starting" | "running" | "stopped" | "error", message?: string): void {
    this.hooks.emit(
      message === undefined
        ? { serial, kind: "status", status }
        : { serial, kind: "status", status, message },
    );
  }

  private rejectWaiters(serial: string, reason: string): void {
    for (const waiter of this.takeWaiters(serial)) waiter.reject(new Error(reason));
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
