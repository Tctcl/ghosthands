import { describe, expect, it } from "vitest";
import { TokenStore, type TokenCipher, type TokenFile } from "./store.js";
import { tokensEqual } from "./tokens.js";

function memoryFile(initial?: Buffer): TokenFile & { data: Buffer | undefined; mode: number | undefined } {
  const file = {
    data: initial,
    mode: undefined as number | undefined,
    read: () => file.data,
    write: (data: Buffer, mode: number) => {
      file.data = data;
      file.mode = mode;
    },
  };
  return file;
}

const cipher: TokenCipher = {
  encrypt: (text) => Buffer.from([...Buffer.from(text, "utf8")].toReversed()),
  decrypt: (data) => Buffer.from([...data].toReversed()).toString("utf8"),
};

describe("TokenStore", () => {
  it("creates a token on first start and matches it in constant time", () => {
    const file = memoryFile();
    const store = new TokenStore(file);
    expect(store.token).toMatch(/^gh_[A-Za-z0-9_-]{43}$/);
    expect(store.storage).toBe("plain");
    expect(file.mode).toBe(0o600);
    expect(file.data?.toString("utf8")).toBe(store.token);
    expect(store.matches(store.token)).toBe(true);
    expect(store.matches(`${store.token}x`)).toBe(false);
    expect(store.matches("")).toBe(false);
  });

  it("loads the existing token from the file", () => {
    const file = memoryFile();
    const first = new TokenStore(file);
    const second = new TokenStore(file);
    expect(second.token).toBe(first.token);
    expect(second.matches(first.token)).toBe(true);
  });

  it("encrypts the file when a cipher is available and decrypts it on load", () => {
    const file = memoryFile();
    const store = new TokenStore(file, cipher);
    expect(store.storage).toBe("encrypted");
    expect(file.mode).toBe(0o600);
    expect(file.data?.toString("utf8")).not.toContain(store.token);
    expect(file.data?.toString("utf8")).not.toContain("gh_");
    const loaded = new TokenStore(file, cipher);
    expect(loaded.token).toBe(store.token);
    expect(loaded.storage).toBe("encrypted");
    expect(loaded.matches(store.token)).toBe(true);
  });

  it("regenerates the token so the old one stops matching", () => {
    const file = memoryFile();
    const store = new TokenStore(file, cipher);
    const old = store.token;
    const next = store.regenerate();
    expect(next).not.toBe(old);
    expect(store.token).toBe(next);
    expect(store.matches(old)).toBe(false);
    expect(store.matches(next)).toBe(true);
    expect(new TokenStore(file, cipher).token).toBe(next);
  });

  it("encrypts a plain token file when a cipher becomes available", () => {
    const file = memoryFile();
    const plain = new TokenStore(file);
    const encrypted = new TokenStore(file, cipher);
    expect(encrypted.token).toBe(plain.token);
    expect(encrypted.storage).toBe("encrypted");
    expect(file.data?.toString("utf8")).not.toContain(plain.token);
  });

  it("replaces a broken file with a fresh token", () => {
    const file = memoryFile(Buffer.from("{not a token"));
    const store = new TokenStore(file);
    expect(store.token).toMatch(/^gh_/);
    expect(file.data?.toString("utf8")).toBe(store.token);
  });
});

describe("tokensEqual", () => {
  it("compares tokens in constant time", () => {
    expect(tokensEqual("gh_abc", "gh_abc")).toBe(true);
    expect(tokensEqual("gh_abc", "gh_abd")).toBe(false);
    expect(tokensEqual("gh_abc", "gh_abcd")).toBe(false);
    expect(tokensEqual("", "")).toBe(false);
  });
});
