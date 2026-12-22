import { describe, expect, it } from "vitest";
import { detectPackageManager, type PackageManagerEnvironment } from "./package-manager.js";

function env(
  options: {
    platform?: string;
    execPath?: string;
    resourcesPath?: string;
    files?: Readonly<Record<string, string>>;
  } = {},
): PackageManagerEnvironment {
  const files = options.files ?? {};
  return {
    platform: options.platform ?? "linux",
    execPath: options.execPath ?? "/home/me/Ghosthands.AppImage",
    resourcesPath: options.resourcesPath ?? "/tmp/.mount_Ghosth/resources",
    readTextFile: (path) => files[path],
  };
}

describe("detectPackageManager", () => {
  it("leaves a manual NSIS install and an AppImage unmanaged", () => {
    expect(
      detectPackageManager(
        env({
          platform: "win32",
          execPath: "C:\\Users\\me\\AppData\\Local\\Programs\\Ghosthands\\Ghosthands.exe",
          resourcesPath: "C:\\Users\\me\\AppData\\Local\\Programs\\Ghosthands\\resources",
        }),
      ),
    ).toBeUndefined();
    expect(detectPackageManager(env())).toBeUndefined();
  });

  it("detects winget by install path and by marker", () => {
    expect(
      detectPackageManager(
        env({
          platform: "win32",
          execPath:
            "C:\\Users\\me\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Tctcl.Ghosthands_1.0.0_x64__abc\\Ghosthands.exe",
          resourcesPath:
            "C:\\Users\\me\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Tctcl.Ghosthands_1.0.0_x64__abc\\resources",
        }),
      ),
    ).toEqual({ manager: "winget", updateCommand: "winget upgrade --id Tctcl.Ghosthands -e" });

    const markerPath = "C:\\Users\\me\\AppData\\Local\\Programs\\Ghosthands\\resources\\package-manager";
    expect(
      detectPackageManager(
        env({
          platform: "win32",
          execPath: "C:\\Users\\me\\AppData\\Local\\Programs\\Ghosthands\\Ghosthands.exe",
          resourcesPath: "C:\\Users\\me\\AppData\\Local\\Programs\\Ghosthands\\resources",
          files: { [markerPath]: " WINGET \r\n" },
        }),
      ),
    ).toEqual({ manager: "winget", updateCommand: "winget upgrade --id Tctcl.Ghosthands -e" });
  });

  it("detects Scoop by install path", () => {
    expect(
      detectPackageManager(
        env({
          platform: "win32",
          execPath: "C:\\Users\\me\\scoop\\apps\\ghosthands\\current\\Ghosthands.exe",
          resourcesPath: "C:\\Users\\me\\scoop\\apps\\ghosthands\\current\\resources",
        }),
      ),
    ).toEqual({ manager: "scoop", updateCommand: "scoop update ghosthands" });
  });

  it("detects deb and rpm from the resources package-type marker", () => {
    expect(
      detectPackageManager(
        env({
          platform: "linux",
          execPath: "/opt/Ghosthands/ghosthands",
          resourcesPath: "/opt/Ghosthands/resources",
          files: { "/opt/Ghosthands/resources/package-type": "deb\n" },
        }),
      ),
    ).toEqual({
      manager: "deb",
      updateCommand: "sudo apt update && sudo apt install --only-upgrade ghosthands",
    });
    expect(
      detectPackageManager(
        env({
          platform: "linux",
          execPath: "/opt/Ghosthands/ghosthands",
          resourcesPath: "/opt/Ghosthands/resources",
          files: { "/opt/Ghosthands/resources/package-type": "rpm\n" },
        }),
      ),
    ).toEqual({ manager: "rpm", updateCommand: "sudo dnf upgrade ghosthands" });
  });

  it("detects AUR by /opt/ghosthands path and by marker", () => {
    expect(
      detectPackageManager(
        env({
          platform: "linux",
          execPath: "/opt/ghosthands/AppRun",
          resourcesPath: "/opt/ghosthands/resources",
        }),
      ),
    ).toEqual({ manager: "aur", updateCommand: "yay -S ghosthands-bin" });

    expect(
      detectPackageManager(
        env({
          platform: "linux",
          execPath: "/usr/bin/ghosthands",
          resourcesPath: "/usr/lib/ghosthands/resources",
          files: { "/usr/lib/ghosthands/resources/package-manager": "aur\n" },
        }),
      ),
    ).toEqual({ manager: "aur", updateCommand: "yay -S ghosthands-bin" });
  });

  it("ignores unknown markers and falls back to the path", () => {
    expect(
      detectPackageManager(
        env({
          platform: "win32",
          execPath: "C:\\Users\\me\\scoop\\apps\\ghosthands\\current\\Ghosthands.exe",
          resourcesPath: "C:\\Users\\me\\scoop\\apps\\ghosthands\\current\\resources",
          files: { "C:\\Users\\me\\scoop\\apps\\ghosthands\\current\\resources\\package-manager": "snap\n" },
        }),
      ),
    ).toEqual({ manager: "scoop", updateCommand: "scoop update ghosthands" });
  });
});
