import type { Size } from "../shared/geometry.js";
import {
  MAIN_DISPLAY,
  physicalDisplayIdFor,
  screenKey,
  type ScreenEvent,
  type ScreenInput,
  type ScreenQuality,
} from "../shared/screen.js";
import {
  ScrcpySession,
  type SessionDeps,
  type SessionEvent,
  type SessionOptions,
} from "./scrcpy/session.js";
import {
  DEFAULT_VIDEO_OPTIONS,
  GRID_VIDEO_OPTIONS,
  type NewDisplayOptions,
  type VideoOptions,
} from "./scrcpy/server.js";
import { ShownScreens } from "./shown-screens.js";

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
  getClipboard?(): Promise<string>;
  wake(): void;
  /** Sends the video from the beginning again without restarting the session. */
  resendVideo?(): void;
  size(): Size | undefined;
  androidDisplayId?(): number | undefined;
}

/** Options for starting a screen session: extra app launch or virtual display for a room. */
export interface ScreenStartOptions {
  readonly app?: string;
  readonly virtualDisplay?: NewDisplayOptions;
  /** Keeps the phone's own screen off while mirroring, without a wake key. */
  readonly keepScreenOff?: boolean;
  /** Physical Android display id to mirror (main is 0; normally derived from display-<n>). */
  readonly androidDisplayId?: number;
}

/** One active or wanted screen session, for list_displays and the canvas. */
export interface ActiveScreen extends ScreenStartOptions {
  readonly serial: string;
  readonly display: string;
  readonly running: boolean;
}

export type SessionFactory = (
  serial: string,
  onEvent: (event: SessionEvent) => void,
  options?: SessionOptions,
) => ManagedSession;

/** Waits before reconnecting after a screen errors, then gives up after the last one. */
export const RECONNECT_DELAYS_MS = [1_000, 3_000, 10_000] as const;

interface Waiter {
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
}

interface DesiredScreen extends ScreenStartOptions {
  readonly serial: string;
  readonly display: string;
}

/** The video options for a screen at the given quality. Grid tiles ask scrcpy for a smaller, slower stream. */
export function videoOptionsFor(quality: ScreenQuality, base: VideoOptions = DEFAULT_VIDEO_OPTIONS): VideoOptions {
  if (quality === "full") return base;
  return {
    maxSize: base.maxSize <= 0 ? GRID_VIDEO_OPTIONS.maxSize : Math.min(base.maxSize, GRID_VIDEO_OPTIONS.maxSize),
    maxFps: base.maxFps <= 0 ? GRID_VIDEO_OPTIONS.maxFps : Math.min(base.maxFps, GRID_VIDEO_OPTIONS.maxFps),
    bitRate: Math.min(base.bitRate, GRID_VIDEO_OPTIONS.bitRate),
    ...(base.codec === undefined ? {} : { codec: base.codec }),
  };
}

/**
 * Keeps at most one scrcpy session per device and display: the main screen is
 * keyed as device+"main", and every room has its own display id and session.
 * Reconnect attempts, status events and waiters are all per device+display.
 */
export class ScreenManager {
  private readonly sessions = new Map<string, ManagedSession>();
  private readonly running = new Set<string>();
  /** The screens that windows draw right now. */
  readonly shown = new ShownScreens();
  private readonly wanted = new Set<string>();
  private readonly specs = new Map<string, DesiredScreen>();
  private readonly qualities = new Map<string, ScreenQuality>();
  private readonly waiters = new Map<string, Waiter[]>();
  private readonly reconnectAttempts = new Map<string, number>();
  private readonly retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private baseVideo: VideoOptions | undefined;
  private inputHook: ((serial: string, input: ScreenInput, display: string) => void) | undefined;

  constructor(
    private readonly deps: SessionDeps,
    private readonly hooks: ScreenManagerHooks,
    private readonly sessionFactory?: SessionFactory,
  ) {}

  /** Default video options for sessions started after this call, from saved settings. */
  setVideoOptions(options: VideoOptions): void {
    this.baseVideo = options;
  }

  /** Told about every input sent to a screen, so the user's own input can be remembered. */
  setInputHook(hook: ((serial: string, input: ScreenInput, display: string) => void) | undefined): void {
    this.inputHook = hook;
  }

