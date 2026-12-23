import { describe, expect, it } from "vitest";
import {
  GOOGLE_USB_DRIVER_URL,
  diagnoseConnection,
  type ConnectionCheckInput,
} from "./connection.js";

function input(overrides: Partial<ConnectionCheckInput> = {}): ConnectionCheckInput {
  return {
    devices: [],
    wifiDevices: [],
    platform: "win32",
    ...overrides,
  };
}

describe("diagnoseConnection", () => {
  it("explains a missing or broken adb with download and ADB_PATH steps", () => {
    const diagnostics = diagnoseConnection(
      input({
        adbError: "adb was not found. Install Android platform tools, or set ADB_PATH to adb's full path.",
        devices: [{ serial: "SERIAL1", state: "device" }],
        wifiDevices: [{ address: "192.168.1.20:5555", enabled: true }],
      }),
    );
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ id: "adb_missing", title: "adb isn't working" });
    expect(diagnostics[0]?.steps.join(" ")).toContain("Download adb");
    expect(diagnostics[0]?.steps.join(" ")).toContain("ADB_PATH");
    expect(diagnostics[0]?.link?.url).toBe("https://developer.android.com/tools/releases/platform-tools");
  });

  it("explains unauthorized phones with re-plug and revoke steps", () => {
    const diagnostics = diagnoseConnection(
      input({ devices: [{ serial: "SERIAL1", state: "unauthorized", model: "Pixel_8" }] }),
    );
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ id: "unauthorized", serial: "SERIAL1" });
    expect(diagnostics[0]?.title).toContain("Pixel 8");
    expect(diagnostics[0]?.steps.join(" ")).toContain("Revoke USB debugging authorizations");
    expect(diagnostics[0]?.steps.join(" ")).toContain("Allow");
  });

  it("explains offline USB devices and gives Wi-Fi a network step", () => {
    const usb = diagnoseConnection(input({ devices: [{ serial: "SERIAL1", state: "offline" }] }));
    expect(usb).toHaveLength(1);
    expect(usb[0]).toMatchObject({ id: "offline", serial: "SERIAL1" });
    expect(usb[0]?.steps.join(" ")).toContain("Re-plug the USB cable");

    const wifi = diagnoseConnection(input({ devices: [{ serial: "192.168.1.20:5555", state: "offline" }] }));
    expect(wifi[0]?.steps.join(" ")).toContain("same Wi-Fi network");
  });

  it("points to the Google USB Driver on Windows for non-Pixel phones", () => {
    const diagnostics = diagnoseConnection(
      input({
        platform: "win32",
        devices: [{ serial: "SERIAL1", state: "no permissions", model: "SM_G991B" }],
      }),
    );
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ id: "windows_driver", serial: "SERIAL1" });
    expect(diagnostics[0]?.title).toContain("driver");
    expect(diagnostics[0]?.detail).toContain("no permissions");
    expect(diagnostics[0]?.steps.join(" ")).toContain("non-Pixel");
    expect(diagnostics[0]?.link).toEqual({ label: "Google USB Driver", url: GOOGLE_USB_DRIVER_URL });
  });

  it("does not show the Windows driver hint on Linux", () => {
    const diagnostics = diagnoseConnection(
      input({ platform: "linux", devices: [{ serial: "SERIAL1", state: "no permissions" }] }),
    );
    expect(diagnostics).toEqual([]);
  });

  it("reports a dropped remembered Wi-Fi device with its last error", () => {
    const diagnostics = diagnoseConnection(
      input({
        devices: [],
        wifiDevices: [
          {
            address: "192.168.1.20:5555",
            enabled: true,
            lastConnectedAt: "2026-12-21T10:00:00.000Z",
            lastError: "failed to connect to '192.168.1.20:5555': Connection refused",
          },
          { address: "192.168.1.21:5555", enabled: false },
        ],
      }),
    );
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ id: "wifi_dropped", serial: "192.168.1.20:5555" });
    expect(diagnostics[0]?.detail).toContain("Connection refused");
    expect(diagnostics[0]?.steps.join(" ")).toContain("same Wi-Fi network");
    expect(diagnostics[0]?.steps.join(" ")).toContain("when the phone restarts");
  });

  it("does not report a remembered Wi-Fi device that is ready", () => {
    const diagnostics = diagnoseConnection(
      input({
        devices: [{ serial: "192.168.1.20:5555", state: "device" }],
        wifiDevices: [{ address: "192.168.1.20:5555", enabled: true }],
      }),
    );
    expect(diagnostics).toEqual([]);
  });

  it("explains no phone found when adb works and nothing is connected", () => {
    const diagnostics = diagnoseConnection(input());
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ id: "no_devices" });
    expect(diagnostics[0]?.link?.url).toBe(GOOGLE_USB_DRIVER_URL);
  });

  it("handles several devices at once in order", () => {
    const diagnostics = diagnoseConnection(
      input({
        devices: [
          { serial: "SERIAL1", state: "unauthorized", model: "Pixel_8" },
          { serial: "SERIAL2", state: "offline", model: "Pixel_6" },
          { serial: "SERIAL3", state: "device", model: "Pixel_7" },
        ],
      }),
    );
    expect(diagnostics.map((item) => item.id)).toEqual(["unauthorized", "offline"]);
  });
});
