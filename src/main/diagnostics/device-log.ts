import { connectionKind, type Device } from "../../shared/devices.js";

export type DeviceConnectionLabel = "USB" | "Wi-Fi" | "Emulator";

interface SeenDevice {
  readonly model: string;
  readonly connection: DeviceConnectionLabel;
  readonly state: string;
}

export function deviceConnectionLabel(device: Device): DeviceConnectionLabel {
  const kind = connectionKind(device);
  if (kind === "wifi") return "Wi-Fi";
  if (kind === "emulator") return "Emulator";
  return "USB";
}

export function deviceModelLabel(device: Device): string {
  if (device.model === undefined || device.model.trim() === "") return "Unknown phone";
  return device.model.replaceAll("_", " ");
}

function describe(device: SeenDevice): string {
  return `${device.model} (${device.connection}, ${device.state})`;
}

/**
 * Turns each polled device list into milestone log lines: connected, state
 * changed and gone. Only model, connection and adb state are logged.
 */
export class DeviceMilestoneLog {
  private previous = new Map<string, SeenDevice>();

  constructor(private readonly log: (message: string) => void) {}

  observe(devices: readonly Device[]): void {
    const current = new Map<string, SeenDevice>();
    for (const device of devices) {
      current.set(device.serial, {
        model: deviceModelLabel(device),
        connection: deviceConnectionLabel(device),
        state: device.state,
      });
    }
    for (const [serial, next] of current) {
      const before = this.previous.get(serial);
      if (before === undefined) {
        this.log(`Device connected: ${describe(next)}`);
      } else if (before.state !== next.state || before.model !== next.model || before.connection !== next.connection) {
        this.log(`Device state changed: ${before.model} (${before.connection}): ${before.state} -> ${next.state}`);
      }
    }
    for (const [serial, before] of this.previous) {
      if (!current.has(serial)) this.log(`Device gone: ${describe(before)}`);
    }
    this.previous = current;
  }

  reset(): void {
    this.previous = new Map();
  }
}
