import { describe, expect, it, vi } from "vitest";
import {
  buildFastbootInfo,
  fastbootPathFor,
  identifyFastboot,
  modelForProduct,
  parseFastbootDevices,
  parseFastbootGetvars,
  PIXEL_PRODUCTS,
  type FastbootRunner,
} from "./fastboot.js";

describe("fastbootPathFor", () => {
  it("finds fastboot next to adb on Windows and Linux", () => {
    expect(fastbootPathFor("C:\\Android\\platform-tools\\adb.exe")).toBe("C:\\Android\\platform-tools\\fastboot.exe");
    expect(fastbootPathFor("/opt/android/platform-tools/adb")).toBe("/opt/android/platform-tools/fastboot");
  });

  it("uses fastboot on PATH when adb is just a name", () => {
    expect(fastbootPathFor("adb")).toBe("fastboot");
    expect(fastbootPathFor("adb.exe")).toBe("fastboot.exe");
  });
});

describe("parseFastbootDevices", () => {
  it("returns nothing when no phone is in fastboot", () => {
    expect(parseFastbootDevices("< waiting for any device >\n")).toEqual([]);
    expect(parseFastbootDevices("")).toEqual([]);
  });

  it("parses one and several devices, ignoring permissions noise", () => {
    expect(parseFastbootDevices("3A281FDH2000QS\tfastboot\n")).toEqual([{ serial: "3A281FDH2000QS" }]);
    expect(
      parseFastbootDevices(
        [
          "3A281FDH2000QS\tfastboot",
          "emulator-5554\tfastboot",
          "????????????\tno permissions (missing udev rules? user is in the plugdev group)",
        ].join("\r\n"),
      ),
    ).toEqual([{ serial: "3A281FDH2000QS" }, { serial: "emulator-5554" }, { serial: "????????????" }]);
  });
});

describe("parseFastbootGetvars", () => {
  const output = [
    "(bootloader) cpu-abi:arm64-v8a",
    "(bootloader) snapshot-update-status:none",
    "(bootloader) super-partition-name:super",
    "(bootloader) is-logical:boot_a:no",
    "(bootloader) product:cheetah",
    "(bootloader) hw-revision:MP1.0",
    "(bootloader) current-slot:a",
    "(bootloader) slot-count:2",
    "(bootloader) version-bootloader:slider-1.0-10662020",
    "(bootloader) product:cheetah",
    "(bootloader) current-slot:a",
    "all: Done",
    "Finished. Total time: 0.062s",
  ].join("\n");

  it("reads product, bootloader version and slot from stderr-style output", () => {
    expect(parseFastbootGetvars(output)).toEqual({
      product: "cheetah",
      bootloaderVersion: "slider-1.0-10662020",
      slot: "a",
      slotCount: "2",
    });
  });

  it("handles a phone without an A/B slot and empty output", () => {
    expect(parseFastbootGetvars("(bootloader) product:panther\n(bootloader) version-bootloader:panther-1.0\n")).toEqual({
      product: "panther",
      bootloaderVersion: "panther-1.0",
    });
    expect(parseFastbootGetvars("")).toEqual({});
  });

  it("accepts lowercase or uppercase product codenames without changing them", () => {
    expect(parseFastbootGetvars("(bootloader) product:bluejay\n")).toEqual({ product: "bluejay" });
  });
});

describe("Pixel model table", () => {
  it("maps the common Pixel codenames and keeps a generic fallback", () => {
    expect(modelForProduct("cheetah")).toBe("Pixel 7 Pro");
    expect(modelForProduct("panther")).toBe("Pixel 7");
    expect(modelForProduct("raven")).toBe("Pixel 6 Pro");
    expect(modelForProduct("oriole")).toBe("Pixel 6");
    expect(modelForProduct("bluejay")).toBe("Pixel 6a");
    expect(modelForProduct("lynx")).toBe("Pixel 7a");
    expect(modelForProduct("shiba")).toBe("Pixel 8");
    expect(modelForProduct("husky")).toBe("Pixel 8 Pro");
    expect(modelForProduct("some_new_phone")).toBe("Android device (some_new_phone)");
    expect(modelForProduct("")).toBe("Android device");
    expect(PIXEL_PRODUCTS["cheetah"]?.avdDevice).toBe("pixel_7_pro");
  });

  it("builds the info shown in the UI", () => {
    expect(
      buildFastbootInfo("SERIAL1", { product: "husky", bootloaderVersion: "ripcurrent-1.0", slot: "_b", slotCount: "2" }),
    ).toEqual({
      serial: "SERIAL1",
      product: "husky",
      model: "Pixel 8 Pro",
      bootloaderVersion: "ripcurrent-1.0",
      slot: "_b",
      slotCount: "2",
    });
  });
});

describe("identifyFastboot", () => {
  it("runs fastboot devices then getvar all for the single phone", async () => {
    const run = vi.fn<FastbootRunner>(async (args) =>
      args[0] === "devices"
        ? { stdout: "3A281FDH2000QS\tfastboot\n", stderr: "" }
        : {
            stdout: "",
            stderr: "(bootloader) product:cheetah\n(bootloader) current-slot:a\n(bootloader) version-bootloader:slider-1.0\n",
          },
    );
    const info = await identifyFastboot(run);
    expect(info).toEqual({
      serial: "3A281FDH2000QS",
      product: "cheetah",
      model: "Pixel 7 Pro",
      bootloaderVersion: "slider-1.0",
      slot: "a",
    });
    expect(run.mock.calls.map(([args]) => args)).toEqual([
      ["devices"],
      ["-s", "3A281FDH2000QS", "getvar", "all"],
    ]);
  });

  it("explains how to enter the bootloader when no phone is found", async () => {
    const run = vi.fn<FastbootRunner>(async () => ({ stdout: "", stderr: "" }));
    await expect(identifyFastboot(run)).rejects.toThrow(/hold Power and Volume down/i);
  });

  it("asks to disconnect extras when several phones are in fastboot", async () => {
    const run = vi.fn<FastbootRunner>(async () => ({ stdout: "A\tfastboot\nB\tfastboot\n", stderr: "" }));
    await expect(identifyFastboot(run)).rejects.toThrow(/Several phones/);
  });
});
