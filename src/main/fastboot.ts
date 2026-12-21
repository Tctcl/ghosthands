import { execFile } from "node:child_process";
import { posix, win32 } from "node:path";
import type { FastbootInfo } from "../shared/rescue.js";

/** One known Pixel codename, its model name, emulator hardware profile and launch API level. */
export interface PixelProduct {
  readonly model: string;
  /** Hardware profile id for `avdmanager create avd -d`. */
  readonly avdDevice: string;
  /** Android API level the phone launched with, used for a matching emulator image. */
  readonly apiLevel: number;
}

/** Pixel codenames from `fastboot getvar product`. Other codenames get a generic model and profile. */
export const PIXEL_PRODUCTS: Readonly<Record<string, PixelProduct>> = {
  cheetah: { model: "Pixel 7 Pro", avdDevice: "pixel_7_pro", apiLevel: 33 },
  panther: { model: "Pixel 7", avdDevice: "pixel_7", apiLevel: 33 },
  lynx: { model: "Pixel 7a", avdDevice: "pixel_7a", apiLevel: 33 },
  raven: { model: "Pixel 6 Pro", avdDevice: "pixel_6_pro", apiLevel: 31 },
  oriole: { model: "Pixel 6", avdDevice: "pixel_6", apiLevel: 31 },
  bluejay: { model: "Pixel 6a", avdDevice: "pixel_6a", apiLevel: 32 },
  shiba: { model: "Pixel 8", avdDevice: "pixel_8", apiLevel: 34 },
  husky: { model: "Pixel 8 Pro", avdDevice: "pixel_8_pro", apiLevel: 34 },
  akita: { model: "Pixel 8a", avdDevice: "pixel_8a", apiLevel: 34 },
  comet: { model: "Pixel 9", avdDevice: "pixel_9", apiLevel: 35 },
  tegu: { model: "Pixel 9 Pro", avdDevice: "pixel_9_pro", apiLevel: 35 },
  caiman: { model: "Pixel 9 Pro Fold", avdDevice: "pixel_9_pro_fold", apiLevel: 35 },
  tokay: { model: "Pixel 9 Pro XL", avdDevice: "pixel_9_pro_xl", apiLevel: 35 },
};

/** Default API level when the phone's codename is unknown. */
export const DEFAULT_RESCUE_API = 34;

/** Model name for a codename, with a generic fallback such as "Android device (foo)". */
export function modelForProduct(product: string): string {
  const known = PIXEL_PRODUCTS[product];
  if (known !== undefined) return known.model;
  return product === "" ? "Android device" : `Android device (${product})`;
}

/** The fastboot executable next to adb, in the same platform-tools folder. */
export function fastbootPathFor(adbPath: string): string {
  const path = /^[A-Za-z]:\\/.test(adbPath) || adbPath.includes("\\") ? win32 : posix;
  const name = path.basename(adbPath);
  const fastbootName = /\.exe$/i.test(name) ? "fastboot.exe" : "fastboot";
  const dir = path.dirname(adbPath);
  if (dir === "." || dir === "") return fastbootName;
  return path.join(dir, fastbootName);
}

export interface FastbootDevice {
  readonly serial: string;
}

/** Parse `fastboot devices`. Blank lines, waiting messages and headers are ignored. */
export function parseFastbootDevices(output: string): FastbootDevice[] {
  const devices: FastbootDevice[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("<") || line.startsWith("*") || line.toLowerCase().startsWith("list of devices")) {
      continue;
    }
    const match = /^(\S+)\s+(fastboot|no permissions.*|unknown.*)$/i.exec(line);
    if (match?.[1] === undefined) continue;
    devices.push({ serial: match[1] });
  }
  return devices;
}

export interface FastbootVars {
  readonly product?: string;
  readonly bootloaderVersion?: string;
  readonly slot?: string;
  readonly slotCount?: string;
}

/**
 * Parse `fastboot getvar all`. Real output lands on stderr and prefixes each line
 * with "(bootloader)", and includes duplicated variables and a "Finished" line.
 */
