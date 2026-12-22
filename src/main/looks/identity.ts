import { serialSchema } from "../../shared/actions/schemas.js";
import type { AdbRunner } from "../adb.js";

/** Pure parsing and caching for stable device hardware ids. */

export interface SwitchIdentity {
  readonly serial?: string | undefined;
  readonly mac?: string | undefined;
}

const HARDWARE_ID_PATTERN = /^[A-Za-z0-9._:-]+$/;

/** Trims a single-line property value, or returns undefined when it is unusable. */
export function parseSerialnoOutput(output: string): string | undefined {
  const line = output.split(/\r?\n/).find((entry) => entry.trim() !== "");
  if (line === undefined) return undefined;
  const value = line.trim();
  if (value === "" || value.length > 128 || !HARDWARE_ID_PATTERN.test(value)) return undefined;
  return value;
}

/** Normalises a MAC address to upper-case pairs separated by colons. */
export function normalizeMac(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const cleaned = raw.trim().replaceAll("-", ":").toUpperCase();
  return /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(cleaned) ? cleaned : undefined;
}

/**
 * Picks the Switch's stable hardware id: its console serial, else its MAC, else its IP.
 * The IP is the fallback so a Switch still gets a look before its identity is known.
 */
export function switchHardwareId(ip: string, identity?: SwitchIdentity): string {
  const serial = parseSerialnoOutput(identity?.serial ?? "");
  if (serial !== undefined) return serial;
  const mac = normalizeMac(identity?.mac);
  if (mac !== undefined) return mac;
  return ip.trim();
}

export interface IdentityResolverOptions {
  readonly runAdb: AdbRunner;
  /** Reads the serial or MAC from the Switch driver when one is available. */
  readonly switchIdentity?: (ip: string) => Promise<SwitchIdentity | undefined>;
  readonly log?: (line: string) => void;
}

/**
 * Resolves stable hardware ids for connected devices and caches them per connection.
 * `pruneAndroid` forgets cache entries for connections that are no longer present.
 */
export class HardwareIdentityResolver {
  private readonly androidCache = new Map<string, Promise<string>>();
  private readonly switchCache = new Map<string, Promise<string>>();

  constructor(private readonly options: IdentityResolverOptions) {}

  pruneAndroid(activeSerials: readonly string[]): void {
    const active = new Set(activeSerials);
    for (const serial of this.androidCache.keys()) {
      if (!active.has(serial)) this.androidCache.delete(serial);
    }
  }

  pruneSwitch(activeIps: readonly string[]): void {
    const active = new Set(activeIps);
    for (const ip of this.switchCache.keys()) {
      if (!active.has(ip)) this.switchCache.delete(ip);
    }
  }

  /** Android's ro.serialno is the same over USB and Wi-Fi; fall back to the connection serial. */
  resolveAndroid(serial: string): Promise<string> {
    const cached = this.androidCache.get(serial);
    if (cached !== undefined) return cached;
    const pending = this.readAndroidSerial(serial).then((hardwareId) => hardwareId ?? serial);
    this.androidCache.set(serial, pending);
    return pending;
  }

  /** Switch serial or MAC from the driver when available, else its IP. */
  resolveSwitch(ip: string, identity?: SwitchIdentity): Promise<string> {
    const cached = this.switchCache.get(ip);
    if (cached !== undefined) return cached;
    const pending = (async () => {
      if (identity !== undefined) return switchHardwareId(ip, identity);
      let fromDriver: SwitchIdentity | undefined;
      if (this.options.switchIdentity !== undefined) {
        try {
          fromDriver = await this.options.switchIdentity(ip);
        } catch (error) {
          this.options.log?.(`Could not read the Switch identity: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      return switchHardwareId(ip, fromDriver);
    })();
    this.switchCache.set(ip, pending);
    return pending;
  }

  private async readAndroidSerial(serial: string): Promise<string | undefined> {
    const parsed = serialSchema.safeParse(serial);
    if (!parsed.success) return undefined;
    try {
      const output = await this.options.runAdb(
        ["-s", parsed.data, "shell", "getprop", "ro.serialno"],
        { timeoutMs: 4_000 },
      );
      return parseSerialnoOutput(output.toString("utf8"));
    } catch (error) {
      this.options.log?.(`Could not read ro.serialno for ${serial}: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  }
}
