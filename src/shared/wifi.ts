import type { MdnsService } from "./connect.js";

/** A paired Wi-Fi device Ghosthands remembers, keyed by its adb connect address (`ip:port`). */
export interface WifiDevice {
  readonly address: string;
  /** Hardware serial (`ro.serialno`), used to find the phone again when its connect port changes. */
  readonly serial?: string;
  /** True when Ghosthands reconnects it on start and after drops. */
  readonly enabled: boolean;
  /** ISO timestamp of the last successful connection, when known. */
  readonly lastConnectedAt?: string;
  /** The last reconnect error, when the last attempt failed. */
  readonly lastError?: string;
}

/** adb's mDNS service type for a phone with Wireless debugging on. */
export const ADB_CONNECT_SERVICE_TYPE = "_adb-tls-connect._tcp";

const WIFI_HOST = /^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/;

/** True for an adb Wi-Fi address such as 192.168.1.20:5555. */
export function isWifiAddress(value: string): boolean {
  const separator = value.lastIndexOf(":");
  if (separator <= 0 || separator === value.length - 1) return false;
  const host = value.slice(0, separator);
  const portText = value.slice(separator + 1);
  if (!WIFI_HOST.test(host) || !/^\d{1,5}$/.test(portText)) return false;
  const port = Number(portText);
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

/** True for a hardware serial such as R5CT1234ABCD. */
export function isDeviceSerial(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,64}$/.test(value);
}

/**
 * True when adb already reaches the phone through its network name, for example
 * `adb-R5CT1234ABCD-AbCdEf._adb-tls-connect._tcp`. adb connects paired phones this way on its own.
 */
export function isMdnsNameForSerial(deviceName: string, serial: string): boolean {
  const name = deviceName.toLowerCase();
  return name.startsWith(`adb-${serial}-`.toLowerCase()) && name.includes(`.${ADB_CONNECT_SERVICE_TYPE}`);
}

/**
 * Finds the connect service for a phone's serial. Android advertises Wireless
 * debugging as `adb-<serial>-<random>`, so the serial is the stable part.
 */
export function findWifiServiceForSerial(
  services: readonly MdnsService[],
  serial: string,
): MdnsService | undefined {
  const prefix = `adb-${serial}-`.toLowerCase();
  return services.find(
    (service) => service.type === ADB_CONNECT_SERVICE_TYPE && service.name.toLowerCase().startsWith(prefix),
  );
}
