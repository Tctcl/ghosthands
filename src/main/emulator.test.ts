import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  avdCreateArgs,
  avdNameForProduct,
  chooseHardwareProfile,
  chooseSystemImage,
  emulatorLaunchArgs,
  parseSystemImageEntries,
  planTwin,
  readInstalledImages,
  resolveSdkRoot,
  resolveSdkTools,
  sdkmanagerInstallCommand,
} from "./emulator.js";

const IMAGES = [
  { apiLevel: 34, tag: "google_apis_playstore", abi: "x86_64" },
  { apiLevel: 33, tag: "google_apis_playstore", abi: "x86_64" },
  { apiLevel: 33, tag: "google_apis", abi: "x86_64" },
  { apiLevel: 33, tag: "google_apis_playstore", abi: "arm64-v8a" },
];

describe("system images", () => {
  it("parses installed image folder paths and ignores bad entries", () => {
    expect(
      parseSystemImageEntries([
        "android-33/google_apis_playstore/x86_64",
        "android-34\\google_apis_playstore\\x86_64",
        "android-33/google_apis_playstore/x86_64",
        "android-33/google_apis/x86_64",
        "not-an-api/google_apis_playstore/x86_64",
        "android-30/too-short",
      ]),
    ).toEqual([
      { apiLevel: 34, tag: "google_apis_playstore", abi: "x86_64" },
      { apiLevel: 33, tag: "google_apis", abi: "x86_64" },
      { apiLevel: 33, tag: "google_apis_playstore", abi: "x86_64" },
    ]);
  });

  it("reads images from an injected system-images folder tree", () => {
    const tree = new Map<string, readonly string[]>([
      [join("/sdk", "system-images"), ["android-34", "android-33"]],
      [join("/sdk", "system-images", "android-34"), ["google_apis_playstore"]],
      [join("/sdk", "system-images", "android-34", "google_apis_playstore"), ["x86_64"]],
      [join("/sdk", "system-images", "android-33"), ["google_apis_playstore"]],
      [join("/sdk", "system-images", "android-33", "google_apis_playstore"), ["x86_64"]],
    ]);
    expect(readInstalledImages("/sdk", (path) => tree.get(path))).toEqual([
      { apiLevel: 34, tag: "google_apis_playstore", abi: "x86_64" },
      { apiLevel: 33, tag: "google_apis_playstore", abi: "x86_64" },
    ]);
  });

  it("chooses the matching Play Store x86_64 image and returns undefined when that API is missing", () => {
    expect(chooseSystemImage(IMAGES, 33)).toEqual({ apiLevel: 33, tag: "google_apis_playstore", abi: "x86_64" });
    expect(chooseSystemImage(IMAGES, 34)).toEqual({ apiLevel: 34, tag: "google_apis_playstore", abi: "x86_64" });
    expect(chooseSystemImage(IMAGES, 32)).toBeUndefined();
    expect(chooseSystemImage([{ apiLevel: 33, tag: "google_apis", abi: "x86_64" }], 33)).toBeUndefined();
  });

  it("builds the exact sdkmanager command for a missing image", () => {
    expect(sdkmanagerInstallCommand(33)).toBe('sdkmanager "system-images;android-33;google_apis_playstore;x86_64"');
  });
});

describe("hardware profiles and AVD plan", () => {
  it("maps known Pixels to their avdmanager profile and falls back to Pixel", () => {
    expect(chooseHardwareProfile("cheetah")).toEqual({ id: "pixel_7_pro", name: "Pixel 7 Pro" });
    expect(chooseHardwareProfile("shiba")).toEqual({ id: "pixel_8", name: "Pixel 8" });
    expect(chooseHardwareProfile("unknown_phone")).toEqual({ id: "pixel", name: "Pixel" });
    expect(chooseHardwareProfile(undefined)).toEqual({ id: "pixel", name: "Pixel" });
    expect(avdNameForProduct("cheetah")).toBe("ghosthands_cheetah");
    expect(avdNameForProduct(undefined)).toBe("ghosthands_pixel");
  });

  it("plans a twin with the matching image, profile and arguments", () => {
    const plan = planTwin(IMAGES, "cheetah");
    expect(plan).toEqual({
      ok: true,
      avdName: "ghosthands_cheetah",
      profile: { id: "pixel_7_pro", name: "Pixel 7 Pro" },
      image: { apiLevel: 33, tag: "google_apis_playstore", abi: "x86_64" },
      createArgs: [
        "create",
        "avd",
        "--name",
        "ghosthands_cheetah",
        "--package",
        "system-images;android-33;google_apis_playstore;x86_64",
        "--device",
        "pixel_7_pro",
        "--force",
      ],
      emulatorArgs: ["-avd", "ghosthands_cheetah", "-no-snapshot-load"],
    });
    expect(avdCreateArgs("ghosthands_pixel", { apiLevel: 34, tag: "google_apis_playstore", abi: "x86_64" }, "pixel")).toContain(
      "pixel",
    );
    expect(emulatorLaunchArgs("ghosthands_pixel")).toEqual(["-avd", "ghosthands_pixel", "-no-snapshot-load"]);
  });

  it("gives the sdkmanager command when the matching image is missing", () => {
    const plan = planTwin([], "husky");
    expect(plan).toEqual({
      ok: false,
      error:
        "No Android 34 Play Store system image (google_apis_playstore, x86_64) is installed. Install it with this command, then try again.",
      sdkmanagerCommand: 'sdkmanager "system-images;android-34;google_apis_playstore;x86_64"',
    });
    const otherApi = planTwin([{ apiLevel: 33, tag: "google_apis_playstore", abi: "x86_64" }], "husky");
    expect(otherApi).toMatchObject({
      ok: false,
      sdkmanagerCommand: 'sdkmanager "system-images;android-34;google_apis_playstore;x86_64"',
    });
  });
});

describe("SDK discovery", () => {
  it("finds Android Studio's default SDK on Windows when no env root is set", () => {
    expect(
      resolveSdkRoot(
        { sdkRoots: [], localAppData: "C:\\Users\\me\\AppData\\Local" },
        { platform: "win32", homeDir: "C:\\Users\\me", exists: (path) => path === "C:\\Users\\me\\AppData\\Local\\Android\\Sdk" },
      ),
    ).toBe("C:\\Users\\me\\AppData\\Local\\Android\\Sdk");
  });

  it("finds emulator and avdmanager, including the .bat wrapper on Windows", () => {
    const root = "C:\\Android\\Sdk";
    const avd = join(root, "cmdline-tools", "latest", "bin", "avdmanager.bat");
    const emulator = join(root, "emulator", "emulator.exe");
    expect(
      resolveSdkTools(root, "win32", (path) => path === avd || path === emulator),
    ).toEqual({ emulatorPath: emulator, avdmanagerPath: avd });
    expect(resolveSdkTools(root, "linux", () => false)).toEqual({});
  });
});
