import { describe, expect, it, vi } from "vitest";
import type { Device } from "../shared/devices.js";
import type { AdbRunner } from "./adb.js";
import { buildDeviceHealth, DeviceHealthMonitor, parseBatteryDump, parseHealthScreen } from "./health.js";

const BATTERY = `Current Battery Service state:
  AC powered: false
  USB powered: true
  Wireless powered: false
  Max charging current: 500000
  Max charging voltage: 5000000
  Charge counter: 3100000
  status: 2
  health: 2
  present: true
  level: 85
  scale: 100
  voltage: 4200
  temperature: 295
  technology: Li-ion
`;

const POWER_AWAKE = `Power Manager State:
  mWakefulness=Awake
  mIsPowered=true
  mScreenOn=true
`;

const WINDOW_UNLOCKED = `WINDOW MANAGER WINDOWS (dumpsys window windows)
  mCurrentFocus=Window{abc123 u0 com.example.app/com.example.app.MainActivity}
  mFocusedApp=ActivityRecord{def456 u0 com.example.app/.MainActivity t42}
  isKeyguardShowing=false
`;

const WINDOW_LOCKED = `WINDOW MANAGER WINDOWS (dumpsys window windows)
  mCurrentFocus=Window{abc123 u0 com.android.systemui/com.android.systemui.keyguard.KeyguardStatusView}
  mFocusedApp=ActivityRecord{def456 u0 com.android.systemui/.keyguard.KeyguardService t1}
  isKeyguardShowing=true
`;

describe("parseBatteryDump", () => {
  it("reads a realistic dumpsys battery output, converting temperature from tenths", () => {
    expect(parseBatteryDump(BATTERY)).toEqual({ level: 85, temperatureCelsius: 29.5, charging: true });
  });

  it("handles a full battery, a different scale, CRLF and sub-zero temperatures", () => {
    const output =
      "Current Battery Service state:\n  AC powered: true\n  USB powered: false\n  status: 5\n  level: 50\r\n  scale: 200\r\n  temperature: -50\r\n";
    expect(parseBatteryDump(output)).toEqual({ level: 25, temperatureCelsius: -5, charging: true });
  });

  it("reads the powered flags when status is missing", () => {
    expect(parseBatteryDump("  AC powered: false\n  USB powered: false\n  Wireless powered: true\n  level: 40\n")).toEqual({
      level: 40,
      charging: true,
    });
    expect(parseBatteryDump("  AC powered: false\n  USB powered: false\n  level: 41\n  scale: 100\n")).toEqual({
      level: 41,
      charging: false,
    });
  });

  it("returns an empty battery when the output is missing or malformed", () => {
    expect(parseBatteryDump("")).toEqual({});
    expect(parseBatteryDump("error: no devices/emulators found\n")).toEqual({});
    expect(parseBatteryDump("  level: banana\n  temperature: \n")).toEqual({});
    expect(parseBatteryDump("  level: 140\n  scale: 100\n  temperature: 500\n")).toEqual({
      level: 100,
      temperatureCelsius: 50,
    });
  });
});

describe("parseHealthScreen", () => {
  it("reads wakefulness and lock state from dumpsys power and window", () => {
    expect(parseHealthScreen(POWER_AWAKE, WINDOW_UNLOCKED)).toEqual({ wakefulness: "Awake", locked: false });
    expect(parseHealthScreen("  mWakefulness=Asleep\n", WINDOW_LOCKED)).toEqual({
      wakefulness: "Asleep",
      locked: true,
    });
  });

  it("leaves fields out when the dumps don't contain them", () => {
    expect(parseHealthScreen("", "")).toEqual({});
  });
});

describe("buildDeviceHealth", () => {
  it("marks a ready USB device connected with battery and screen", () => {
    const device: Device = { serial: "SERIAL1", state: "device", model: "Pixel_8" };
    expect(
      buildDeviceHealth(device, {
        batteryOutput: BATTERY,
        powerOutput: POWER_AWAKE,
        windowOutput: WINDOW_UNLOCKED,
      }),
    ).toEqual({
      serial: "SERIAL1",
      state: "device",
      connected: true,
      transport: "usb",
      screen: { wakefulness: "Awake", locked: false },
      battery: { level: 85, temperatureCelsius: 29.5, charging: true },
    });
  });

  it("reports Wi-Fi and emulator transports and keeps the last error", () => {
    const wifi: Device = { serial: "192.168.1.20:5555", state: "device" };
    expect(buildDeviceHealth(wifi, {}, "The screen stopped.")).toMatchObject({
      transport: "wifi",
      connected: true,
      lastError: "The screen stopped.",
      screen: {},
      battery: {},
    });
    expect(buildDeviceHealth({ serial: "emulator-5554", state: "offline" }, {})).toMatchObject({
      transport: "emulator",
      connected: false,
      state: "offline",
    });
  });
});

describe("DeviceHealthMonitor", () => {
  it("runs dumpsys battery, power and window and combines the results", async () => {
    const calls: string[][] = [];
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      calls.push([...args]);
      const service = args[4];
      if (service === "battery") return Buffer.from(BATTERY);
      if (service === "power") return Buffer.from(POWER_AWAKE);
      if (service === "window") return Buffer.from(WINDOW_UNLOCKED);
      return Buffer.from("");
    });
    const monitor = new DeviceHealthMonitor(runAdb);
    const health = await monitor.check({ serial: "SERIAL1", state: "device" });
    expect(calls).toEqual([
      ["-s", "SERIAL1", "shell", "dumpsys", "battery"],
      ["-s", "SERIAL1", "shell", "dumpsys", "power"],
      ["-s", "SERIAL1", "shell", "dumpsys", "window"],
    ]);
    expect(health).toMatchObject({
      connected: true,
      transport: "usb",
      battery: { level: 85, temperatureCelsius: 29.5 },
      screen: { wakefulness: "Awake", locked: false },
    });
  });

  it("does not run adb for an offline device but still reports its last error", async () => {
    const runAdb = vi.fn<AdbRunner>(async () => Buffer.from(""));
    const monitor = new DeviceHealthMonitor(runAdb);
    monitor.noteError("SERIAL1", "The screen stopped.");
    const health = await monitor.check({ serial: "SERIAL1", state: "offline" });
    expect(runAdb).not.toHaveBeenCalled();
    expect(health).toMatchObject({ connected: false, lastError: "The screen stopped.", screen: {}, battery: {} });
    monitor.clearError("SERIAL1");
    expect((await monitor.check({ serial: "SERIAL1", state: "offline" })).lastError).toBeUndefined();
  });

  it("keeps the other reads when one dumpsys call fails and records the error", async () => {
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      const service = args[4];
      if (service === "battery") throw new Error("adb shell dumpsys battery timed out after 4000 ms.");
      if (service === "power") return Buffer.from(POWER_AWAKE);
      return Buffer.from(WINDOW_UNLOCKED);
    });
    const monitor = new DeviceHealthMonitor(runAdb);
    const health = await monitor.check({ serial: "SERIAL1", state: "device" });
    expect(health.battery).toEqual({});
    expect(health.screen).toEqual({ wakefulness: "Awake", locked: false });
    expect(health.lastError).toContain("timed out");
  });
});
