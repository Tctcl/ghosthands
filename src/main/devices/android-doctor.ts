import { connectionKind, isReady, type Device, type DeviceDoctor, type DoctorCheck, type DoctorFixOutcome, type DoctorTarget } from "../../shared/devices.js";
import type { ConnectActionOutcome } from "../../shared/connect.js";
import { listDevices, type AdbRunner } from "../adb.js";

/** Android doctor checks and fixes. Reads adb output; tests inject a fake adb runner. */

export const ANDROID_FIX_STAY_AWAKE = "android_stay_awake";
export const ANDROID_FIX_ANIMATION_SCALES = "android_animation_scales";
export const ANDROID_FIX_WIFI_ADB = "android_wifi_adb";

export const ANDROID_DOCTOR_CHECK_IDS = [
  "android_usb_debugging",
  "android_stay_awake",
  "android_animation_scales",
  "android_wifi_adb",
] as const;

export interface AndroidDoctorSettings {
  readonly stayAwake?: string;
  readonly windowAnimationScale?: string;
  readonly transitionAnimationScale?: string;
  readonly animatorDurationScale?: string;
  readonly error?: string;
}

export function parseSettingInteger(output: string | undefined): number | undefined {
  if (output === undefined) return undefined;
  const text = output.trim();
  if (!/^-?\d+$/.test(text)) return undefined;
  const value = Number.parseInt(text, 10);
  return Number.isFinite(value) ? value : undefined;
}

export function parseSettingFloat(output: string | undefined): number | undefined {
  if (output === undefined) return undefined;
  const text = output.trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return undefined;
  const value = Number.parseFloat(text);
  return Number.isFinite(value) ? value : undefined;
}

function notReadyChecks(device: Device): DoctorCheck[] {
  const explanation =
    device.state === "unauthorized"
      ? "USB debugging is not authorized. Unlock the phone, tap Allow on the USB debugging prompt, then run the check again."
      : `The phone is ${device.state}, not ready. Reconnect it, allow USB debugging, then try again.`;
  return [
    {
      id: "android_usb_debugging",
      title: "USB debugging authorized",
      status: "fail",
      explanation,
    },
    {
      id: "android_stay_awake",
      title: "Stay awake while charging",
      status: "fail",
      explanation: "Connect and authorize the phone first, then run the check again.",
    },
    {
      id: "android_animation_scales",
      title: "Animation scales",
      status: "fail",
      explanation: "Connect and authorize the phone first, then run the check again.",
    },
    {
      id: "android_wifi_adb",
      title: "adb over Wi-Fi available",
      status: "fail",
      explanation: "Connect and authorize the phone first, then run the check again.",
    },
  ];
}

export function buildAndroidDoctorChecks(device: Device, settings: AndroidDoctorSettings = {}): DoctorCheck[] {
  if (!isReady(device)) return notReadyChecks(device);
  const checks: DoctorCheck[] = [
    {
      id: "android_usb_debugging",
      title: "USB debugging authorized",
      status: "ok",
      explanation: "USB debugging is authorized and adb can reach the phone.",
    },
  ];

  const stayAwake = parseSettingInteger(settings.stayAwake);
  if (stayAwake === undefined) {
    checks.push({
      id: "android_stay_awake",
      title: "Stay awake while charging",
      status: "warn",
      explanation:
        settings.error === undefined
          ? "Could not read stay_on_while_plugged_in. Check Developer options on the phone."
          : `Could not read the stay awake setting: ${settings.error}`,
      fixActionId: ANDROID_FIX_STAY_AWAKE,
    });
  } else if ((stayAwake & 7) !== 0) {
    checks.push({
      id: "android_stay_awake",
      title: "Stay awake while charging",
      status: "ok",
      explanation: "Stay awake while charging is on, so the screen stays on while plugged in.",
    });
  } else {
    checks.push({
      id: "android_stay_awake",
      title: "Stay awake while charging",
      status: "warn",
      explanation: "Stay awake while charging is off, so the phone can sleep during long tasks.",
      fixActionId: ANDROID_FIX_STAY_AWAKE,
    });
  }

  const scales = [
    parseSettingFloat(settings.windowAnimationScale),
    parseSettingFloat(settings.transitionAnimationScale),
    parseSettingFloat(settings.animatorDurationScale),
  ];
  if (scales.some((scale) => scale === undefined)) {
    checks.push({
      id: "android_animation_scales",
      title: "Animation scales",
      status: "warn",
      explanation:
        settings.error === undefined
          ? "Could not read the animation scales. Check Developer options on the phone."
          : `Could not read the animation scales: ${settings.error}`,
      fixActionId: ANDROID_FIX_ANIMATION_SCALES,
    });
  } else if (scales.every((scale) => scale === 0)) {
    checks.push({
      id: "android_animation_scales",
      title: "Animation scales",
      status: "ok",
      explanation: "Animation scales are off, so taps and tests are faster and steadier.",
    });
  } else {
    checks.push({
      id: "android_animation_scales",
      title: "Animation scales",
      status: "warn",
      explanation: "Animation scales are on. Setting them to 0 makes automation faster and steadier.",
      fixActionId: ANDROID_FIX_ANIMATION_SCALES,
    });
  }

  const wifi = connectionKind(device) === "wifi";
  checks.push(
    wifi
      ? {
          id: "android_wifi_adb",
          title: "adb over Wi-Fi available",
          status: "ok",
          explanation: "The phone is connected over Wi-Fi, so the USB cable is not needed.",
        }
      : {
          id: "android_wifi_adb",
          title: "adb over Wi-Fi available",
          status: "warn",
          explanation: "The phone is connected over USB. Switch to Wi-Fi to unplug it and keep adb working.",
          fixActionId: ANDROID_FIX_WIFI_ADB,
        },
  );
  return checks;
}

