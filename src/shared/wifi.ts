/** A paired Wi-Fi device Ghosthands remembers, keyed by its adb connect address (`ip:port`). */
export interface WifiDevice {
  readonly address: string;
  /** True when Ghosthands reconnects it on start and after drops. */
  readonly enabled: boolean;
  /** ISO timestamp of the last successful connection, when known. */
  readonly lastConnectedAt?: string;
  /** The last reconnect error, when the last attempt failed. */
  readonly lastError?: string;
}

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
