import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pinSchema } from "../shared/device-pins.js";

/** Encrypts and decrypts PIN text. In the app this wraps Electron's safeStorage; tests inject a fake. */
export interface SecretCipher {
  encrypt(text: string): Buffer;
  decrypt(data: Buffer): string;
}

/** The stored PIN file. Values are base64 ciphertext only, never plain PINs. */
export interface PinFile {
  read(): string | undefined;
  write(text: string): void;
}

/** A JSON file at `path`. The folder is created on first write. */
export function nodePinFile(path: string): PinFile {
  return {
    read: () => (existsSync(path) ? readFileSync(path, "utf8") : undefined),
    write: (text) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text, { encoding: "utf8", mode: 0o600 });
    },
  };
}

/** What the hub may ask about saved PINs: whether one exists and its plaintext, never returned to clients. */
export interface PinReader {
  has(serial: string): boolean;
  get(serial: string): string | undefined;
}

interface StoredPins {
  readonly schemaVersion: 1;
  readonly pins: Record<string, string>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parsePins(raw: string | undefined): Record<string, string> {
  if (raw === undefined || raw.trim() === "") return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!isRecord(value) || !isRecord(value["pins"])) return {};
  const pins: Record<string, string> = {};
  for (const [serial, encrypted] of Object.entries(value["pins"])) {
    if (typeof encrypted === "string" && encrypted !== "") pins[serial] = encrypted;
  }
  return pins;
}

/**
 * Saved lock screen PINs per device serial, encrypted with Electron safeStorage only.
 * There is no plaintext fallback: when secure storage is unavailable, saving fails.
 * PINs are never logged or returned over IPC, MCP or the script API.
 */
export class DevicePinStore implements PinReader {
  private pins: Record<string, string>;

  constructor(
    private readonly file: PinFile,
    private readonly cipher: SecretCipher | undefined,
  ) {
    this.pins = parsePins(file.read());
  }

  /** True when this system can encrypt PINs. */
  available(): boolean {
    return this.cipher !== undefined;
  }

  has(serial: string): boolean {
    return typeof this.pins[serial] === "string";
  }

  /** Serials with a saved PIN. The PIN values are not included. */
  serials(): string[] {
    return Object.keys(this.pins).toSorted();
  }

  /** Decrypts the PIN for the unlock flow in main. Never send this to a renderer or client. */
  get(serial: string): string | undefined {
    const encrypted = this.pins[serial];
    if (encrypted === undefined || this.cipher === undefined) return undefined;
    try {
      const text = this.cipher.decrypt(Buffer.from(encrypted, "base64"));
      return text === "" ? undefined : text;
    } catch {
      return undefined;
    }
  }

  /** Encrypts and saves one device's PIN. Throws a user-facing error if secure storage is unavailable. */
  set(serial: string, pin: string): void {
    const parsed = pinSchema.safeParse(pin);
    if (!parsed.success) {
      throw new Error("Use a PIN of 4 to 12 digits.");
    }
    if (this.cipher === undefined) {
      throw new Error(
        "Secure storage isn't available on this system, so Ghosthands can't save a PIN. Check your operating system keyring, then try again.",
      );
    }
    let encrypted: Buffer;
    try {
      encrypted = this.cipher.encrypt(parsed.data);
    } catch {
      throw new Error(
        "Ghosthands couldn't encrypt the PIN with secure storage. Check that your operating system keyring is unlocked, then try again.",
      );
    }
    const next = { ...this.pins, [serial]: encrypted.toString("base64") };
    this.write(next);
    this.pins = next;
  }

  /** Removes a saved PIN. Returns true when one was saved before. */
  clear(serial: string): boolean {
    if (!this.has(serial)) return false;
    const next = { ...this.pins };
    delete next[serial];
    this.write(next);
    this.pins = next;
    return true;
  }

  private write(pins: Record<string, string>): void {
    const stored: StoredPins = { schemaVersion: 1, pins };
    this.file.write(`${JSON.stringify(stored, null, 2)}\n`);
  }
}
