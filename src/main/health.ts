import { connectionKind, isReady, type Device } from "../shared/devices.js";
import type { BatteryHealth, DeviceHealth, HealthWakefulness, ScreenHealth } from "../shared/health.js";
import type { AdbRunner } from "./adb.js";
import { parseKeyguardShowing, parseWakefulness } from "./screen-state.js";

/** Reads battery level and temperature from `adb shell dumpsys battery`. */
export function parseBatteryDump(output: string): BatteryHealth {
  let levelRaw: number | undefined;
  let scale: number | undefined;
  let temperatureRaw: number | undefined;
  let status: number | undefined;
  let powered = false;
  let sawPowered = false;

  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*(level|scale|temperature|status):\s*(-?\d+)\s*$/.exec(line);
    if (match !== null) {
      const key = match[1];
      const value = Number.parseInt(match[2] ?? "", 10);
      if (!Number.isFinite(value)) continue;
      if (key === "level") levelRaw = value;
      else if (key === "scale") scale = value;
      else if (key === "temperature") temperatureRaw = value;
      else if (key === "status") status = value;
      continue;
    }
    const power = /^\s*(?:AC|USB|Wireless) powered:\s*(true|false)\s*$/i.exec(line);
    if (power !== null) {
      sawPowered = true;
      if (power[1]?.toLowerCase() === "true") powered = true;
    }
  }

  let level: number | undefined;
  if (levelRaw !== undefined) {
    const percent = scale !== undefined && scale > 0 ? (levelRaw / scale) * 100 : levelRaw;
    if (Number.isFinite(percent)) {
      level = Math.min(100, Math.max(0, Math.round(percent)));
    }
  }

  const temperatureCelsius = temperatureRaw === undefined ? undefined : Math.round(temperatureRaw) / 10;
  let charging: boolean | undefined;
  if (status !== undefined) charging = status === 2 || status === 5;
  else if (sawPowered) charging = powered;

  return {
    ...(level === undefined ? {} : { level }),
    ...(temperatureCelsius === undefined ? {} : { temperatureCelsius }),
    ...(charging === undefined ? {} : { charging }),
  };
}

/** Screen wake and lock state from `dumpsys power` and `dumpsys window`. */
export function parseHealthScreen(powerOutput: string, windowOutput: string): ScreenHealth {
  const wakefulness: HealthWakefulness | undefined = parseWakefulness(powerOutput);
  const locked = parseKeyguardShowing(windowOutput);
  return {
    ...(wakefulness === undefined ? {} : { wakefulness }),
    ...(locked === undefined ? {} : { locked }),
  };
}

export interface HealthReads {
  readonly batteryOutput?: string;
  readonly powerOutput?: string;
  readonly windowOutput?: string;
  readonly error?: string;
}

/** Builds one device's health from adb output, pure so tests need no device. */
export function buildDeviceHealth(device: Device, reads: HealthReads = {}, lastError?: string): DeviceHealth {
  const battery = reads.batteryOutput === undefined ? {} : parseBatteryDump(reads.batteryOutput);
  const screen =
    reads.powerOutput === undefined && reads.windowOutput === undefined
      ? {}
      : parseHealthScreen(reads.powerOutput ?? "", reads.windowOutput ?? "");
  const error = reads.error ?? lastError;
  return {
    serial: device.serial,
    state: device.state,
    connected: isReady(device),
    transport: connectionKind(device),
    screen,
    battery,
    ...(error === undefined || error === "" ? {} : { lastError: error }),
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Checks device health through adb and remembers the last error seen per device.
 * Screen sessions and Wi-Fi reconnects report their errors here too.
 */
export class DeviceHealthMonitor {
  private readonly lastErrors = new Map<string, string>();

  constructor(
    private readonly runAdb: AdbRunner,
    private readonly timeoutMs = 4000,
  ) {}

  noteError(serial: string, message: string): void {
    if (message.trim() !== "") this.lastErrors.set(serial, message.trim());
  }

  clearError(serial: string): void {
    this.lastErrors.delete(serial);
  }

  lastError(serial: string): string | undefined {
    return this.lastErrors.get(serial);
  }

  async check(device: Device): Promise<DeviceHealth> {
    if (!isReady(device)) {
      return buildDeviceHealth(device, {}, this.lastErrors.get(device.serial));
    }
    const [battery, power, window] = await Promise.allSettled([
      this.runAdb(["-s", device.serial, "shell", "dumpsys", "battery"], { timeoutMs: this.timeoutMs }),
      this.runAdb(["-s", device.serial, "shell", "dumpsys", "power"], { timeoutMs: this.timeoutMs }),
      this.runAdb(["-s", device.serial, "shell", "dumpsys", "window"], { timeoutMs: this.timeoutMs }),
    ]);
    const failures = [battery, power, window]
      .filter((result): result is PromiseRejectedResult => result.status === "rejected")
      .map((result) => errorMessage(result.reason));
    const firstFailure = failures[0];
    if (firstFailure !== undefined) this.noteError(device.serial, firstFailure);
    const text = (result: PromiseSettledResult<Buffer>): string | undefined =>
      result.status === "fulfilled" ? result.value.toString("utf8") : undefined;
    const batteryOutput = text(battery);
    const powerOutput = text(power);
    const windowOutput = text(window);
    return buildDeviceHealth(
      device,
      {
        ...(batteryOutput === undefined ? {} : { batteryOutput }),
        ...(powerOutput === undefined ? {} : { powerOutput }),
        ...(windowOutput === undefined ? {} : { windowOutput }),
        ...(firstFailure === undefined ? {} : { error: firstFailure }),
      },
      this.lastErrors.get(device.serial),
    );
  }

  async checkAll(devices: readonly Device[]): Promise<DeviceHealth[]> {
    return Promise.all(devices.map((device) => this.check(device)));
  }
}
