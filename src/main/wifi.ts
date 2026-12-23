import type { RescueActionResult, WifiPairInput } from "../shared/rescue.js";
import { isDeviceSerial } from "../shared/wifi.js";
import type { AdbRunner } from "./adb.js";

export interface PairOutcome {
  readonly ok: boolean;
  readonly message: string;
  readonly serial?: string;
}

/** Parse `adb pair host:port code`. Success prints "Successfully paired to ...". */
export function parsePairOutput(output: string): PairOutcome {
  const text = output.trim();
  const success = /Successfully paired to\s+([^\s]+)/i.exec(text);
  if (success?.[1] !== undefined) {
    return { ok: true, message: `Paired with ${success[1]}.`, serial: success[1] };
  }
  if (text === "") return { ok: false, message: "adb pair returned no output." };
  return { ok: false, message: text };
}

/** Parses `adb shell getprop ro.serialno` into the phone's hardware serial, or undefined. */
export function parseDeviceSerial(output: string): string | undefined {
  const line = output.split(/\r?\n/, 1)[0]?.trim() ?? "";
  return isDeviceSerial(line) ? line : undefined;
}

/** Parse `adb connect host:port`. adb exits 0 even when the connection fails, so read the text. */
export function parseConnectOutput(output: string): PairOutcome {
  const text = output.trim();
  const connected = /(?:already )?connected to\s+([^\s]+)/i.exec(text);
  if (connected?.[1] !== undefined) {
    const address = connected[1].replace(/^['"]|['"]$/g, "");
    return { ok: true, message: `Connected to ${address}.`, serial: address };
  }
  if (/failed to connect|cannot connect|unable to connect|connection refused|no route to host/i.test(text)) {
    return { ok: false, message: text };
  }
  if (text === "") return { ok: false, message: "adb connect returned no output." };
  return { ok: false, message: text };
}

/** Connects to an already paired phone over Wi-Fi with adb connect. */
export async function connectWifi(
  run: AdbRunner,
  input: { readonly host: string; readonly port: number },
): Promise<RescueActionResult> {
  const address = `${input.host}:${input.port}`;
  let output: string;
  try {
    output = (await run(["connect", address], { timeoutMs: 20_000 })).toString("utf8");
  } catch (error) {
    return {
      ok: false,
      error: `Connecting failed: ${error instanceof Error ? error.message : String(error)} Check the IP address and the connect port in Wireless debugging.`,
    };
  }
  const connected = parseConnectOutput(output);
  if (!connected.ok) {
    return {
      ok: false,
      error: `Connecting failed: ${connected.message} Check the IP address and the connect port in Wireless debugging.`,
    };
  }
  return { ok: true, message: `Connected to ${address}.`, serial: connected.serial ?? address };
}

/** Pairs over Wi-Fi, then connects on the connect port. All adb calls use argument arrays with timeouts. */
export async function pairAndConnect(run: AdbRunner, input: WifiPairInput): Promise<RescueActionResult> {
  const pairingAddress = `${input.host}:${input.pairingPort}`;
  let pairOutput: string;
  try {
    pairOutput = (await run(["pair", pairingAddress, input.code], { timeoutMs: 30_000 })).toString("utf8");
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  const paired = parsePairOutput(pairOutput);
  if (!paired.ok) {
    return {
      ok: false,
      error: `Pairing failed: ${paired.message} Check the IP address, pairing port and the 6-digit code in Wireless debugging, then try again.`,
    };
  }
  const connectAddress = `${input.host}:${input.connectPort}`;
  let connectOutput: string;
  try {
    connectOutput = (await run(["connect", connectAddress], { timeoutMs: 20_000 })).toString("utf8");
  } catch (error) {
    return {
      ok: false,
      error: `Paired, but connecting failed: ${error instanceof Error ? error.message : String(error)} Check the IP address and the connect port in Wireless debugging.`,
    };
  }
  const connected = parseConnectOutput(connectOutput);
  if (!connected.ok) {
    return {
      ok: false,
      error: `Paired, but connecting failed: ${connected.message} Check the IP address and the connect port in Wireless debugging.`,
    };
  }
  return {
    ok: true,
    message: `Paired and connected to ${connectAddress}.`,
    serial: connectAddress,
  };
}
