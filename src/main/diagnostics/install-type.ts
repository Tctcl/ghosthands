import { posix, win32 } from "node:path";

export interface InstallTypeEnv {
  readonly packaged: boolean;
  readonly platform: string;
  readonly execPath: string;
  readonly resourcesPath: string;
  /** APPIMAGE path, set when running from an AppImage on Linux. */
  readonly appImage?: string | undefined;
  readonly exists: (path: string) => boolean;
  readonly readText: (path: string) => string | undefined;
}

/** Reports how this copy of Ghosthands was installed: installer, zip, AppImage, deb/rpm or dev. */
export function detectInstallType(env: InstallTypeEnv): string {
  if (!env.packaged) return "dev";
  if (env.platform === "win32") {
    const dir = win32.dirname(env.execPath);
    if (
      env.exists(win32.join(dir, "Uninstall Ghosthands.exe")) ||
      env.exists(win32.join(dir, "uninstall Ghosthands.exe"))
    ) {
      return "installer";
    }
    return "zip";
  }
  if (env.platform === "linux") {
    if (env.appImage !== undefined && env.appImage.trim() !== "") return "AppImage";
    const packageType = env.readText(posix.join(env.resourcesPath, "package-type"))?.trim().toLowerCase();
    if (packageType === "deb" || packageType === "rpm") return packageType;
    if (env.resourcesPath.replaceAll("\\", "/").toLowerCase().includes("/opt/ghosthands")) return "deb/rpm";
    return "zip";
  }
  return "zip";
}
