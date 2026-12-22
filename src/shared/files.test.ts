import { describe, expect, it } from "vitest";
import { deviceJoin, deviceParent, fileBaseName, isSafeAndroidPath } from "./files.js";

describe("isSafeAndroidPath", () => {
  it("accepts well-formed /sdcard paths", () => {
    expect(isSafeAndroidPath("/sdcard")).toBe(true);
    expect(isSafeAndroidPath("/sdcard/DCIM/Camera")).toBe(true);
  });

  it("rejects paths outside /sdcard, with .. segments or control characters", () => {
    expect(isSafeAndroidPath("/data/local")).toBe(false);
    expect(isSafeAndroidPath("/sdcard/../data")).toBe(false);
    expect(isSafeAndroidPath("/sdcard/a\nb")).toBe(false);
    expect(isSafeAndroidPath("/sdcard/a\\b")).toBe(false);
    expect(isSafeAndroidPath("/sdcard/")).toBe(false);
    expect(isSafeAndroidPath("")).toBe(false);
  });
});

describe("deviceParent", () => {
  it("walks up one level and never above the root", () => {
    expect(deviceParent("/sdcard/DCIM/Camera")).toBe("/sdcard/DCIM");
    expect(deviceParent("/sdcard/DCIM")).toBe("/sdcard");
    expect(deviceParent("/sdcard")).toBe("/sdcard");
    expect(deviceParent("/data/local")).toBe("/sdcard");
  });
});

describe("deviceJoin and fileBaseName", () => {
  it("joins names and reads the base name", () => {
    expect(deviceJoin("/sdcard", "DCIM")).toBe("/sdcard/DCIM");
    expect(deviceJoin("/sdcard/", "DCIM")).toBe("/sdcard/DCIM");
    expect(fileBaseName("/sdcard/DCIM/a.jpg")).toBe("a.jpg");
    expect(fileBaseName("C:\\Users\\me\\a.txt")).toBe("a.txt");
  });
});
