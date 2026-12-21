import { isReady } from "../shared/devices.js";
import { listDevices, type AdbRunner } from "./adb.js";
import { parseConnectOutput } from "./wifi.js";
import type { WifiDeviceStore } from "./wifi-store.js";

/** Delays after failed `adb connect` attempts, the last one repeating. */
export const WIFI_RECONNECT_DELAYS_MS = [2_000, 5_000, 15_000, 30_000, 60_000] as const;
/** How often Ghosthands checks that remembered Wi-Fi devices are still connected. */
export const WIFI_CHECK_INTERVAL_MS = 10_000;

export interface WifiReconnectorOptions {
  readonly runAdb: AdbRunner;
  readonly store: WifiDeviceStore;
  readonly now?: () => Date;
  readonly delaysMs?: readonly number[];
  readonly checkIntervalMs?: number;
  readonly onError?: (address: string, message: string) => void;
  readonly onConnected?: (address: string) => void;
  readonly log?: (line: string) => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Reconnects remembered Wi-Fi devices with `adb connect` on start and after drops.
 * Each enabled device backs off on its own; a ready device is left alone.
 */
export class WifiReconnector {
  private readonly now: () => Date;
  private readonly delaysMs: readonly number[];
  private readonly checkIntervalMs: number;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private busy = false;
  private pending = false;
  private readonly attempts = new Map<string, number>();
  private readonly nextAttemptAt = new Map<string, number>();

  constructor(private readonly options: WifiReconnectorOptions) {
    this.now = options.now ?? (() => new Date());
    this.delaysMs =
      options.delaysMs !== undefined && options.delaysMs.length > 0 ? options.delaysMs : WIFI_RECONNECT_DELAYS_MS;
    this.checkIntervalMs = options.checkIntervalMs ?? WIFI_CHECK_INTERVAL_MS;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.runCheck();
  }

  stop(): void {
    this.running = false;
    this.pending = false;
    this.clearTimer();
  }

  /** Resets backoff for one device and tries right away when the app is running. */
  retryNow(address: string): void {
    this.attempts.delete(address);
    this.nextAttemptAt.delete(address);
    if (!this.running) return;
    if (this.busy) this.pending = true;
    else this.arm(0);
  }

  /** Drops pending backoff for a device that was disabled or forgotten. */
  cancel(address: string): void {
    this.attempts.delete(address);
    this.nextAttemptAt.delete(address);
  }

  /** Runs one check immediately. Tests call this without timers; the app uses start(). */
  async checkNow(): Promise<void> {
    if (this.busy) {
      this.pending = true;
      return;
    }
    this.clearTimer();
    await this.runCheck();
  }

  private async runCheck(): Promise<void> {
    if (this.busy) {
      this.pending = true;
      return;
    }
    this.busy = true;
    this.clearTimer();
    try {
      const enabled = this.options.store.list().filter((device) => device.enabled);
      if (enabled.length > 0) {
        let devices;
        try {
          devices = await listDevices(this.options.runAdb);
        } catch (error) {
          const message = errorMessage(error);
          for (const record of enabled) this.noteFailure(record.address, message);
          return;
        }
        const ready = new Set(devices.filter(isReady).map((device) => device.serial));
        for (const record of enabled) {
          const address = record.address;
          if (ready.has(address)) {
            this.attempts.delete(address);
            this.nextAttemptAt.delete(address);
            if (record.lastError !== undefined) {
              this.options.store.setStatus(address, {
                lastConnectedAt: this.now().toISOString(),
                lastError: null,
              });
              this.options.onConnected?.(address);
              this.options.log?.(`Wi-Fi device ${address} is connected again.`);
            }
            continue;
          }
          if (!this.isDue(address)) continue;
          const outcome = await this.connect(address);
          if (outcome.ok) {
            this.attempts.delete(address);
            this.nextAttemptAt.delete(address);
            this.options.store.setStatus(address, {
              lastConnectedAt: this.now().toISOString(),
              lastError: null,
            });
            this.options.onConnected?.(address);
            this.options.log?.(`Connected to Wi-Fi device ${address}.`);
          } else {
            this.noteFailure(address, outcome.message);
          }
        }
      }
    } finally {
      this.busy = false;
      if (this.running) {
        if (this.pending) {
          this.pending = false;
          this.arm(0);
        } else {
          this.armNext();
        }
      }
    }
  }

  private isDue(address: string): boolean {
    const due = this.nextAttemptAt.get(address);
    return due === undefined || this.now().getTime() >= due;
  }

  private noteFailure(address: string, message: string): void {
    const attempt = (this.attempts.get(address) ?? 0) + 1;
    this.attempts.set(address, attempt);
    const delay = this.delaysMs[Math.min(attempt - 1, this.delaysMs.length - 1)] ?? 60_000;
    this.nextAttemptAt.set(address, this.now().getTime() + delay);
    this.options.store.setStatus(address, { lastError: message });
    this.options.onError?.(address, message);
    this.options.log?.(`Could not connect to Wi-Fi device ${address}: ${message} Retrying in ${delay} ms.`);
  }

  private async connect(address: string): Promise<{ readonly ok: boolean; readonly message: string }> {
    try {
      const output = await this.options.runAdb(["connect", address], { timeoutMs: 20_000 });
      const parsed = parseConnectOutput(output.toString("utf8"));
      return { ok: parsed.ok, message: parsed.message };
    } catch (error) {
      return { ok: false, message: errorMessage(error) };
    }
  }

  private armNext(): void {
    const nowMs = this.now().getTime();
    let delay = this.checkIntervalMs;
    for (const record of this.options.store.list()) {
      if (!record.enabled) continue;
      const due = this.nextAttemptAt.get(record.address);
      if (due !== undefined) delay = Math.min(delay, Math.max(0, due - nowMs));
    }
    this.arm(delay);
  }

  private arm(delayMs: number): void {
    if (!this.running) return;
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.runCheck();
    }, Math.max(0, delayMs));
  }

  private clearTimer(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }
}
