import { MAIN_DISPLAY, type ScreenEvent } from "../shared/screen.js";

/**
 * Android stops a mirrored picture when the phone's screen goes off, and some phones don't start it again when the
 * screen comes back. This watches the phones whose main screen is shown, says when their screen is off, and starts
 * the picture again after every wake.
 */

export interface PowerReading {
  readonly on: boolean;
  /** When the phone last woke, on its own clock. Catches an off and on between two checks. */
  readonly wokeAt: number | undefined;
}

/** The lines `parsePowerReading` needs, picked out on the phone so the whole dump isn't sent to the PC. */
export const POWER_READING_COMMAND = "dumpsys power | grep -E 'mWakefulness=|mLastWakeTime='";

export function parsePowerReading(output: string): PowerReading | undefined {
  const wakefulness = /\bmWakefulness=(Awake|Asleep|Dozing|Dreaming)\b/.exec(output)?.[1];
  if (wakefulness === undefined) return undefined;
  const woke = /\bmLastWakeTime=(\d+)/.exec(output)?.[1];
  return {
    on: wakefulness === "Awake" || wakefulness === "Dreaming",
    wokeAt: woke === undefined ? undefined : Number(woke),
  };
}

export interface ScreenPowerHooks {
  readonly read: (serial: string) => Promise<PowerReading | undefined>;
  /** The phone's own screen went off or came back. */
  readonly changed: (serial: string, on: boolean) => void;
  /** Asks the running stream for a fresh picture. */
  readonly refresh: (serial: string) => void;
  /** Starts a new stream, when a fresh picture never came. */
  readonly restart: (serial: string) => void;
  readonly now?: () => number;
}

/** Moving pictures prove the screen is on, so the phone is asked only after this long without one. */
const QUIET_MS = 1_500;
const CHECK_ON_MS = 2_000;
const CHECK_OFF_MS = 1_000;
const REFRESH_TIMEOUT_MS = 3_000;
export const POWER_TICK_MS = 500;

interface Watched {
  pictureAt: number;
  nextCheckAt: number;
  on: boolean;
  wokeAt: number | undefined;
  checking: boolean;
  /** Set while waiting for the fresh picture. */
  refreshedAt: number | undefined;
}

export class ScreenPowerWatch {
  private readonly watched = new Map<string, Watched>();
  private readonly now: () => number;

  constructor(private readonly hooks: ScreenPowerHooks) {
    this.now = hooks.now ?? Date.now;
  }

  /** Follows every screen event the window gets. */
  note(event: ScreenEvent): void {
    if (event.display !== MAIN_DISPLAY) return;
    if (event.kind === "frame") {
      const state = this.watched.get(event.serial);
      if (state === undefined) return;
      state.pictureAt = this.now();
      state.refreshedAt = undefined;
      // The first check comes as soon as the pictures stop.
      if (state.on) state.nextCheckAt = 0;
      return;
    }
    if (event.kind !== "status") return;
    if (event.status !== "running") {
      this.watched.delete(event.serial);
      return;
    }
    const known = this.watched.get(event.serial);
    if (known !== undefined) {
      // A window that opened later has missed that the screen is off.
      if (!known.on) this.hooks.changed(event.serial, false);
      return;
    }
    this.watched.set(event.serial, {
      pictureAt: 0,
      nextCheckAt: 0,
      on: true,
      wokeAt: undefined,
      checking: false,
      refreshedAt: undefined,
    });
  }

  /** Call every POWER_TICK_MS. */
  async tick(): Promise<void> {
    await Promise.all([...this.watched].map(([serial, state]) => this.check(serial, state)));
  }

  private async check(serial: string, state: Watched): Promise<void> {
    const now = this.now();
    if (state.on && state.refreshedAt !== undefined && now - state.refreshedAt >= REFRESH_TIMEOUT_MS) {
      state.refreshedAt = undefined;
      this.hooks.restart(serial);
      return;
    }
    if (state.checking || now < state.nextCheckAt) return;
    if (state.on && now - state.pictureAt < QUIET_MS) return;
    state.checking = true;
    let reading: PowerReading | undefined;
    try {
      reading = await this.hooks.read(serial);
    } catch {
      reading = undefined;
    }
    state.checking = false;
    if (this.watched.get(serial) !== state) return;
    state.nextCheckAt = this.now() + (state.on ? CHECK_ON_MS : CHECK_OFF_MS);
    if (reading === undefined) return;
    const wokeAgain = state.wokeAt !== undefined && reading.wokeAt !== undefined && reading.wokeAt !== state.wokeAt;
    const wasOn = state.on;
    state.on = reading.on;
    state.wokeAt = reading.wokeAt;
    if (wasOn !== reading.on) this.hooks.changed(serial, reading.on);
    if (reading.on && (!wasOn || wokeAgain)) {
      state.refreshedAt = this.now();
      this.hooks.refresh(serial);
    }
    if (!reading.on) state.refreshedAt = undefined;
  }
}
