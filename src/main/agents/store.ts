import type { TokenStorage } from "../../shared/agents.js";
import { generateToken, tokensEqual } from "./tokens.js";

/** Encrypts and decrypts the token at rest. Electron's safeStorage supplies this when available. */
export interface TokenCipher {
  encrypt(text: string): Buffer;
  decrypt(data: Buffer): string;
}

export interface TokenFile {
  read(): Buffer | undefined;
  write(data: Buffer, mode: number): void;
}

const TOKEN_PATTERN = /^gh_[A-Za-z0-9_-]{43}$/;

/**
 * One token for the MCP server, created on first start and kept in the app data folder.
 * It is encrypted with the OS secure storage when available; otherwise it is a plain file
 * that only the current user can read (mode 0600).
 */
export class TokenStore {
  private current: string;
  private stored: TokenStorage;

  constructor(
    private readonly file: TokenFile,
    private readonly cipher?: TokenCipher,
  ) {
    const existing = this.load();
    if (existing !== undefined) {
      this.current = existing.token;
      this.stored = existing.storage;
      if (this.cipher !== undefined && existing.storage === "plain") {
        this.stored = "encrypted";
        this.save();
      }
    } else {
      this.current = generateToken();
      this.stored = cipher === undefined ? "plain" : "encrypted";
      this.save();
    }
  }

  get token(): string {
    return this.current;
  }

  get storage(): TokenStorage {
    return this.stored;
  }

  matches(candidate: string): boolean {
    return tokensEqual(this.current, candidate);
  }

  /** Replaces the token; the old one stops working. */
  regenerate(): string {
    this.current = generateToken();
    this.stored = this.cipher === undefined ? "plain" : "encrypted";
    this.save();
    return this.current;
  }

  private load(): { token: string; storage: TokenStorage } | undefined {
    const raw = this.file.read();
    if (raw === undefined) return undefined;
    if (this.cipher !== undefined) {
      try {
        const text = this.cipher.decrypt(raw);
        if (TOKEN_PATTERN.test(text)) return { token: text, storage: "encrypted" };
      } catch {
        // The file may predate secure storage; try it as plain text below.
      }
    }
    const text = raw.toString("utf8").trim();
    if (TOKEN_PATTERN.test(text)) return { token: text, storage: "plain" };
    return undefined;
  }

  private save(): void {
    if (this.cipher !== undefined) {
      this.file.write(this.cipher.encrypt(this.current), 0o600);
    } else {
      this.file.write(Buffer.from(this.current, "utf8"), 0o600);
    }
  }
}
