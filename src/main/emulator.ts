import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { EmulatorInfo, SystemImageInfo } from "../shared/rescue.js";
import type { Config } from "./config.js";
import { sdkRootCandidates, type AdbLookup } from "./adb-path.js";
import { DEFAULT_RESCUE_API, PIXEL_PRODUCTS } from "./fastboot.js";

/** The Play Store image Ghosthands uses for an emulator twin. */
export const RESCUE_IMAGE_TAG = "google_apis_playstore";
/** ABI used on Windows and Linux x64. */
export const RESCUE_IMAGE_ABI = "x86_64";

/** Parse relative paths under system-images, such as android-33/google_apis_playstore/x86_64. */
export function parseSystemImageEntries(entries: readonly string[]): SystemImageInfo[] {
  const images: SystemImageInfo[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const parts = entry.replaceAll("\\", "/").split("/");
    if (parts.length !== 3) continue;
    const apiDir = parts[0] ?? "";
    const tag = parts[1] ?? "";
    const abi = parts[2] ?? "";
    const match = /^android-(\d+)$/i.exec(apiDir);
    if (match?.[1] === undefined || tag === "" || abi === "") continue;
    const apiLevel = Number.parseInt(match[1], 10);
    if (!Number.isInteger(apiLevel) || apiLevel <= 0) continue;
    const key = `${apiLevel}/${tag}/${abi}`;
    if (seen.has(key)) continue;
    seen.add(key);
    images.push({ apiLevel, tag, abi });
  }
  return images.toSorted((a, b) => b.apiLevel - a.apiLevel || a.tag.localeCompare(b.tag) || a.abi.localeCompare(b.abi));
}

