import { describe, expect, it, vi } from "vitest";
import type { ConnectActionOutcome } from "../../shared/connect.js";
import type { AdbRunner } from "../adb.js";
import {
  ANDROID_FIX_ANIMATION_SCALES,
  ANDROID_FIX_STAY_AWAKE,
  ANDROID_FIX_WIFI_ADB,
  AndroidDoctor,
  buildAndroidDoctorChecks,
  parseSettingFloat,
  parseSettingInteger,
} from "./android-doctor.js";

const DEVICE = { serial: "ABC123", state: "device" };

describe("Android doctor", () => {
  it("parses settings and builds ok/warn checks", () => {
    expect(parseSettingInteger("7\n")).toBe(7);
    expect(parseSettingFloat("0.0\n")).toBe(0);
    expect(parseSettingInteger("null")).toBeUndefined();
    const checks = buildAndroidDoctorChecks(
      DEVICE,
      {
        stayAwake: "0",
        windowAnimationScale: "1.0",
        transitionAnimationScale: "1.0",
        animatorDurationScale: "1.0",
      },
    );
    expect(checks.map((check) => [check.id, check.status])).toEqual([
      ["android_usb_debugging", "ok"],
      ["android_stay_awake", "warn"],
      ["android_animation_scales", "warn"],
      ["android_wifi_adb", "warn"],
    ]);
    expect(checks.find((check) => check.id === "android_stay_awake")?.fixActionId).toBe(ANDROID_FIX_STAY_AWAKE);
    expect(checks.find((check) => check.id === "android_animation_scales")?.fixActionId).toBe(
      ANDROID_FIX_ANIMATION_SCALES,
    );
    expect(checks.find((check) => check.id === "android_wifi_adb")?.fixActionId).toBe(ANDROID_FIX_WIFI_ADB);

    const wifi = buildAndroidDoctorChecks(
      { serial: "192.168.1.20:5555", state: "device" },
      {
        stayAwake: "7",
        windowAnimationScale: "0",
        transitionAnimationScale: "0.0",
        animatorDurationScale: "0",
      },
    );
    expect(wifi.every((check) => check.status === "ok")).toBe(true);
  });

  it("reports an unauthorized phone as a failed USB debugging check", () => {
    const checks = buildAndroidDoctorChecks({ serial: "ABC123", state: "unauthorized" });
    expect(checks[0]).toMatchObject({ id: "android_usb_debugging", status: "fail" });
    expect(checks[0]?.explanation).toContain("Allow");
  });

  function fakeAdb(options: { state?: string; settings?: Record<string, string> } = {}) {
    const state = options.state ?? "device";
    const settings: Record<string, string> = {
      stay_on_while_plugged_in: "0",
      window_animation_scale: "1.0",
      transition_animation_scale: "1.0",
      animator_duration_scale: "1.0",
    };
    if (options.settings !== undefined) Object.assign(settings, options.settings);
    const calls: string[][] = [];
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      calls.push([...args]);
      if (args[0] === "devices") {
        return Buffer.from(`List of devices attached\nABC123 ${state}\n`);
      }
      if (args[3] === "settings" && args[4] === "get") {
        return Buffer.from(`${settings[args[6] ?? ""] ?? "null"}\n`);
      }
      if (args[3] === "settings" && args[4] === "put") {
        settings[args[6] ?? ""] = args[7] ?? "";
        return Buffer.from("");
      }
      return Buffer.from("");
    });
    return { runAdb, calls, settings };
  }

  it("runs checks through adb and applies settings fixes that update the checks", async () => {
    const adb = fakeAdb();
    const doctor = new AndroidDoctor(adb.runAdb);
    const target = { kind: "android" as const, id: "ABC123" };
    const checks = await doctor.checks(target);
    expect(checks.find((check) => check.id === "android_stay_awake")?.status).toBe("warn");
    const one = await doctor.runCheck(target, "android_animation_scales");
    expect(one.status).toBe("warn");
    const fixedStay = await doctor.applyFix(target, ANDROID_FIX_STAY_AWAKE);
    expect(fixedStay).toMatchObject({ ok: true });
    expect(adb.settings["stay_on_while_plugged_in"]).toBe("7");
    expect(fixedStay.checks?.find((check) => check.id === "android_stay_awake")?.status).toBe("ok");
    const fixedAnim = await doctor.applyFix(target, ANDROID_FIX_ANIMATION_SCALES);
    expect(fixedAnim).toMatchObject({ ok: true });
    expect(adb.settings["window_animation_scale"]).toBe("0");
    expect(fixedAnim.checks?.find((check) => check.id === "android_animation_scales")?.status).toBe("ok");
    await expect(doctor.runCheck(target, "nope")).rejects.toThrow(/Unknown Android check/);
  });

  it("refuses fixes on an unauthorized phone and switches to Wi-Fi through the callback", async () => {
    const unauthorized = fakeAdb({ state: "unauthorized" });
    const doctor = new AndroidDoctor(unauthorized.runAdb);
    const outcome = await doctor.applyFix({ kind: "android", id: "ABC123" }, ANDROID_FIX_STAY_AWAKE);
    expect(outcome).toMatchObject({ ok: false });
    expect(outcome.message).toContain("unauthorized");

    const adb = fakeAdb();
    const switchToWifi = vi.fn<(serial: string) => Promise<ConnectActionOutcome>>(async () => ({
      ok: true,
      message: "Switched to Wi-Fi.",
      serial: "192.168.1.20:5555",
      raw: "",
    }));
    const wifiDoctor = new AndroidDoctor(adb.runAdb, { switchToWifi });
    const wifi = await wifiDoctor.applyFix({ kind: "android", id: "ABC123" }, ANDROID_FIX_WIFI_ADB);
    expect(wifi).toEqual({ ok: true, message: "Switched to Wi-Fi." });
    expect(switchToWifi).toHaveBeenCalledWith("ABC123");
  });
});
