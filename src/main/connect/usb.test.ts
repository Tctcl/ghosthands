import { describe, expect, it, vi } from "vitest";
import {
  WINDOWS_PNP_COMMAND,
  detectUsbDevices,
  parseSysfsUsbEntries,
  parseWindowsPnpOutput,
} from "./usb.js";

const PNP_OUTPUT = [
  "USB\\VID_18D1&PID_4EE7\\301F9A12345678|AndroidUsbDeviceClass|Pixel 8|OK",
  "USB\\VID_04E8&PID_6860\\R5CT123456A|AndroidUsbDeviceClass|Galaxy S24|OK",
  "USB\\VID_2717&PID_FF48\\a1b2c3d4|USB|Xiaomi 14|OK",
  "USB\\VID_046D&PID_C52B\\5&1234|USB|USB Composite Device|OK",
  "USB\\VID_22B8&PID_2E82\\ZY22ABCDEF|AndroidUsbDeviceClass|moto g power|Error",
  "USB\\VID_0FCE&PID_0DDE\\ABC123|AndroidUsbDeviceClass|Xperia 5|OK",
  "USB\\VID_18D1&PID_4EE7\\301F9A12345678|AndroidUsbDeviceClass|Pixel 8|OK",
  "",
].join("\r\n");

describe("parseWindowsPnpOutput", () => {
  it("finds phones by vendor id and drops unrelated USB devices", () => {
    const devices = parseWindowsPnpOutput(PNP_OUTPUT);
    expect(devices).toEqual([
      { vendorId: "18d1", productId: "4ee7", name: "Pixel 8", brand: "google" },
      { vendorId: "04e8", productId: "6860", name: "Galaxy S24", brand: "samsung" },
      { vendorId: "2717", productId: "ff48", name: "Xiaomi 14", brand: "xiaomi" },
      { vendorId: "22b8", productId: "2e82", name: "moto g power", brand: "motorola" },
      { vendorId: "0fce", productId: "0dde", name: "Xperia 5", brand: "sony" },
    ]);
  });

  it("accepts bare instance ids and maps unknown phone-like vendors to generic", () => {
    const devices = parseWindowsPnpOutput(
      ["USB\\VID_2E04&PID_0001\\NOTHING1", "USB\\VID_1234&PID_5678\\XYZ|AndroidUsbDeviceClass|Android Phone|OK"].join("\n"),
    );
    expect(devices).toEqual([
      { vendorId: "2e04", productId: "0001", brand: "nothing" },
      { vendorId: "1234", productId: "5678", name: "Android Phone", brand: "generic" },
    ]);
  });
});

describe("parseSysfsUsbEntries", () => {
  it("reads realistic sysfs entries and keeps Android phones", () => {
    const devices = parseSysfsUsbEntries([
      { vendorId: "18d1", productId: "4ee7", product: "Pixel 8", manufacturer: "Google" },
      { vendorId: "04e8", productId: "6860", product: "Galaxy S24", manufacturer: "Samsung" },
      { vendorId: "2e04", productId: "0001", product: "Phone (2)", manufacturer: "Nothing" },
      { vendorId: "046d", productId: "c52b", product: "USB Receiver", manufacturer: "Logitech" },
      { vendorId: "bad", productId: "0000", product: "Broken" },
      { vendorId: "1d6b", productId: "0002", product: "xHCI Host Controller", manufacturer: "Linux" },
    ]);
    expect(devices).toEqual([
      { vendorId: "18d1", productId: "4ee7", name: "Google Pixel 8", brand: "google" },
      { vendorId: "04e8", productId: "6860", name: "Samsung Galaxy S24", brand: "samsung" },
      { vendorId: "2e04", productId: "0001", name: "Nothing Phone (2)", brand: "nothing" },
    ]);
  });
});

describe("detectUsbDevices", () => {
  it("runs the fixed PowerShell command with an argument array and a timeout on Windows", async () => {
    const runPowerShell = vi.fn<() => Promise<string>>(async () => PNP_OUTPUT);
    const result = await detectUsbDevices({ platform: "win32", runPowerShell, timeoutMs: 5000 });
    expect(result.ok).toBe(true);
    expect(runPowerShell).toHaveBeenCalledWith(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_PNP_COMMAND],
      5000,
    );
    expect(result.ok && result.devices.length).toBe(5);
  });

  it("reports PowerShell errors in plain words", async () => {
    const result = await detectUsbDevices({
      platform: "win32",
      runPowerShell: async () => {
        throw new Error("The USB device check timed out after 6000 ms.");
      },
    });
    expect(result).toEqual({ ok: false, error: "The USB device check timed out after 6000 ms.", raw: "" });
  });

  it("reads Linux sysfs through the injected reader", async () => {
    const result = await detectUsbDevices({
      platform: "linux",
      readSysfs: async () => [{ vendorId: "18d1", productId: "4ee7", product: "Pixel 8", manufacturer: "Google" }],
    });
    expect(result.ok && result.devices).toEqual([
      { vendorId: "18d1", productId: "4ee7", name: "Google Pixel 8", brand: "google" },
    ]);
  });
});