  start(serial: string, display: string = MAIN_DISPLAY, options: ScreenStartOptions = {}): void {
    const key = screenKey(serial, display);
    const previous = this.specs.get(key);
    const app = options.app ?? previous?.app;
    const virtualDisplay = options.virtualDisplay ?? previous?.virtualDisplay;
    const keepScreenOff = options.keepScreenOff ?? previous?.keepScreenOff;
    const androidDisplayId = options.androidDisplayId ?? previous?.androidDisplayId;
    this.specs.set(key, {
      serial,
      display,
      ...(app === undefined ? {} : { app }),
      ...(virtualDisplay === undefined ? {} : { virtualDisplay }),
      ...(keepScreenOff === undefined ? {} : { keepScreenOff }),
      ...(androidDisplayId === undefined ? {} : { androidDisplayId }),
    });
    this.wanted.add(key);
    if (this.sessions.has(key)) {
      const sameOff = (previous?.keepScreenOff ?? false) === (keepScreenOff ?? false);
      const sameDisplay =
        previous?.androidDisplayId === androidDisplayId &&
        JSON.stringify(previous?.virtualDisplay) === JSON.stringify(virtualDisplay);
      if (sameOff && sameDisplay) {
        // A window that reloaded, crashed or opened later has missed the start of the video.
        if (this.running.has(key)) {
          this.emitStatus(serial, display, "running");
          this.sessions.get(key)?.resendVideo?.();
        }
        return;
      }
      const old = this.sessions.get(key);
      this.sessions.delete(key);
      this.running.delete(key);
      old?.stop();
    }
    const timer = this.retryTimers.get(key);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.retryTimers.delete(key);
    }
    this.reconnectAttempts.delete(key);
    this.openSession(key);
  }

  stop(serial: string, display: string = MAIN_DISPLAY): void {
    const key = screenKey(serial, display);
    const wasWanted = this.wanted.delete(key);
    this.specs.delete(key);
    this.qualities.delete(key);
    this.reconnectAttempts.delete(key);
    const timer = this.retryTimers.get(key);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.retryTimers.delete(key);
    }
    const session = this.sessions.get(key);
    if (session !== undefined) {
      session.stop();
      return;
    }
    if (wasWanted) {
      this.running.delete(key);
      this.rejectWaiters(key, "The screen was closed in Ghosthands.");
      this.emitStatus(serial, display, "stopped");
    }
  }

  isRunning(serial: string, display: string = MAIN_DISPLAY): boolean {
    return this.running.has(screenKey(serial, display));
  }

  /** False when no window draws this screen, even if its stream runs. */
  isShown(serial: string, display: string = MAIN_DISPLAY): boolean {
    return this.shown.isShown(serial, display);
  }

  /** True when the screen was started to keep the phone's own panel off. */
  isKeepingScreenOff(serial: string, display: string = MAIN_DISPLAY): boolean {
    return this.specs.get(screenKey(serial, display))?.keepScreenOff === true;
  }

  /** Every wanted or open screen session, for list_displays and the canvas. */
  active(serial?: string): ActiveScreen[] {
    const screens: ActiveScreen[] = [];
    for (const [key, spec] of this.specs) {
      if (serial !== undefined && spec.serial !== serial) continue;
      const derivedDisplayId = spec.androidDisplayId ?? physicalDisplayIdFor(spec.display);
      screens.push({
        serial: spec.serial,
        display: spec.display,
        running: this.sessions.has(key) && this.running.has(key),
        ...(spec.app === undefined ? {} : { app: spec.app }),
        ...(spec.virtualDisplay === undefined ? {} : { virtualDisplay: spec.virtualDisplay }),
        ...(spec.keepScreenOff === undefined ? {} : { keepScreenOff: spec.keepScreenOff }),
        ...(derivedDisplayId === undefined || derivedDisplayId === 0 ? {} : { androidDisplayId: derivedDisplayId }),
      });
    }
    return screens;
  }

  /** The video size touch positions are relative to, once the screen runs. */
  size(serial: string, display: string = MAIN_DISPLAY): Size | undefined {
    const key = screenKey(serial, display);
    return this.running.has(key) ? this.sessions.get(key)?.size() : undefined;
  }

  /** Android's own number for a display: 0 for the phone's screen, and one per separate screen. */
  androidDisplayId(serial: string, display: string = MAIN_DISPLAY): number | undefined {
    if (display === MAIN_DISPLAY) return 0;
    return physicalDisplayIdFor(display) ?? this.sessions.get(screenKey(serial, display))?.androidDisplayId?.();
  }

  /** Resolves when the screen is running; rejects if it fails, stops or takes too long. */
  waitRunning(serial: string, timeoutMs: number, display: string = MAIN_DISPLAY): Promise<void> {
    const key = screenKey(serial, display);
    if (this.running.has(key)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.removeWaiter(key, waiter);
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
      this.waiters.set(key, [...(this.waiters.get(key) ?? []), waiter]);
    });
  }

  input(serial: string, input: ScreenInput, display: string = MAIN_DISPLAY): void {
    this.inputHook?.(serial, input, display);
    this.sessions.get(screenKey(serial, display))?.input(input);
  }

  startApp(serial: string, name: string, display: string = MAIN_DISPLAY): void {
    this.sessions.get(screenKey(serial, display))?.startApp(name);
  }

  wake(serial: string, display: string = MAIN_DISPLAY): void {
    this.sessions.get(screenKey(serial, display))?.wake();
  }

  /** Puts PC clipboard text on the device and pastes it. Called only for the user's own paste. */
  paste(serial: string, text: string, display: string = MAIN_DISPLAY): void {
    if (text === "") return;
    this.sessions.get(screenKey(serial, display))?.setClipboard(text, true);
  }

  /** Puts agent text on the device clipboard and pastes it into the focused field. */
  pasteText(serial: string, text: string, display: string = MAIN_DISPLAY): void {
    if (text === "") return;
    this.sessions.get(screenKey(serial, display))?.setClipboard(text, true);
  }

  /** Sets the phone's own clipboard without pasting and without touching the PC clipboard. */
  setClipboard(serial: string, text: string, display: string = MAIN_DISPLAY): void {
    this.sessions.get(screenKey(serial, display))?.setClipboard(text, false);
  }

  /** Reads the phone's own clipboard for an agent or script with clipboard permission. */
  async getClipboard(serial: string, display: string = MAIN_DISPLAY): Promise<string> {
    const session = this.sessions.get(screenKey(serial, display));
    if (session?.getClipboard === undefined) {
      throw new Error("The screen is not running. Open the device screen and try again.");
    }
    return session.getClipboard();
  }

  /**
   * Sets whether a screen asks scrcpy for the full stream or the grid's lower max_size and max_fps.
   * A running session is restarted with the new video options; the reconnect watchdog keeps running.
   */
  setQuality(serial: string, display: string = MAIN_DISPLAY, quality: ScreenQuality): void {
    const key = screenKey(serial, display);
    if ((this.qualities.get(key) ?? "full") === quality) return;
    this.qualities.set(key, quality);
    this.restart(serial, display);
  }

  /** Asks a running session to send its video from the beginning. */
  refresh(serial: string, display: string = MAIN_DISPLAY): void {
    this.sessions.get(screenKey(serial, display))?.resendVideo?.();
  }

  /** Replaces a wanted screen's session with a new one. */
  restart(serial: string, display: string = MAIN_DISPLAY): void {
    const key = screenKey(serial, display);
    if (!this.wanted.has(key)) return;
    const timer = this.retryTimers.get(key);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.retryTimers.delete(key);
    }
    this.reconnectAttempts.delete(key);
    const old = this.sessions.get(key);
    if (old !== undefined) {
      this.sessions.delete(key);
      this.running.delete(key);
      old.stop();
    }
    if (!this.wanted.has(key)) return;
    this.openSession(key);
  }

  stopAll(): void {
    const keys = new Set([...this.sessions.keys(), ...this.wanted, ...this.specs.keys()]);
    for (const key of keys) {
      const spec = this.specs.get(key);
      if (spec !== undefined) {
        this.stop(spec.serial, spec.display);
        continue;
      }
      const separator = key.indexOf("\u0000");
      if (separator === -1) continue;
      this.stop(key.slice(0, separator), key.slice(separator + 1));
    }
  }

  private openSession(key: string): void {
    const spec = this.specs.get(key);
    if (spec === undefined) return;
    const quality = this.qualities.get(key) ?? "full";
    const baseVideo = this.baseVideo ?? this.deps.video ?? DEFAULT_VIDEO_OPTIONS;
    const physicalId = spec.androidDisplayId ?? physicalDisplayIdFor(spec.display);
    const sessionOptions: SessionOptions = {
      display: spec.display,
      ...(spec.app === undefined ? {} : { app: spec.app }),
      ...(spec.virtualDisplay === undefined ? {} : { virtualDisplay: spec.virtualDisplay }),
      ...(spec.keepScreenOff === true ? { keepScreenOff: true } : {}),
      ...(physicalId === undefined || physicalId === 0 ? {} : { androidDisplayId: physicalId }),
      video: videoOptionsFor(quality, baseVideo),
    };
    const create =
      this.sessionFactory ??
      ((createSerial: string, onEvent: (event: SessionEvent) => void, options?: SessionOptions): ManagedSession =>
        new ScrcpySession(createSerial, this.deps, onEvent, options));
    let session: ManagedSession | undefined;
    let buffered: SessionEvent[] | undefined = [];
    const onEvent = (event: SessionEvent): void => {
      if (session === undefined) {
        buffered?.push(event);
        return;
      }
      this.onSessionEvent(key, spec.serial, spec.display, session, event);
    };
    session = create(spec.serial, onEvent, sessionOptions);
    const queued = buffered;
    buffered = undefined;
    this.sessions.set(key, session);
    if (queued !== undefined) {
      for (const event of queued) this.onSessionEvent(key, spec.serial, spec.display, session, event);
    }
    void session.start();
  }

  private onSessionEvent(
    key: string,
    serial: string,
    display: string,
    session: ManagedSession,
    event: SessionEvent,
  ): void {
    if (this.sessions.get(key) !== session) return;
    if (event.type === "clipboard") {
      this.hooks.onDeviceClipboard(serial, event.text);
      return;
    }
    if (event.type === "status") {
      if (event.status === "running") {
        this.running.add(key);
        this.reconnectAttempts.delete(key);
        for (const waiter of this.takeWaiters(key)) waiter.resolve();
      } else if (event.status === "error") {
        this.running.delete(key);
        this.sessions.delete(key);
        this.onSessionError(key, serial, display, event.message);
        return;
      } else if (event.status === "stopped") {
        this.running.delete(key);
        this.sessions.delete(key);
        this.reconnectAttempts.delete(key);
        const reason = "The screen was closed in Ghosthands.";
        this.rejectWaiters(key, reason);
      }
    }
    this.hooks.emit(toScreenEvent(serial, display, event));
  }

  private onSessionError(key: string, serial: string, display: string, message: string | undefined): void {
    if (!this.wanted.has(key)) {
      this.rejectWaiters(key, message ?? "The screen stopped.");
      this.emitStatus(serial, display, "error", message);
      return;
    }
    const attempts = this.reconnectAttempts.get(key) ?? 0;
    if (attempts >= RECONNECT_DELAYS_MS.length) {
      this.wanted.delete(key);
      this.reconnectAttempts.delete(key);
      this.rejectWaiters(key, message ?? "The screen stopped.");
      this.emitStatus(serial, display, "error", message);
      return;
    }
    const delay = RECONNECT_DELAYS_MS[attempts] ?? 10_000;
    this.reconnectAttempts.set(key, attempts + 1);
    this.emitStatus(serial, display, "starting");
    const timer = setTimeout(() => {
      this.retryTimers.delete(key);
      if (!this.wanted.has(key) || this.sessions.has(key)) return;
      this.openSession(key);
    }, delay);
    this.retryTimers.set(key, timer);
  }

  private emitStatus(
    serial: string,
    display: string,
    status: "starting" | "running" | "stopped" | "error",
    message?: string,
  ): void {
    this.hooks.emit(
      message === undefined
        ? { serial, display, kind: "status", status }
        : { serial, display, kind: "status", status, message },
    );
  }

  private rejectWaiters(key: string, reason: string): void {
    for (const waiter of this.takeWaiters(key)) waiter.reject(new Error(reason));
  }

  private takeWaiters(key: string): Waiter[] {
    const list = this.waiters.get(key) ?? [];
    this.waiters.delete(key);
    return list;
  }

  private removeWaiter(key: string, waiter: Waiter): void {
    this.waiters.set(
      key,
      (this.waiters.get(key) ?? []).filter((w) => w !== waiter),
    );
  }
}

function toScreenEvent(serial: string, display: string, event: Exclude<SessionEvent, { type: "clipboard" }>): ScreenEvent {
  switch (event.type) {
    case "status":
      return event.message === undefined
        ? { serial, display, kind: "status", status: event.status }
        : { serial, display, kind: "status", status: event.status, message: event.message };
    case "config":
      return { serial, display, kind: "config", codec: event.codec, width: event.width, height: event.height };
    case "frame":
      return { serial, display, kind: "frame", key: event.key, pts: event.pts, data: event.data };
  }
}