export function parseFastbootGetvars(output: string): FastbootVars {
  const variables = new Map<string, string>();
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^\(bootloader\)\s*/i, "");
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (match?.[1] === undefined) continue;
    const key = match[1].toLowerCase();
    const value = (match[2] ?? "").trim();
    if (key === "all" || key === "finished. total time" || value === "") {
      if (value !== "" && key !== "all") variables.set(key, value);
      continue;
    }
    if (!variables.has(key)) variables.set(key, value);
  }
  const product = variables.get("product");
  const bootloaderVersion = variables.get("version-bootloader") ?? variables.get("bootloader");
  const slot = variables.get("current-slot") ?? variables.get("slot");
  const slotCount = variables.get("slot-count");
  return {
    ...(product === undefined ? {} : { product }),
    ...(bootloaderVersion === undefined ? {} : { bootloaderVersion }),
    ...(slot === undefined ? {} : { slot }),
    ...(slotCount === undefined ? {} : { slotCount }),
  };
}

/** Combines a fastboot serial and parsed variables into the info shown in the UI. */
export function buildFastbootInfo(serial: string, vars: FastbootVars): FastbootInfo {
  const product = vars.product ?? "";
  return {
    serial,
    product,
    model: modelForProduct(product),
    ...(vars.bootloaderVersion === undefined ? {} : { bootloaderVersion: vars.bootloaderVersion }),
    ...(vars.slot === undefined ? {} : { slot: vars.slot }),
    ...(vars.slotCount === undefined ? {} : { slotCount: vars.slotCount }),
  };
}

export interface FastbootRun {
  readonly stdout: string;
  readonly stderr: string;
}

export type FastbootRunner = (args: readonly string[], options?: { readonly timeoutMs?: number }) => Promise<FastbootRun>;

const FASTBOOT_NOT_FOUND =
  "fastboot was not found next to adb. Install Android platform tools, or set ADB_PATH to platform-tools' adb.";

/** Runs fastboot with an argument array through execFile (never a shell). */
export function createFastbootRunner(fastbootPath: string, defaultTimeoutMs = 15_000): FastbootRunner {
  return (args, options) =>
    new Promise<FastbootRun>((resolve, reject) => {
      const timeout = options?.timeoutMs ?? defaultTimeoutMs;
      execFile(
        fastbootPath,
        [...args],
        { encoding: "utf8", timeout, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
        (error, stdout, stderr) => {
          if (error === null) {
            resolve({ stdout, stderr });
            return;
          }
          let reason: string;
          if (error.code === "ENOENT") {
            reason = FASTBOOT_NOT_FOUND;
          } else if (error.killed === true) {
            reason = `fastboot timed out after ${timeout} ms.`;
          } else {
            reason = `fastboot ${args.join(" ")} failed${typeof error.code === "number" ? ` with code ${error.code}` : ""}.`;
          }
          const detail = `${stdout}\n${stderr}`.trim();
          reject(new Error(detail === "" ? reason : `${reason} ${detail}`));
        },
      );
    });
}

/** Reads the connected fastboot device and its variables. */
export async function identifyFastboot(run: FastbootRunner, serial?: string): Promise<FastbootInfo> {
  const listed = await run(["devices"]);
  const devices = parseFastbootDevices(`${listed.stdout}\n${listed.stderr}`);
  const target =
    serial === undefined
      ? devices.length === 1
        ? devices[0]
        : undefined
      : devices.find((device) => device.serial === serial);
  if (target === undefined) {
    if (serial !== undefined) {
      throw new Error(`No fastboot device with serial ${serial} was found. Connect it in bootloader mode and try again.`);
    }
    if (devices.length === 0) {
      throw new Error(
        "No phone was found in fastboot mode. Power the phone off, then hold Power and Volume down until the bootloader screen appears, and connect it by USB.",
      );
    }
    throw new Error(
      `Several phones are in fastboot mode (${devices.map((d) => d.serial).join(", ")}). Disconnect all but one and try again.`,
    );
  }
  const got = await run(["-s", target.serial, "getvar", "all"]);
  const vars = parseFastbootGetvars(`${got.stdout}\n${got.stderr}`);
  return buildFastbootInfo(target.serial, vars);
}

/** Leaves the bootloader and restarts Android. */
export async function rebootFromFastboot(run: FastbootRunner, serial: string): Promise<void> {
  await run(["-s", serial, "reboot"]);
}
