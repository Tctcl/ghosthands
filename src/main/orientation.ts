import {
  DEFAULT_DEVICE_ORIENTATION,
  deviceOrientationSchema,
  orientationSettingsCommands,
  type DeviceOrientation,
} from "../shared/orientation.js";
import { serialSchema } from "../shared/actions/schemas.js";
import type { AdbRunner } from "./adb.js";

/** Full adb argument arrays for one orientation change, with the serial validated. */
export function buildOrientationCommands(
  serial: string,
  orientation: DeviceOrientation,
): readonly (readonly string[])[] {
  const validSerial = serialSchema.parse(serial);
  const validOrientation = deviceOrientationSchema.parse(orientation);
  return orientationSettingsCommands(validOrientation).map((args) => [
    "-s",
    validSerial,
    "shell",
    ...args,
  ]);
}

/** Tracks the last successfully applied orientation per device and sends it through adb. */
export class OrientationManager {
  private readonly bySerial = new Map<string, DeviceOrientation>();

  constructor(private readonly runAdb: AdbRunner) {}

  /** The last orientation applied to this device, or auto when unknown. */
  state(serial: string): DeviceOrientation {
    return this.bySerial.get(serial) ?? DEFAULT_DEVICE_ORIENTATION;
  }

  /** Applies the orientation with adb. The stored state only changes after every command succeeds. */
  async set(serial: string, orientation: DeviceOrientation): Promise<DeviceOrientation> {
    const commands = buildOrientationCommands(serial, orientation);
    for (const args of commands) {
      await this.runAdb(args, { timeoutMs: 4000 });
    }
    this.bySerial.set(serial, orientation);
    return orientation;
  }
}
