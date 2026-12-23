import {
  deviceOrientationSchema,
  orientationSettingsCommands,
  parseOrientationSettings,
  type DeviceOrientation,
} from "../shared/orientation.js";
import { serialSchema } from "../shared/actions/schemas.js";
import type { AdbRunner } from "./adb.js";

/** Full adb argument arrays for one orientation change, with the serial validated. */
export function buildOrientationCommands(
  serial: string,
  orientation: DeviceOrientation,
): { readonly settings: readonly (readonly string[])[]; readonly ignoreAppRequests: readonly string[] } {
  const prefix = ["-s", serialSchema.parse(serial), "shell"];
  const commands = orientationSettingsCommands(deviceOrientationSchema.parse(orientation));
  return {
    settings: commands.settings.map((args) => [...prefix, ...args]),
    ignoreAppRequests: [...prefix, ...commands.ignoreAppRequests],
  };
}

/** Reads and changes device orientation through adb. The phone holds the state, not the app. */
export class OrientationManager {
  constructor(private readonly runAdb: AdbRunner) {}

  /** The orientation the phone is set to right now. */
  async read(serial: string): Promise<DeviceOrientation> {
    const output = await this.runAdb(
      ["-s", serialSchema.parse(serial), "shell", "settings get system accelerometer_rotation; settings get system user_rotation"],
      { timeoutMs: 4000 },
    );
    return parseOrientationSettings(output.toString("utf8"));
  }

  async set(serial: string, orientation: DeviceOrientation): Promise<DeviceOrientation> {
    const commands = buildOrientationCommands(serial, orientation);
    for (const args of commands.settings) await this.runAdb(args, { timeoutMs: 4000 });
    try {
      await this.runAdb(commands.ignoreAppRequests, { timeoutMs: 4000 });
    } catch {
      // Older Android versions lack this command; apps that allow rotation still turn.
    }
    return orientation;
  }
}
