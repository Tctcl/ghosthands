import type { BrowserKind } from "../shared/protocol.js";

export type Bytes = Uint8Array<ArrayBuffer>;

/** The part of WebCrypto the link needs. Browser code uses globalThis.crypto. */
export interface CryptoLike {
  readonly subtle: SubtleCrypto;
  getRandomValues<T extends ArrayBufferView>(array: T): T;
  randomUUID(): string;
}

export function webCrypto(): CryptoLike {
  const crypto = globalThis.crypto;
  return {
    subtle: crypto.subtle,
    getRandomValues: <T extends ArrayBufferView>(array: T): T => crypto.getRandomValues(array as ArrayBufferView<ArrayBuffer>) as T,
    randomUUID: () => crypto.randomUUID(),
  };
}

export function toHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

export function fromHex(value: string): Bytes {
  if (value.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(value)) throw new Error("Not hex.");
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

/** Protocol values are hex, but accepting base64 too keeps pairing tolerant of either encoding. */
export function decodeBytes(value: string): Bytes {
  if (value.length > 0 && value.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(value)) return fromHex(value);
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function utf8(value: string): Bytes {
  const encoded = encoder.encode(value);
  return new Uint8Array(encoded);
}

export function fromUtf8(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

export function randomHex(crypto: CryptoLike, bytes: number): string {
  const buffer = new Uint8Array(bytes);
  crypto.getRandomValues(buffer);
  return toHex(buffer);
}

export function randomUuid(crypto: CryptoLike): string {
  return crypto.randomUUID();
}

export async function hmacHex(crypto: CryptoLike, key: string | Uint8Array, message: string): Promise<string> {
  const keyBytes: Bytes = typeof key === "string" ? utf8(key) : new Uint8Array(key);
  const hmacKey = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", hmacKey, utf8(message));
  return toHex(new Uint8Array(signature));
}

export async function pbkdf2(crypto: CryptoLike, code: string, salt: string, iterations = 600_000): Promise<Bytes> {
  const baseKey = await crypto.subtle.importKey("raw", utf8(code), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: utf8(salt), iterations, hash: "SHA-256" },
    baseKey,
    256,
  );
  return new Uint8Array(bits);
}

export async function decryptAesGcm(
  crypto: CryptoLike,
  keyBytes: Uint8Array,
  iv: Uint8Array,
  ciphertext: Uint8Array,
): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", new Uint8Array(keyBytes), "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(iv) }, key, new Uint8Array(ciphertext));
  return new Uint8Array(plain);
}

/** Constant-time comparison of two equal-length hex strings. */
export function sameHex(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

export function browserKindFromUserAgent(userAgent: string): BrowserKind {
  if (userAgent.includes("Firefox/")) return "firefox";
  if (userAgent.includes("Edg/")) return "edge";
  return "chrome";
}
