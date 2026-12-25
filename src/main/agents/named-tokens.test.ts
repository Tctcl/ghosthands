import { describe, expect, it } from "vitest";
import type { TokenCipher, TokenFile } from "./store.js";
import {
  NamedTokenStore,
  normalizeTokenName,
  parseNamedTokens,
  serializeNamedTokens,
} from "./named-tokens.js";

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

const now = () => new Date("2026-12-21T12:00:00.000Z");

describe("normalizeTokenName", () => {
  it("slugs a name and rejects empty, punctuation-only and duplicate names", () => {
    expect(normalizeTokenName("Nightly Check")).toBe("nightly-check");
    expect(normalizeTokenName("  CI__Run  ")).toBe("ci-run");
    expect(() => normalizeTokenName("   ")).toThrow(/Give the token a name/);
    expect(() => normalizeTokenName("!!!")).toThrow(/letters or numbers/);
    expect(() => normalizeTokenName("x".repeat(65))).toThrow(/too long/);
    expect(() => normalizeTokenName("Nightly Check", ["nightly-check"])).toThrow(/already exists/);
  });
});

describe("NamedTokenStore", () => {
  it("creates named tokens with a colour slot, timestamp and its own secret", () => {
    const file = memoryFile();
    const store = new NamedTokenStore(file, cipher, now);
    const first = store.create("Nightly Check");
    expect(first).toMatchObject({ name: "nightly-check", slot: 1, created: "2026-12-21T12:00:00.000Z" });
    expect(first.token).toMatch(/^gh_[A-Za-z0-9_-]{43}$/);
    expect(store.storage).toBe("encrypted");
    expect(file.mode).toBe(0o600);
    expect(file.data?.toString("utf8")).not.toContain(first.token);
    expect(store.resolve(first.token)).toEqual(first);
    expect(store.resolve("gh_wrong")).toBeUndefined();
    expect(store.metadata()).toEqual([
      { id: first.id, name: "nightly-check", slot: 1, created: "2026-12-21T12:00:00.000Z" },
    ]);
  });

  it("hands out slots in order and wraps when all four are used", () => {
    const store = new NamedTokenStore(memoryFile(), cipher, now);
    expect(store.create("one").slot).toBe(1);
    expect(store.create("two").slot).toBe(2);
    expect(store.create("three").slot).toBe(3);
    expect(store.create("four").slot).toBe(4);
    expect(store.create("five").slot).toBe(1);
  });

  it("reloads named tokens from the encrypted file and keeps them after migration", () => {
    const file = memoryFile();
    const first = new NamedTokenStore(file, cipher, now);
    const token = first.create("ci");
    const loaded = new NamedTokenStore(file, cipher, now);
    expect(loaded.list()).toEqual([token]);
    expect(loaded.resolve(token.token)).toEqual(token);

    const plainFile = memoryFile();
    const plain = new NamedTokenStore(plainFile, undefined, now);
    const plainToken = plain.create("plain-check");
    expect(plain.storage).toBe("plain");
    expect(plainFile.data?.toString("utf8")).toContain(plainToken.token);
    const migrated = new NamedTokenStore(plainFile, cipher, now);
    expect(migrated.storage).toBe("encrypted");
    expect(migrated.resolve(plainToken.token)?.name).toBe("plain-check");
    expect(plainFile.data?.toString("utf8")).not.toContain(plainToken.token);
  });

  it("revokes a token so the old secret stops working", () => {
    const file = memoryFile();
    const store = new NamedTokenStore(file, cipher, now);
    const token = store.create("ci");
    expect(store.revoke("missing")).toBeUndefined();
    expect(store.revoke(token.id)).toEqual(token);
    expect(store.resolve(token.token)).toBeUndefined();
    expect(store.list()).toEqual([]);
    expect(new NamedTokenStore(file, cipher, now).list()).toEqual([]);
  });

  it("replaces a broken file and refuses duplicate names", () => {
    const store = new NamedTokenStore(memoryFile(Buffer.from("{broken")), cipher, now);
    expect(store.list()).toEqual([]);
    store.create("ci");
    expect(() => store.create("CI")).toThrow(/already exists/);
    expect(parseNamedTokens("not json")).toEqual([]);
    expect(parseNamedTokens(serializeNamedTokens([]))).toEqual([]);
  });
});

describe("tokens for apps", () => {
  it("makes one token per app and keeps it apart from tokens the user named alike", () => {
    const file = memoryFile();
    const store = new NamedTokenStore(file, cipher, now);
    store.create("codex");
    const token = store.ensureForClient("codex");
    expect(token.name).toBe("codex-2");
    expect(store.ensureForClient("codex").token).toBe(token.token);
    expect(new NamedTokenStore(file, cipher, now).forClient("codex")?.token).toBe(token.token);
  });

  it("replaces the secret and keeps the name and the app", () => {
    const store = new NamedTokenStore(memoryFile(), cipher, now);
    const old = store.ensureForClient("codex");
    const fresh = store.regenerate(old.id);
    expect(fresh?.name).toBe("codex");
    expect(store.resolve(old.token)).toBeUndefined();
    expect(store.forClient("codex")?.token).toBe(fresh?.token);
    expect(store.regenerate("gone")).toBeUndefined();
  });
});
