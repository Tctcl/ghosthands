import { describe, expect, it } from "vitest";
import { connectionKind, displayName, isReady, parseDevices } from "./devices.js";

describe("parseDevices", () => {
  it("returns nothing when no devices are attached", () => {
    expect(parseDevices("List of devices attached\n\n")).toEqual([]);
  });

  it("ignores daemon start-up lines", () => {
    const output = "* daemon not running; starting now at tcp:5037\n* daemon started successfully\nList of devices attached\n";
    expect(parseDevices(output)).toEqual([]);
  });

  it("parses a ready device with its properties", () => {
    const output =
      "List of devices attached\r\n3A281FDH2000QS          device usb:1-1 product:shiba model:Pixel_8 device:shiba transport_id:4\r\n";
    expect(parseDevices(output)).toEqual([
      { serial: "3A281FDH2000QS", state: "device", product: "shiba", model: "Pixel_8", device: "shiba", transportId: "4" },
    ]);
  });

  it("parses an unauthorized device, which reports no model", () => {
    expect(parseDevices("List of devices attached\nR58M123ABC   unauthorized usb:1-1 transport_id:2\n")).toEqual([
      { serial: "R58M123ABC", state: "unauthorized", transportId: "2" },
    ]);
  });

  it("parses several devices in different states", () => {
    const output = [
      "List of devices attached",
      "emulator-5554          device product:sdk_gphone64 model:sdk_gphone64 device:emu64xa transport_id:1",
      "192.168.1.5:5555       offline transport_id:3",
      "0123456789ABCDEF       no permissions (missing udev rules? user is in the plugdev group); see [http://developer.android.com/tools/device.html] usb:1-2 transport_id:5",
    ].join("\n");
    expect(parseDevices(output).map((d) => [d.serial, d.state])).toEqual([
      ["emulator-5554", "device"],
      ["192.168.1.5:5555", "offline"],
      ["0123456789ABCDEF", "no permissions"],
    ]);
  });
});

describe("device helpers", () => {
  it("names a device by model, falling back to the serial", () => {
    expect(displayName({ serial: "x", state: "device", model: "Pixel_8_Pro" })).toBe("Pixel 8 Pro");
    expect(displayName({ serial: "R58M123ABC", state: "unauthorized" })).toBe("R58M123ABC");
  });

  it("treats only the device state as ready", () => {
    expect(isReady({ serial: "a", state: "device" })).toBe(true);
    expect(isReady({ serial: "a", state: "unauthorized" })).toBe(false);
  });

  it("tells USB, Wi-Fi and emulator connections apart", () => {
    expect(connectionKind({ serial: "3A281FDH2000QS", state: "device" })).toBe("usb");
    expect(connectionKind({ serial: "192.168.1.5:5555", state: "device" })).toBe("wifi");
    expect(connectionKind({ serial: "adb-3A281FDH-AbCdEf._adb-tls-connect._tcp", state: "device" })).toBe("wifi");
    expect(connectionKind({ serial: "emulator-5554", state: "device" })).toBe("emulator");
  });
});
