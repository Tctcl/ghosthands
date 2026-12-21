import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  brandForVendorId,
  isKnownAndroidVendor,
  type UsbDetectResult,
  type UsbDeviceInfo,
} from "../../shared/connect.js";

/** Fixed PowerShell command that lists present USB devices with their PnP class and name. */
export const WINDOWS_PNP_COMMAND =
  "$ErrorActionPreference='SilentlyContinue'; Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -match '^USB\\\\VID_[0-9A-Fa-f]{4}&PID_' } | ForEach-Object { $_.InstanceId + '|' + $_.Class + '|' + $_.FriendlyName + '|' + $_.Status }";

const PHONE_NAME = /android|phone|mtp|adb|pixel|galaxy|redmi|xiaomi|oneplus|oppo|motorola|moto|sony|huawei|honor|nothing/i;

function isPhoneDevice(vendorId: string, name: string, deviceClass: string): boolean {
  return isKnownAndroidVendor(vendorId) || /AndroidUsbDeviceClass/i.test(deviceClass) || PHONE_NAME.test(name);
}

function addDevice(
  devices: UsbDeviceInfo[],
  seen: Set<string>,
  vendorId: string,
  productId: string | undefined,
  name: string | undefined,
  deviceClass: string,
): void {
  const vendor = vendorId.toLowerCase();
  const product = productId?.toLowerCase();
  const cleanName = name?.trim();
  const className = deviceClass.trim();
  if (!isPhoneDevice(vendor, cleanName ?? "", className)) return;
  const key = `${vendor}:${product ?? ""}:${cleanName ?? ""}`;
  if (seen.has(key)) return;
  seen.add(key);
  devices.push({
    vendorId: vendor,
    ...(product === undefined || product === "" ? {} : { productId: product }),
    ...(cleanName === undefined || cleanName === "" ? {} : { name: cleanName }),
    brand: brandForVendorId(vendor),
  });
}

/**
 * Parses the fixed PowerShell PnP listing. Each line is
 * `USB\VID_18D1&PID_4EE7\serial|AndroidUsbDeviceClass|Pixel 8|OK`.
 * Bare InstanceId lines are accepted too.
 */
export function parseWindowsPnpOutput(output: string): UsbDeviceInfo[] {
  const devices: UsbDeviceInfo[] = [];
  const seen = new Set<string>();
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "") continue;
    const parts = line.split("|").map((part) => part.trim());
    const instance = parts[0] ?? "";
    const match = /VID_([0-9A-Fa-f]{4})(?:&PID_([0-9A-Fa-f]{4}))?/.exec(instance);
    if (match?.[1] === undefined) continue;
    const productId = match[2];
    const deviceClass = parts.length >= 4 ? (parts[1] ?? "") : "";
    const name = parts.length >= 4 ? (parts[2] ?? "") : parts.length === 3 ? (parts[2] ?? parts[1] ?? "") : (parts[1] ?? "");
    addDevice(devices, seen, match[1], productId, name, deviceClass);
  }
  return devices;
}

/** One USB device read from Linux sysfs. */
export interface SysfsUsbEntry {
  readonly vendorId: string;
  readonly productId?: string;
  readonly product?: string;
  readonly manufacturer?: string;
}

/** Parses Linux /sys/bus/usb/devices entries into phones. Non-phone USB devices are dropped. */
export function parseSysfsUsbEntries(entries: readonly SysfsUsbEntry[]): UsbDeviceInfo[] {
  const devices: UsbDeviceInfo[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const vendorId = entry.vendorId.trim();
    if (!/^[0-9A-Fa-f]{4}$/.test(vendorId)) continue;
    const name = [entry.manufacturer, entry.product]
      .map((part) => part?.trim())
      .filter((part): part is string => part !== undefined && part !== "")
      .join(" ");
    addDevice(devices, seen, vendorId, entry.productId?.trim(), name === "" ? undefined : name, "");
  }
  return devices;
}

export type PowerShellRunner = (command: string, args: readonly string[], timeoutMs: number) => Promise<string>;

function runPowerShellDefault(command: string, args: readonly string[], timeoutMs: number): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    execFile(
      command,
      [...args],
      { encoding: "utf8", timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve(stdout);
          return;
        }
        const detail = stderr.trim();
        const reason =
          error.killed === true
            ? `The USB device check timed out after ${timeoutMs} ms.`
            : error.code === "ENOENT"
              ? "PowerShell was not found. USB detection needs Windows PowerShell."
              : `The USB device check failed: ${error.message}`;
        reject(new Error(detail === "" ? reason : `${reason} ${detail}`));
      },
    );
  });
}

async function readLinuxSysfs(): Promise<SysfsUsbEntry[]> {
  const root = "/sys/bus/usb/devices";
  let names: string[];
  try {
    names = await readdir(root);
  } catch {
    return [];
  }
  const entries: SysfsUsbEntry[] = [];
  for (const name of names) {
    const dir = join(root, name);
    const read = async (file: string): Promise<string | undefined> => {
      try {
        return (await readFile(join(dir, file), "utf8")).trim();
      } catch {
        return undefined;
      }
    };
    const vendorId = await read("idVendor");
    if (vendorId === undefined || vendorId === "") continue;
    const productId = await read("idProduct");
    const product = await read("product");
    const manufacturer = await read("manufacturer");
    entries.push({
      vendorId,
      ...(productId === undefined || productId === "" ? {} : { productId }),
      ...(product === undefined || product === "" ? {} : { product }),
      ...(manufacturer === undefined || manufacturer === "" ? {} : { manufacturer }),
    });
  }
  return entries;
}

export interface DetectUsbOptions {
  readonly platform: string;
  readonly runPowerShell?: PowerShellRunner;
  readonly readSysfs?: () => Promise<readonly SysfsUsbEntry[]>;
  readonly timeoutMs?: number;
}

/** Detects phone-like USB devices before adb authorization. Windows uses PnP, Linux reads sysfs. */
export async function detectUsbDevices(options: DetectUsbOptions): Promise<UsbDetectResult> {
  if (options.platform === "win32") {
    const runner = options.runPowerShell ?? runPowerShellDefault;
    try {
      const raw = await runner(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_PNP_COMMAND],
        options.timeoutMs ?? 6000,
      );
      return { ok: true, devices: parseWindowsPnpOutput(raw), raw };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error), raw: "" };
    }
  }
  if (options.platform === "linux") {
    try {
      const entries = await (options.readSysfs ?? readLinuxSysfs)();
      const raw = entries
        .map((entry) => `idVendor=${entry.vendorId} idProduct=${entry.productId ?? ""} ${entry.manufacturer ?? ""} ${entry.product ?? ""}`)
        .join("\n");
      return { ok: true, devices: parseSysfsUsbEntries(entries), raw };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error), raw: "" };
    }
  }
  return { ok: true, devices: [], raw: "" };
}
