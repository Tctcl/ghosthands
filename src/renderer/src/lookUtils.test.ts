import { describe, expect, it } from "vitest";
import { defaultDeviceLook } from "../../shared/looks.js";
import type { Device } from "../../shared/devices.js";
import { onePerPhone } from "./lookUtils";

const wifi: Device = { serial: "192.168.1.5:45435", state: "device", model: "Pixel_7_Pro" };
const paired: Device = { serial: "adb-ABC-x._adb-tls-connect._tcp", state: "device", model: "Pixel_7_Pro" };
const other: Device = { serial: "emulator-5554", state: "device", model: "Emulator" };
const look = defaultDeviceLook("ABC", "Pixel_7_Pro", "android");
const looks = { [wifi.serial]: look, [paired.serial]: look };

describe("onePerPhone", () => {
  it("lists a phone with two connections once", () => {
    expect(onePerPhone([wifi, paired, other], looks)).toEqual([wifi, other]);
  });

  it("prefers a ready connection, then the one in use", () => {
    expect(onePerPhone([{ ...wifi, state: "offline" }, paired], looks)).toEqual([paired]);
    expect(onePerPhone([wifi, paired], looks, (serial) => serial === paired.serial)).toEqual([paired]);
  });

  it("keeps devices apart while their hardware id is unknown", () => {
    expect(onePerPhone([wifi, paired], {})).toEqual([wifi, paired]);
  });
});
