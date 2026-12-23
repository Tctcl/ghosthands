import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export interface PasswordHashOptions {
  readonly N?: number;
  readonly r?: number;
  readonly p?: number;
  readonly keylen?: number;
  readonly salt?: Uint8Array;
}

interface ParsedHash {
  readonly N: number;
  readonly r: number;
  readonly p: number;
  readonly salt: Buffer;
  readonly hash: Buffer;
}

const DEFAULT_N = 16384;
const DEFAULT_R = 8;
const DEFAULT_P = 1;
const DEFAULT_KEYLEN = 64;
const MAX_PASSWORD_LENGTH = 4096;

function scryptAsync(
  password: string,
  salt: Uint8Array,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, options, (error, key) => {
      if (error !== null) reject(error);
      else resolve(key);
    });
  });
}

function isPowerOfTwo(value: number): boolean {
  return value > 0 && (value & (value - 1)) === 0;
}

function parsePasswordHash(stored: string): ParsedHash | undefined {
  if (stored.length > 1024) return undefined;
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return undefined;
  const [, nText, rText, pText, saltText, hashText] = parts;
  if (nText === undefined || rText === undefined || pText === undefined || saltText === undefined || hashText === undefined) {
    return undefined;
  }
  if (!/^\d+$/.test(nText) || !/^\d+$/.test(rText) || !/^\d+$/.test(pText)) return undefined;
  const N = Number(nText);
  const r = Number(rText);
  const p = Number(pText);
  if (!isPowerOfTwo(N) || N < 1024 || N > 1_048_576) return undefined;
  if (r < 1 || r > 32 || p < 1 || p > 16) return undefined;
  if (!/^[A-Za-z0-9_-]+$/.test(saltText) || !/^[A-Za-z0-9_-]+$/.test(hashText)) return undefined;
  const salt = Buffer.from(saltText, "base64url");
  const hash = Buffer.from(hashText, "base64url");
  if (salt.length < 8 || salt.length > 128 || hash.length < 16 || hash.length > 128) return undefined;
  return { N, r, p, salt, hash };
}

/** True when the configured value looks like a password hash this server can verify. */
export function isPasswordHashConfigured(stored: string | undefined): stored is string {
  return stored !== undefined && parsePasswordHash(stored) !== undefined;
}

/** Makes a scrypt hash string for DASHBOARD_PASSWORD_HASH. */
export async function hashPassword(password: string, options: PasswordHashOptions = {}): Promise<string> {
  if (password.length === 0) throw new Error("Use a password that is not empty.");
  if (password.length > MAX_PASSWORD_LENGTH) throw new Error("Use a password shorter than 4096 characters.");
  const N = options.N ?? DEFAULT_N;
  const r = options.r ?? DEFAULT_R;
  const p = options.p ?? DEFAULT_P;
  const keylen = options.keylen ?? DEFAULT_KEYLEN;
  if (!isPowerOfTwo(N) || N < 1024 || N > 1_048_576) throw new Error("scrypt N must be a power of two from 1024 to 1048576.");
  if (r < 1 || r > 32 || p < 1 || p > 16) throw new Error("scrypt parameters are out of range.");
  const salt = options.salt === undefined ? randomBytes(16) : Buffer.from(options.salt);
  const hash = await scryptAsync(password, salt, keylen, {
    N,
    r,
    p,
    maxmem: 128 * N * r + 64 * 1024 * 1024,
  });
  return `scrypt$${N}$${r}$${p}$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

/** Checks a password against a stored hash with timing-safe comparison. Never throws on bad input. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (password.length === 0 || password.length > MAX_PASSWORD_LENGTH) return false;
  const parsed = parsePasswordHash(stored);
  if (parsed === undefined) return false;
  try {
    const actual = await scryptAsync(password, parsed.salt, parsed.hash.length, {
      N: parsed.N,
      r: parsed.r,
      p: parsed.p,
      maxmem: 128 * parsed.N * parsed.r + 64 * 1024 * 1024,
    });
    return actual.length === parsed.hash.length && timingSafeEqual(actual, parsed.hash);
  } catch {
    return false;
  }
}
