import type { ConnectActionOutcome } from "../../shared/connect.js";
import type { AdbRunner } from "../adb.js";
import { parseConnectOutput } from "../wifi.js";

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function isUsableIpv4(value: string): boolean {
  const match = IPV4.exec(value);
  if (match === null) return false;
  for (let index = 1; index <= 4; index += 1) {
    const part = Number(match[index] ?? "");
    if (!Number.isInteger(part) || part < 0 || part > 255) return false;
  }
  return !value.startsWith("127.") && !value.startsWith("0.") && !value.startsWith("169.254.");
}

/**
 * Reads the phone's Wi-Fi IPv4 address from `ip route` or `ip addr show wlan0`.
 * Prefers a route that names wlan0 and has a src address.
 */
export function parsePhoneWifiAddress(output: string): string | undefined {
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.includes("wlan")) continue;
    const src = /\bsrc\s+(\d{1,3}(?:\.\d{1,3}){3})\b/.exec(line);
    if (src?.[1] !== undefined && isUsableIpv4(src[1])) return src[1];
  }
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    const src = /\bsrc\s+(\d{1,3}(?:\.\d{1,3}){3})\b/.exec(line);
    if (src?.[1] !== undefined && isUsableIpv4(src[1])) return src[1];
    const inet = /\binet\s+(\d{1,3}(?:\.\d{1,3}){3})\/\d+/.exec(line);
    if (inet?.[1] !== undefined && isUsableIpv4(inet[1])) return inet[1];
  }
  return undefined;
}

export interface SwitchWifiOptions {
  readonly wait?: (ms: number) => Promise<void>;
  readonly remember?: (address: string) => void;
}

function defaultWait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readPhoneIp(runAdb: AdbRunner, serial: string): Promise<{ readonly ip?: string; readonly raw: string }> {
  let raw = "";
  try {
    const route = (await runAdb(["-s", serial, "shell", "ip", "route"], { timeoutMs: 8000 })).toString("utf8");
    raw += route;
    const fromRoute = parsePhoneWifiAddress(route);
    if (fromRoute !== undefined) return { ip: fromRoute, raw };
  } catch {
    // Try the address listing next.
  }
  try {
    const addr = (
      await runAdb(["-s", serial, "shell", "ip", "-f", "inet", "addr", "show", "wlan0"], { timeoutMs: 8000 })
    ).toString("utf8");
    raw += addr;
    const fromAddr = parsePhoneWifiAddress(addr);
    if (fromAddr !== undefined) return { ip: fromAddr, raw };
  } catch {
    // The error below explains what to do.
  }
  return { raw };
}

/**
 * Switches an already authorized USB phone to Wi-Fi with `adb tcpip 5555`,
 * reads its Wi-Fi address, then connects on port 5555 and remembers it.
 */
export async function switchWiredToWifi(
  runAdb: AdbRunner,
  serial: string,
  options: SwitchWifiOptions = {},
): Promise<ConnectActionOutcome> {
  const wait = options.wait ?? defaultWait;
  const found = await readPhoneIp(runAdb, serial);
  if (found.ip === undefined) {
    return {
      ok: false,
      error:
        "Ghosthands couldn't read the phone's Wi-Fi address. Connect the phone to Wi-Fi first, then try again.",
      raw: found.raw,
    };
  }
  let raw = found.raw;
  try {
    const tcpip = (await runAdb(["-s", serial, "tcpip", "5555"], { timeoutMs: 10_000 })).toString("utf8");
    raw += tcpip;
  } catch (error) {
    return {
      ok: false,
      error: `Could not switch the phone to Wi-Fi: ${error instanceof Error ? error.message : String(error)} Keep the phone plugged in with USB debugging allowed.`,
      raw,
    };
  }
  await wait(1500);
  const address = `${found.ip}:5555`;
  let connectOutput: string;
  try {
    connectOutput = (await runAdb(["connect", address], { timeoutMs: 20_000 })).toString("utf8");
  } catch (error) {
    return {
      ok: false,
      error: `Switched the phone to TCP mode, but connecting failed: ${error instanceof Error ? error.message : String(error)} Keep the USB cable plugged in and try again.`,
      raw,
    };
  }
  raw += connectOutput;
  const connected = parseConnectOutput(connectOutput);
  if (!connected.ok) {
    return {
      ok: false,
      error: `Switched the phone to TCP mode, but connecting failed: ${connected.message} Check that the phone and PC are on the same Wi-Fi network.`,
      raw,
    };
  }
  const connectedSerial = connected.serial ?? address;
  options.remember?.(connectedSerial);
  return {
    ok: true,
    message: `Switched the phone to Wi-Fi at ${connectedSerial}. Ghosthands remembers this phone and reconnects it when it drops.`,
    serial: connectedSerial,
    raw,
  };
}

/** Connects to a manual ip:port address and remembers it when the connection works. */
export async function connectManual(
  runAdb: AdbRunner,
  address: string,
  options: Pick<SwitchWifiOptions, "remember"> = {},
): Promise<ConnectActionOutcome> {
  let output: string;
  try {
    output = (await runAdb(["connect", address], { timeoutMs: 20_000 })).toString("utf8");
  } catch (error) {
    return {
      ok: false,
      error: `Could not connect to ${address}: ${error instanceof Error ? error.message : String(error)} Check that Wireless debugging is on and the port is current.`,
      raw: "",
    };
  }
  const connected = parseConnectOutput(output);
  if (!connected.ok) {
    return {
      ok: false,
      error: `Could not connect to ${address}: ${connected.message} Check the IP address and connect port in Wireless debugging.`,
      raw: output,
    };
  }
  const serial = connected.serial ?? address;
  options.remember?.(serial);
  return {
    ok: true,
    message: `Connected to ${serial}. Ghosthands remembers this phone and reconnects it when it drops.`,
    serial,
    raw: output,
  };
}
