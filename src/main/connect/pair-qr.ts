import type { MdnsService, QrPairResult, QrPairInput } from "../../shared/connect.js";
import type { AdbRunner } from "../adb.js";
import { parseConnectOutput, parsePairOutput } from "../wifi.js";
import { findConnectService, findMdnsService, listMdnsServices } from "./mdns.js";

export interface QrPairOptions {
  readonly listServices?: () => Promise<
    | { readonly ok: true; readonly services: readonly MdnsService[]; readonly raw: string }
    | { readonly ok: false; readonly error: string; readonly raw: string }
  >;
  readonly wait?: (ms: number) => Promise<void>;
  readonly connectPollAttempts?: number;
  readonly connectPollDelayMs?: number;
  readonly remember?: (address: string) => void;
}

const PAIRING_TYPE = "_adb-tls-pairing._tcp";

function defaultWait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Completes Android's QR wireless debugging flow: find the pairing service that
 * matches the QR name, pair with the QR password, then find its connect service
 * and connect. Returns `waiting` until the phone appears in `adb mdns services`.
 */
export async function pairWithQr(
  runAdb: AdbRunner,
  input: QrPairInput,
  options: QrPairOptions = {},
): Promise<QrPairResult> {
  const list = options.listServices ?? (() => listMdnsServices(runAdb));
  const wait = options.wait ?? defaultWait;
  const attempts = options.connectPollAttempts ?? 10;
  const delayMs = options.connectPollDelayMs ?? 500;

  const first = await list();
  if (!first.ok) return { status: "error", error: first.error, raw: first.raw };
  const pairing = findMdnsService(first.services, PAIRING_TYPE, input.name);
  if (pairing === undefined) {
    return {
      status: "waiting",
      message: "Watching for the phone. On the phone, open Wireless debugging and choose Pair device with QR code.",
      raw: first.raw,
    };
  }

  let raw = first.raw;
  let pairOutput: string;
  try {
    pairOutput = (await runAdb(["pair", pairing.address, input.password], { timeoutMs: 30_000 })).toString("utf8");
  } catch (error) {
    return {
      status: "error",
      error: `Pairing failed: ${error instanceof Error ? error.message : String(error)} Keep the QR code on screen and try again.`,
      raw,
    };
  }
  raw += pairOutput;
  const paired = parsePairOutput(pairOutput);
  if (!paired.ok) {
    return {
      status: "error",
      error: `Pairing failed: ${paired.message} Generate a new code and scan it on the phone again.`,
      raw,
    };
  }

  let services: readonly MdnsService[] = first.services;
  let connect = findConnectService(services, input.name, pairing.host);
  for (let attempt = 0; connect === undefined && attempt < attempts; attempt += 1) {
    await wait(delayMs);
    const next = await list();
    if (!next.ok) continue;
    raw += next.raw;
    services = next.services;
    connect = findConnectService(services, input.name, pairing.host);
  }
  if (connect === undefined) {
    return {
      status: "error",
      error:
        "Paired, but the phone's connect service didn't appear. Keep Wireless debugging on and open the phone's Wireless debugging screen, then try again.",
      raw,
    };
  }

  let connectOutput: string;
  try {
    connectOutput = (await runAdb(["connect", connect.address], { timeoutMs: 20_000 })).toString("utf8");
  } catch (error) {
    return {
      status: "error",
      error: `Paired, but connecting failed: ${error instanceof Error ? error.message : String(error)} Check that the phone and PC are on the same Wi-Fi network.`,
      raw,
    };
  }
  raw += connectOutput;
  const connected = parseConnectOutput(connectOutput);
  if (!connected.ok) {
    return {
      status: "error",
      error: `Paired, but connecting failed: ${connected.message} Check that the phone and PC are on the same Wi-Fi network.`,
      raw,
    };
  }
  const serial = connected.serial ?? connect.address;
  options.remember?.(serial);
  return {
    status: "paired",
    message: `Paired and connected to ${serial}. Ghosthands remembers this phone and reconnects it when it drops.`,
    serial,
    raw,
  };
}