export interface AndroidDoctorOptions {
  readonly timeoutMs?: number;
  readonly switchToWifi?: (serial: string) => Promise<ConnectActionOutcome>;
}

export class AndroidDoctor implements DeviceDoctor {
  readonly kind = "android" as const;
  private readonly timeoutMs: number;

  constructor(
    private readonly runAdb: AdbRunner,
    private readonly options: AndroidDoctorOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 4_000;
  }

  private async deviceFor(target: DoctorTarget): Promise<Device> {
    const devices = await listDevices(this.runAdb);
    const device = devices.find((item) => item.serial === target.id);
    if (device === undefined) {
      throw new Error(`No Android device ${target.id}. Call list_devices to see what is connected.`);
    }
    return device;
  }

  private async readSettings(serial: string): Promise<AndroidDoctorSettings> {
    const keys = [
      ["stayAwake", "stay_on_while_plugged_in"],
      ["windowAnimationScale", "window_animation_scale"],
      ["transitionAnimationScale", "transition_animation_scale"],
      ["animatorDurationScale", "animator_duration_scale"],
    ] as const;
    const results = await Promise.allSettled(
      keys.map(([, key]) =>
        this.runAdb(["-s", serial, "shell", "settings", "get", "global", key], { timeoutMs: this.timeoutMs }),
      ),
    );
    const values: { stayAwake?: string; windowAnimationScale?: string; transitionAnimationScale?: string; animatorDurationScale?: string; error?: string } = {};
    let firstError: string | undefined;
    results.forEach((result, index) => {
      const entry = keys[index];
      if (entry === undefined) return;
      if (result.status === "fulfilled") {
        values[entry[0]] = result.value.toString("utf8").trim();
      } else if (firstError === undefined) {
        firstError = result.reason instanceof Error ? result.reason.message : String(result.reason);
      }
    });
    if (firstError !== undefined) values.error = firstError;
    return values;
  }

  async checks(target: DoctorTarget): Promise<readonly DoctorCheck[]> {
    const device = await this.deviceFor(target);
    if (!isReady(device)) return buildAndroidDoctorChecks(device);
    const settings = await this.readSettings(device.serial);
    return buildAndroidDoctorChecks(device, settings);
  }

  async runCheck(target: DoctorTarget, checkId: string): Promise<DoctorCheck> {
    const checks = await this.checks(target);
    const check = checks.find((item) => item.id === checkId);
    if (check === undefined) {
      throw new Error(`Unknown Android check ${checkId}. Use doctor_list to see the check ids.`);
    }
    return check;
  }

  async applyFix(target: DoctorTarget, fixActionId: string): Promise<DoctorFixOutcome> {
    let device: Device;
    try {
      device = await this.deviceFor(target);
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
    if (!isReady(device)) {
      return {
        ok: false,
        message: `${device.serial} is ${device.state}, not ready. Authorize USB debugging on the phone first, then try again.`,
      };
    }
    const serial = device.serial;
    try {
      switch (fixActionId) {
        case ANDROID_FIX_STAY_AWAKE: {
          await this.runAdb(["-s", serial, "shell", "settings", "put", "global", "stay_on_while_plugged_in", "7"], {
            timeoutMs: this.timeoutMs,
          });
          const checks = await this.checks(target);
          return { ok: true, message: "Turned on Stay awake while charging.", checks };
        }
        case ANDROID_FIX_ANIMATION_SCALES: {
          for (const key of ["window_animation_scale", "transition_animation_scale", "animator_duration_scale"]) {
            await this.runAdb(["-s", serial, "shell", "settings", "put", "global", key, "0"], {
              timeoutMs: this.timeoutMs,
            });
          }
          const checks = await this.checks(target);
          return { ok: true, message: "Set the animation scales to 0.", checks };
        }
        case ANDROID_FIX_WIFI_ADB: {
          if (this.options.switchToWifi === undefined) {
            return { ok: false, message: "Switching to Wi-Fi is not available in this Ghosthands build." };
          }
          const outcome = await this.options.switchToWifi(serial);
          if (!outcome.ok) {
            return { ok: false, message: outcome.error ?? "Could not switch the phone to Wi-Fi." };
          }
          return { ok: true, message: outcome.message ?? "Switched the phone to Wi-Fi." };
        }
        default:
          return { ok: false, message: `Unknown Android fix ${fixActionId}. Use doctor_list to see the fix ids.` };
      }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  }
}
