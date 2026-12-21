import type { ScreenEvent, ScreenInput } from "../shared/screen.js";
import { ScrcpySession, type SessionDeps, type SessionEvent } from "./scrcpy/session.js";

export interface ScreenManagerHooks {
  /** Sends screen events to the window. */
  readonly emit: (event: ScreenEvent) => void;
  /** Receives the phone's clipboard after a copy or cut, for the PC clipboard. Never sent to the window. */
  readonly onDeviceClipboard: (serial: string, text: string) => void;
}

/** Keeps at most one main-screen session per device and forwards its events. */
export class ScreenManager {
  private readonly sessions = new Map<string, ScrcpySession>();

  constructor(
    private readonly deps: SessionDeps,
    private readonly hooks: ScreenManagerHooks,
  ) {}

  start(serial: string): void {
    if (this.sessions.has(serial)) return;
    const session = new ScrcpySession(serial, this.deps, (event) => {
      if (event.type === "status" && (event.status === "stopped" || event.status === "error")) {
        if (this.sessions.get(serial) === session) this.sessions.delete(serial);
      }
      if (event.type === "clipboard") {
        this.hooks.onDeviceClipboard(serial, event.text);
        return;
      }
      this.hooks.emit(toScreenEvent(serial, event));
    });
    this.sessions.set(serial, session);
    void session.start();
  }

  stop(serial: string): void {
    this.sessions.get(serial)?.stop();
  }

  input(serial: string, input: ScreenInput): void {
    this.sessions.get(serial)?.input(input);
  }

  /** Puts PC clipboard text on the device and pastes it. Called only for the user's own paste. */
  paste(serial: string, text: string): void {
    if (text === "") return;
    this.sessions.get(serial)?.setClipboard(text, true);
  }

  stopAll(): void {
    for (const session of this.sessions.values()) session.stop();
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
