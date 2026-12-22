import { parsePhoneAudioRoute, type PhoneAudioRoute } from "../../shared/audio.js";
import type { AdbRunner } from "../adb.js";

export interface PhoneRouteDeps {
  readonly runAdb: AdbRunner;
  readonly serial: string;
}

/**
 * Reads the phone's active audio route through adb. One dumpsys can fail on
 * older builds, so the other still contributes; only a complete failure throws.
 */
export async function readPhoneAudioRoute(deps: PhoneRouteDeps): Promise<PhoneAudioRoute> {
  const errors: string[] = [];
  let audio = "";
  let bluetooth = "";
  try {
    audio = (await deps.runAdb(["-s", deps.serial, "shell", "dumpsys", "audio"], { timeoutMs: 8_000 })).toString("utf8");
  } catch (error) {
    errors.push(`dumpsys audio: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    bluetooth = (
      await deps.runAdb(["-s", deps.serial, "shell", "dumpsys", "bluetooth_manager"], { timeoutMs: 8_000 })
    ).toString("utf8");
  } catch (error) {
    errors.push(`dumpsys bluetooth_manager: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (errors.length === 2) {
    throw new Error(`Could not read the phone's audio route. ${errors.join(" ")}`);
  }
  return parsePhoneAudioRoute(audio, bluetooth);
}
