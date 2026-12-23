import { resolve } from "node:path";

/** The only module in the stats server that reads environment variables. */
export interface StatsConfig {
  readonly port: number;
  readonly host: string;
  readonly dataDir: string;
  /** scrypt hash from DASHBOARD_PASSWORD_HASH. Undefined means the dashboard refuses to serve. */
  readonly passwordHash?: string;
  readonly keepDays: number;
  /** Trust x-forwarded-for for rate limiting only, never for logs or storage. */
  readonly trustProxy: boolean;
}

export const DEFAULT_PORT = 8787;
export const DEFAULT_HOST = "127.0.0.1";
export const DEFAULT_KEEP_DAYS = 90;

function parseInteger(name: string, raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = raw.trim();
  if (!/^\d+$/.test(value)) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
  }
  return number;
}

function parseBoolean(raw: string | undefined): boolean {
  if (raw === undefined) return false;
  const value = raw.trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

export function loadStatsConfig(env: NodeJS.ProcessEnv = process.env): StatsConfig {
  const port = parseInteger("PORT", env["PORT"], DEFAULT_PORT, 0, 65535);
  const host = env["HOST"]?.trim() || DEFAULT_HOST;
  if (/\s/.test(host) || host.length > 255) {
    throw new Error("HOST must be a hostname or IP address without spaces.");
  }
  const keepDays = parseInteger("KEEP_DAYS", env["KEEP_DAYS"], DEFAULT_KEEP_DAYS, 1, 3650);
  const dataDirRaw = env["DATA_DIR"]?.trim();
  const dataDir = resolve(dataDirRaw === undefined || dataDirRaw === "" ? "stats-data" : dataDirRaw);
  const hashRaw = env["DASHBOARD_PASSWORD_HASH"]?.trim();
  return {
    port,
    host,
    dataDir,
    ...(hashRaw === undefined || hashRaw === "" ? {} : { passwordHash: hashRaw }),
    keepDays,
    trustProxy: parseBoolean(env["TRUST_PROXY"]),
  };
}