function listDir(path: string): readonly string[] | undefined {
  try {
    return readdirSync(path, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return undefined;
  }
}

/** Reads installed system images from an Android SDK's system-images folder. */
export function readInstalledImages(sdkRoot: string, list: (path: string) => readonly string[] | undefined = listDir): SystemImageInfo[] {
  const entries: string[] = [];
  const imagesDir = join(sdkRoot, "system-images");
  for (const apiDir of list(imagesDir) ?? []) {
    for (const tag of list(join(imagesDir, apiDir)) ?? []) {
      for (const abi of list(join(imagesDir, apiDir, tag)) ?? []) {
        entries.push(`${apiDir}/${tag}/${abi}`);
      }
    }
  }
  return parseSystemImageEntries(entries);
}

/** The first Android SDK folder that exists, from the environment or Android Studio's default. */
export function resolveSdkRoot(
  config: Pick<Config, "sdkRoots" | "localAppData">,
  lookup: Pick<AdbLookup, "platform" | "homeDir" | "exists">,
): string | undefined {
  for (const root of sdkRootCandidates(config, lookup)) {
    if (lookup.exists(root)) return root;
  }
  return undefined;
}

export interface SdkTools {
  readonly emulatorPath?: string;
  readonly avdmanagerPath?: string;
}

/** Paths to the emulator and avdmanager for an SDK root, when they exist. */
export function resolveSdkTools(
  root: string,
  platform: NodeJS.Platform,
  exists: (path: string) => boolean,
): SdkTools {
  const win = platform === "win32";
  const emulatorPath = join(root, "emulator", win ? "emulator.exe" : "emulator");
  const avdmanagerName = win ? "avdmanager.bat" : "avdmanager";
  const avdmanagerCandidates = [
    join(root, "cmdline-tools", "latest", "bin", avdmanagerName),
    join(root, "cmdline-tools", "bin", avdmanagerName),
    join(root, "tools", "bin", avdmanagerName),
  ];
  const avdmanagerPath = avdmanagerCandidates.find((candidate) => exists(candidate));
  return {
    ...(exists(emulatorPath) ? { emulatorPath } : {}),
    ...(avdmanagerPath === undefined ? {} : { avdmanagerPath }),
  };
}

/** API level to match for a phone codename. Unknown phones use the default. */
export function apiLevelForProduct(product: string | undefined): number {
  if (product === undefined) return DEFAULT_RESCUE_API;
  return PIXEL_PRODUCTS[product]?.apiLevel ?? DEFAULT_RESCUE_API;
}

/** The installed Play Store image for preferredApi, or undefined when that API level is missing. */
export function chooseSystemImage(images: readonly SystemImageInfo[], preferredApi: number): SystemImageInfo | undefined {
  return images.find(
    (image) => image.apiLevel === preferredApi && image.tag === RESCUE_IMAGE_TAG && image.abi === RESCUE_IMAGE_ABI,
  );
}

export interface HardwareProfile {
  readonly id: string;
  readonly name: string;
}

/** avdmanager hardware profile for a codename, with a generic Pixel fallback. */
export function chooseHardwareProfile(product: string | undefined): HardwareProfile {
  if (product !== undefined) {
    const known = PIXEL_PRODUCTS[product];
    if (known !== undefined) return { id: known.avdDevice, name: known.model };
  }
  return { id: "pixel", name: "Pixel" };
}

export function avdNameForProduct(product: string | undefined): string {
  const safe = product !== undefined && /^[a-z0-9_]{1,32}$/.test(product) ? product : "pixel";
  return `ghosthands_${safe}`;
}

export function imagePackagePath(image: Pick<SystemImageInfo, "apiLevel" | "tag" | "abi">): string {
  return `system-images;android-${image.apiLevel};${image.tag};${image.abi}`;
}

/** The exact command to install the matching image with sdkmanager. */
export function sdkmanagerInstallCommand(apiLevel: number): string {
  return `sdkmanager "${imagePackagePath({ apiLevel, tag: RESCUE_IMAGE_TAG, abi: RESCUE_IMAGE_ABI })}"`;
}

/** Arguments for `avdmanager create avd`. */
export function avdCreateArgs(avdName: string, image: SystemImageInfo, deviceId: string): string[] {
  return ["create", "avd", "--name", avdName, "--package", imagePackagePath(image), "--device", deviceId, "--force"];
}

/** Arguments for launching an AVD with the emulator binary. */
export function emulatorLaunchArgs(avdName: string): string[] {
  return ["-avd", avdName, "-no-snapshot-load"];
}

export type TwinPlan =
  | {
      readonly ok: true;
      readonly avdName: string;
      readonly profile: HardwareProfile;
      readonly image: SystemImageInfo;
      readonly createArgs: readonly string[];
      readonly emulatorArgs: readonly string[];
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly sdkmanagerCommand: string;
    };

/** Chooses the image, hardware profile and arguments for creating an emulator twin. */
export function planTwin(images: readonly SystemImageInfo[], product: string | undefined): TwinPlan {
  const wantedApi = apiLevelForProduct(product);
  const image = chooseSystemImage(images, wantedApi);
  if (image === undefined) {
    const command = sdkmanagerInstallCommand(wantedApi);
    return {
      ok: false,
      error: `No Android ${wantedApi} Play Store system image (${RESCUE_IMAGE_TAG}, ${RESCUE_IMAGE_ABI}) is installed. Install it with this command, then try again.`,
      sdkmanagerCommand: command,
    };
  }
  const profile = chooseHardwareProfile(product);
  const avdName = avdNameForProduct(product);
  return {
    ok: true,
    avdName,
    profile,
    image,
    createArgs: avdCreateArgs(avdName, image, profile.id),
    emulatorArgs: emulatorLaunchArgs(avdName),
  };
}

/** Builds the info the Rescue page shows about the SDK and images. */
export function buildEmulatorInfo(
  root: string | undefined,
  tools: SdkTools,
  images: readonly SystemImageInfo[],
  product: string | undefined,
): EmulatorInfo {
  const recommendedApi = apiLevelForProduct(product);
  const recommendedImage = chooseSystemImage(images, recommendedApi);
  return {
    ...(root === undefined ? {} : { sdkRoot: root }),
    sdkFound: root !== undefined,
    ...(tools.emulatorPath === undefined ? {} : { emulatorPath: tools.emulatorPath }),
    ...(tools.avdmanagerPath === undefined ? {} : { avdmanagerPath: tools.avdmanagerPath }),
    images,
    recommendedApi,
    ...(recommendedImage === undefined ? {} : { recommendedImage }),
    ...(recommendedImage === undefined
      ? { missingImageCommand: sdkmanagerInstallCommand(recommendedApi) }
      : {}),
  };
}

export interface ToolRunResult {
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Runs a small SDK tool such as avdmanager with an argument array, never a shell string.
 * On Windows .bat files are started through cmd.exe with /d /s /c and the arguments kept separate.
 */
export function runSdkTool(
  toolPath: string,
  args: readonly string[],
  options: { readonly platform?: NodeJS.Platform; readonly timeoutMs?: number } = {},
): Promise<ToolRunResult> {
  const platform = options.platform ?? process.platform;
  const timeoutMs = options.timeoutMs ?? 120_000;
  const isBatch = /\.(bat|cmd)$/i.test(toolPath);
  const useCmd = platform === "win32" && isBatch;
  const command = useCmd ? "cmd.exe" : toolPath;
  const commandArgs = useCmd ? ["/d", "/s", "/c", toolPath, ...args] : [...args];
  return new Promise<ToolRunResult>((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    const child = spawn(command, commandArgs, { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error(`${toolPath} timed out after ${timeoutMs} ms.`));
    }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const reason =
        (error as { code?: string }).code === "ENOENT"
          ? `${toolPath} was not found. Install Android SDK command-line tools, or run sdkmanager yourself.`
          : `Could not start ${toolPath}: ${error.message}`;
      reject(new Error(reason));
    });
    child.once("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }
      const detail = `${stdout}\n${stderr}`.trim();
      reject(new Error(`${toolPath} failed with code ${code ?? "none"}.${detail === "" ? "" : ` ${detail}`}`));
    });
    // avdmanager asks a yes/no question; an empty line and EOF accepts the default "no".
    child.stdin.end("\n");
  });
}
