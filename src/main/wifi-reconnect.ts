import { isReady } from "../shared/devices.js";
import { findWifiServiceForSerial, isMdnsNameForSerial, type WifiDevice } from "../shared/wifi.js";
import { listDevices, type AdbRunner } from "./adb.js";
import { listMdnsServices } from "./connect/mdns.js";
import { parseConnectOutput, parseDeviceSerial } from "./wifi.js";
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

interface ConnectAttempt {
  readonly ok: boolean;
  readonly address: string;
  readonly message: string;
}

/**
 * Reconnects remembered Wi-Fi devices with `adb connect` on start and after drops.
 * When a device's saved address stops working but its hardware serial is known,
 * it looks the phone up in `adb mdns services` and moves the record to the new
 * address. Each enabled device backs off on its own; a ready device is left alone.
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
  private readonly serialAttempted = new Set<string>();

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
    this.serialAttempted.delete(address);
    if (!this.running) return;
    if (this.busy) this.pending = true;
    else this.arm(0);
  }

  /** Drops pending backoff for a device that was disabled or forgotten. */
  cancel(address: string): void {
    this.attempts.delete(address);
    this.nextAttemptAt.delete(address);
    this.serialAttempted.delete(address);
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
          const serial = record.serial;
          // Connecting by address as well would list the same phone twice.
          const readyByName =
            serial !== undefined && [...ready].some((name) => isMdnsNameForSerial(name, serial));
          if (ready.has(address) || readyByName) {
            this.attempts.delete(address);
            this.nextAttemptAt.delete(address);
            if (record.serial === undefined) await this.learnSerial(record);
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
          const outcome = await this.connect(record);
          if (outcome.ok) {
            this.attempts.delete(address);
            this.nextAttemptAt.delete(address);
            this.attempts.delete(outcome.address);
            this.nextAttemptAt.delete(outcome.address);
            let connectedAddress = outcome.address;
            if (connectedAddress !== address) {
              this.options.store.relocate(address, connectedAddress);
              this.options.log?.(`Wi-Fi device ${address} is now at ${connectedAddress}.`);
            }
            this.options.store.setStatus(connectedAddress, {
              lastConnectedAt: this.now().toISOString(),
              lastError: null,
            });
            this.options.onConnected?.(connectedAddress);
            this.options.log?.(`Connected to Wi-Fi device ${connectedAddress}.`);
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

  /** Tries the saved address first, then once more at the phone's current mDNS address. */
  private async connect(record: WifiDevice): Promise<ConnectAttempt> {
    const direct = await this.tryConnect(record.address);
    if (direct.ok) return { ok: true, address: record.address, message: direct.message };
    if (record.serial !== undefined) {
      const found = await this.findCurrentAddress(record.serial);
      if (found !== undefined && found !== record.address) {
        const retry = await this.tryConnect(found);
        if (retry.ok) return { ok: true, address: found, message: retry.message };
      }
    }
    return { ok: false, address: record.address, message: direct.message };
  }

  private async tryConnect(address: string): Promise<{ readonly ok: boolean; readonly message: string }> {
    try {
      const output = await this.options.runAdb(["connect", address], { timeoutMs: 20_000 });
      const parsed = parseConnectOutput(output.toString("utf8"));
      return { ok: parsed.ok, message: parsed.message };
    } catch (error) {
      return { ok: false, message: errorMessage(error) };
    }
  }

  private async findCurrentAddress(serial: string): Promise<string | undefined> {
    const result = await listMdnsServices(this.options.runAdb);
    if (!result.ok) return undefined;
    return findWifiServiceForSerial(result.services, serial)?.address;
  }

  /**
   * Asks a connected phone for its hardware serial so later reconnects survive a
   * changed port. Also folds a stale duplicate record for the same phone into
   * the record at the live address.
   */
  private async learnSerial(record: WifiDevice): Promise<void> {
    const address = record.address;
    if (this.serialAttempted.has(address)) return;
    this.serialAttempted.add(address);
    let output: string;
    try {
      output = (
        await this.options.runAdb(["-s", address, "shell", "getprop", "ro.serialno"], { timeoutMs: 8000 })
      ).toString("utf8");
    } catch {
      // The phone may be busy; ask again at the next check.
      this.serialAttempted.delete(address);
      return;
    }
    const serial = parseDeviceSerial(output);
    if (serial === undefined) return;
    this.options.store.setSerial(address, serial);
    const duplicate = this.options.store
      .list()
      .find((device) => device.address !== address && device.serial === serial);
    if (duplicate !== undefined) {
      this.options.store.relocate(duplicate.address, address);
      this.attempts.delete(duplicate.address);
      this.nextAttemptAt.delete(duplicate.address);
      this.serialAttempted.delete(duplicate.address);
      this.options.log?.(`Wi-Fi device ${duplicate.address} is now at ${address}.`);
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
