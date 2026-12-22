import { PACKAGE_MANAGERS, updateCommandFor, type PackageManagerId } from "../../shared/updates.js";

/** Detects installs owned by a package manager so Ghosthands can point to its updater instead of self-updating. */

export interface PackageManagerEnvironment {
  /** Host platform, such as win32 or linux. */
  readonly platform: string;
  /** Path of the running Ghosthands executable. */
  readonly execPath: string;
  /** Path of the process.resourcesPath folder. */
  readonly resourcesPath: string;
  /** Reads a UTF-8 file, or returns undefined when it is missing. */
  readonly readTextFile: (path: string) => string | undefined;
}

export interface ManagedInstall {
  readonly manager: PackageManagerId;
  readonly updateCommand: string;
}

function pathJoin(platform: string, folder: string, name: string): string {
  const separator = platform === "win32" ? "\\" : "/";
  return folder.endsWith(separator) || folder.endsWith("/") ? `${folder}${name}` : `${folder}${separator}${name}`;
}

function asPackageManager(value: string): PackageManagerId | undefined {
  const cleaned = value.trim().toLowerCase();
  return PACKAGE_MANAGERS.find((manager) => manager === cleaned);
}

function managerFromMarker(env: PackageManagerEnvironment): PackageManagerId | undefined {
  if (env.resourcesPath.trim() === "") return undefined;
  const custom = env.readTextFile(pathJoin(env.platform, env.resourcesPath, "package-manager"));
  if (custom !== undefined) {
    const manager = asPackageManager(custom);
    if (manager !== undefined) return manager;
  }
  // electron-builder writes resources/package-type for deb, rpm and pacman targets.
  const packaged = env.readTextFile(pathJoin(env.platform, env.resourcesPath, "package-type"));
  if (packaged !== undefined) {
    const value = packaged.trim().toLowerCase();
    if (value === "deb" || value === "rpm") return value;
  }
  return undefined;
}

function normalizePath(path: string): string {
  return path.replaceAll("\\", "/").toLowerCase();
}

function inOptGhosthands(value: string): boolean {
  return value === "/opt/ghosthands" || value.startsWith("/opt/ghosthands/");
}

function managerFromPath(platform: string, execPath: string, resourcesPath: string): PackageManagerId | undefined {
  if (platform === "win32") {
    const normalized = normalizePath(execPath);
    if (normalized.includes("/scoop/apps/")) return "scoop";
    if (normalized.includes("/microsoft/winget/") || normalized.includes("/winget/packages/")) return "winget";
  }
  if (platform === "linux") {
    const executable = normalizePath(execPath);
    const resources = normalizePath(resourcesPath);
    // packaging/aur/PKGBUILD unpacks the AppImage to /opt/ghosthands and writes a marker too.
    if (inOptGhosthands(executable) || inOptGhosthands(resources)) return "aur";
  }
  return undefined;
}

export function detectPackageManager(env: PackageManagerEnvironment): ManagedInstall | undefined {
  const manager = managerFromMarker(env) ?? managerFromPath(env.platform, env.execPath, env.resourcesPath);
  if (manager === undefined) return undefined;
  return { manager, updateCommand: updateCommandFor(manager) };
}
