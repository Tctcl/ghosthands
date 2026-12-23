import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { WifiDevice } from "../shared/wifi.js";
import { isDeviceSerial, isWifiAddress } from "../shared/wifi.js";

/** Where remembered Wi-Fi devices are kept. Tests pass an in-memory file. */
export interface WifiDeviceFile {
  read(): string | undefined;
  write(text: string): void;
}

/** A JSON file at `path`. The folder is created on first write. */
export function nodeWifiDeviceFile(path: string): WifiDeviceFile {
  return {
    read: () => (existsSync(path) ? readFileSync(path, "utf8") : undefined),
    write: (text) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text, { encoding: "utf8", mode: 0o600 });
    },
  };
}

function parseRecord(value: unknown): WifiDevice | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const address = "address" in value ? value.address : undefined;
  if (typeof address !== "string" || !isWifiAddress(address)) return undefined;
  const serial = "serial" in value ? value.serial : undefined;
  if (serial !== undefined && (typeof serial !== "string" || !isDeviceSerial(serial))) return undefined;
  const enabled = "enabled" in value ? value.enabled : true;
  if (typeof enabled !== "boolean") return undefined;
  const lastConnectedAt = "lastConnectedAt" in value ? value.lastConnectedAt : undefined;
  if (lastConnectedAt !== undefined && typeof lastConnectedAt !== "string") return undefined;
  const lastError = "lastError" in value ? value.lastError : undefined;
  if (lastError !== undefined && typeof lastError !== "string") return undefined;
  return {
    address,
    ...(serial === undefined ? {} : { serial }),
    enabled,
    ...(lastConnectedAt === undefined ? {} : { lastConnectedAt }),
    ...(lastError === undefined ? {} : { lastError }),
  };
}

/** Parses the remembered Wi-Fi devices file. Broken JSON or bad entries become an empty list. */
export function parseWifiDevices(raw: string | undefined): WifiDevice[] {
  if (raw === undefined) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return [];
  const devices = "devices" in value ? value.devices : undefined;
  if (!Array.isArray(devices)) return [];
  const records: WifiDevice[] = [];
  const seen = new Set<string>();
  for (const item of devices) {
    const record = parseRecord(item);
    if (record === undefined || seen.has(record.address)) continue;
    seen.add(record.address);
    records.push(record);
  }
  return records;
}

export function serializeWifiDevices(devices: readonly WifiDevice[]): string {
  return JSON.stringify({ schemaVersion: 1, devices });
}

/**
 * Remembers paired Wi-Fi devices (`ip:port`) across restarts, with one toggle
 * per device for automatic reconnection and the phone's serial when known.
 */
export class WifiDeviceStore {
  private devices: WifiDevice[];

  constructor(
    private readonly file: WifiDeviceFile,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.devices = parseWifiDevices(file.read());
  }

  list(): WifiDevice[] {
    return this.devices.map((device) => ({ ...device }));
  }

  find(address: string): WifiDevice | undefined {
    const found = this.devices.find((device) => device.address === address);
    return found === undefined ? undefined : { ...found };
  }

  /** Stores a paired device and turns automatic reconnection on for it, keeping its serial when known. */
  remember(address: string): WifiDevice {
    if (!isWifiAddress(address)) throw new Error(`Not a Wi-Fi device address: ${address}`);
    const existing = this.devices.find((device) => device.address === address);
    const record: WifiDevice = {
      address,
      ...(existing?.serial === undefined ? {} : { serial: existing.serial }),
      enabled: true,
      lastConnectedAt: this.now().toISOString(),
    };
    const index = this.devices.findIndex((device) => device.address === address);
    if (index === -1) this.devices = [...this.devices, record];
    else this.devices = this.devices.map((device, i) => (i === index ? record : device));
    this.save();
    return { ...record };
  }

  /** Stores the phone's hardware serial so it can be found again when its connect port changes. */
  setSerial(address: string, serial: string): WifiDevice | undefined {
    if (!isDeviceSerial(serial)) return undefined;
    const index = this.devices.findIndex((device) => device.address === address);
    if (index === -1) return undefined;
    const existing = this.devices[index];
    if (existing === undefined) return undefined;
    if (existing.serial === serial) return { ...existing };
    const updated: WifiDevice = { ...existing, serial };
    this.devices = this.devices.map((device, i) => (i === index ? updated : device));
    this.save();
    return { ...updated };
  }

  /**
   * Moves a remembered device to a new address after the phone's connect port
   * changed. When the new address is already remembered, this record is folded
   * into that one (filling in its serial when missing) and removed.
   */
  relocate(address: string, nextAddress: string): WifiDevice | undefined {
    if (!isWifiAddress(nextAddress)) throw new Error(`Not a Wi-Fi device address: ${nextAddress}`);
    const existing = this.devices.find((device) => device.address === address);
    if (existing === undefined) return undefined;
    if (address === nextAddress) return { ...existing };
    const target = this.devices.find((device) => device.address === nextAddress);
    if (target !== undefined) {
      const merged: WifiDevice = {
        ...target,
        ...(target.serial !== undefined || existing.serial === undefined ? {} : { serial: existing.serial }),
      };
      this.devices = this.devices
        .filter((device) => device.address !== address)
        .map((device) => (device.address === nextAddress ? merged : device));
      this.save();
      return { ...merged };
    }
    const moved: WifiDevice = { ...existing, address: nextAddress };
    this.devices = this.devices.map((device) => (device.address === address ? moved : device));
    this.save();
    return { ...moved };
  }

  setEnabled(address: string, enabled: boolean): WifiDevice | undefined {
    const index = this.devices.findIndex((device) => device.address === address);
    if (index === -1) return undefined;
    const existing = this.devices[index];
    if (existing === undefined) return undefined;
    if (existing.enabled === enabled) return { ...existing };
    const updated: WifiDevice = { ...existing, enabled };
    this.devices = this.devices.map((device, i) => (i === index ? updated : device));
    this.save();
    return { ...updated };
  }

  /** Records the result of a connect attempt, clearing lastError when null. */
  setStatus(
    address: string,
    patch: { readonly lastConnectedAt?: string; readonly lastError?: string | null },
  ): WifiDevice | undefined {
    const index = this.devices.findIndex((device) => device.address === address);
    if (index === -1) return undefined;
    const existing = this.devices[index];
    if (existing === undefined) return undefined;
    const lastConnectedAt = patch.lastConnectedAt ?? existing.lastConnectedAt;
    const nextError = patch.lastError === undefined ? existing.lastError : (patch.lastError ?? undefined);
    const updated: WifiDevice = {
      address: existing.address,
      ...(existing.serial === undefined ? {} : { serial: existing.serial }),
      enabled: existing.enabled,
      ...(lastConnectedAt === undefined ? {} : { lastConnectedAt }),
      ...(nextError === undefined ? {} : { lastError: nextError }),
    };
    this.devices = this.devices.map((device, i) => (i === index ? updated : device));
    this.save();
    return { ...updated };
  }

  remove(address: string): boolean {
    const next = this.devices.filter((device) => device.address !== address);
    if (next.length === this.devices.length) return false;
    this.devices = next;
    this.save();
    return true;
  }

  private save(): void {
    this.file.write(serializeWifiDevices(this.devices));
  }
}
