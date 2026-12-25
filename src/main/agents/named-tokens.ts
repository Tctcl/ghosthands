import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { NamedToken, NamedTokenInfo, TokenStorage } from "../../shared/agents.js";
import { slugNickname } from "./identity.js";
import { generateToken, tokensEqual } from "./tokens.js";
import type { TokenCipher, TokenFile } from "./store.js";

const TOKEN_PATTERN = /^gh_[A-Za-z0-9_-]{43}$/;

const storedTokenSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(32).regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/),
  slot: z.number().int().min(1).max(4),
  created: z.string().datetime(),
  token: z.string().regex(TOKEN_PATTERN),
  /** The app this token was made for when Ghosthands was added to it. */
  client: z.string().min(1).max(64).optional(),
});

/** A named token as kept on disk. */
export interface StoredToken extends NamedToken {
  readonly client?: string;
}

const storedTokensSchema = z.array(storedTokenSchema);

/** Parses the named-token file. Broken or foreign JSON becomes an empty list. */
export function parseNamedTokens(text: string): StoredToken[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  const parsed = storedTokensSchema.safeParse(value);
  if (!parsed.success) return [];
  return parsed.data.map(({ client, ...token }) => (client === undefined ? token : { ...token, client }));
}

export function serializeNamedTokens(tokens: readonly StoredToken[]): string {
  return JSON.stringify(tokens);
}

/**
 * A name for a named token: lowercased, single hyphens, at most 32 characters.
 * Rejects names with no letters or digits, and names already in use.
 */
export function normalizeTokenName(raw: string, taken: readonly string[] = []): string {
  const trimmed = raw.trim();
  if (trimmed === "") {
    throw new Error("Give the token a name, such as nightly-check.");
  }
  if (trimmed.length > 64) {
    throw new Error("That token name is too long. Use 64 characters or fewer.");
  }
  if (!/[A-Za-z0-9]/.test(trimmed)) {
    throw new Error("Use a token name with letters or numbers, such as nightly-check.");
  }
  const name = slugNickname(trimmed);
  if (taken.includes(name)) {
    throw new Error(`A token named ${name} already exists. Pick another name.`);
  }
  return name;
}

function nextTokenSlot(used: readonly number[]): number {
  for (let slot = 1; slot <= 4; slot++) if (!used.includes(slot)) return slot;
  return (used.length % 4) + 1;
}

/**
 * Optional per-script tokens next to the shared token. Each has a name, colour slot,
 * creation time and its own secret. Stored encrypted with safeStorage when available,
 * otherwise a plain file only the current user can read (mode 0600).
 */
export class NamedTokenStore {
  private tokens: StoredToken[];
  private currentStorage: TokenStorage;

  constructor(
    private readonly file: TokenFile,
    private readonly cipher?: TokenCipher,
    private readonly now: () => Date = () => new Date(),
  ) {
    const loaded = this.load();
    if (loaded === undefined) {
      this.tokens = [];
      this.currentStorage = cipher === undefined ? "plain" : "encrypted";
      this.save();
    } else {
      this.tokens = loaded.tokens;
      this.currentStorage = loaded.storage;
      if (this.cipher !== undefined && loaded.storage === "plain") {
        this.currentStorage = "encrypted";
        this.save();
      }
    }
  }

  get storage(): TokenStorage {
    return this.currentStorage;
  }

  list(): NamedToken[] {
    return this.tokens.map((token) => ({ ...token }));
  }

  metadata(): NamedTokenInfo[] {
    return this.tokens.map(({ id, name, slot, created }) => ({ id, name, slot, created }));
  }

  /** Creates a token, or throws an Error with a message for the user. */
  create(rawName: string, client?: string): NamedToken {
    const name = normalizeTokenName(
      rawName,
      this.tokens.map((token) => token.name),
    );
    const token: StoredToken = {
      id: randomUUID(),
      name,
      slot: nextTokenSlot(this.tokens.map((entry) => entry.slot)),
      created: this.now().toISOString(),
      token: generateToken(),
      ...(client === undefined ? {} : { client }),
    };
    this.tokens = [...this.tokens, token];
    this.save();
    return { ...token };
  }

  /** The token made for one app, if Ghosthands was added to it. */
  forClient(client: string): NamedToken | undefined {
    const token = this.tokens.find((entry) => entry.client === client);
    return token === undefined ? undefined : { ...token };
  }

  /** The app's own token, made on first use, so nobody else can pass for that agent. */
  ensureForClient(client: string): NamedToken {
    const existing = this.forClient(client);
    if (existing !== undefined) return existing;
    const taken = this.tokens.map((token) => token.name);
    let name = client;
    for (let n = 2; taken.includes(name); n++) name = `${client}-${n}`;
    return this.create(name, client);
  }

  /** A new secret under the same name, colour and app. The old secret stops working. */
  regenerate(id: string): NamedToken | undefined {
    const index = this.tokens.findIndex((entry) => entry.id === id);
    const old = this.tokens[index];
    if (old === undefined) return undefined;
    const fresh: StoredToken = { ...old, id: randomUUID(), created: this.now().toISOString(), token: generateToken() };
    this.tokens = this.tokens.with(index, fresh);
    this.save();
    return { ...fresh };
  }

  isForClient(id: string): boolean {
    return this.tokens.find((entry) => entry.id === id)?.client !== undefined;
  }

  /** Removes a token by id; the old secret stops working. Returns the removed token. */
  revoke(id: string): StoredToken | undefined {
    const index = this.tokens.findIndex((entry) => entry.id === id);
    if (index === -1) return undefined;
    const [removed] = this.tokens.splice(index, 1);
    this.save();
    return removed === undefined ? undefined : { ...removed };
  }

  /** Finds the named token for a bearer secret using constant-time comparisons. */
  resolve(candidate: string): NamedToken | undefined {
    let match: NamedToken | undefined;
    for (const token of this.tokens) {
      if (tokensEqual(token.token, candidate)) match = token;
    }
    return match === undefined ? undefined : { ...match };
  }

  private load(): { tokens: StoredToken[]; storage: TokenStorage } | undefined {
    const raw = this.file.read();
    if (raw === undefined) return undefined;
    if (this.cipher !== undefined) {
      try {
        const text = this.cipher.decrypt(raw);
        const tokens = parseNamedTokens(text);
        if (this.isValid(tokens, text)) return { tokens, storage: "encrypted" };
      } catch {
        // The file may predate secure storage; try it as plain text below.
      }
    }
    const text = raw.toString("utf8").trim();
    const tokens = parseNamedTokens(text);
    if (this.isValid(tokens, text)) return { tokens, storage: "plain" };
    return undefined;
  }

  private isValid(tokens: readonly StoredToken[], text: string): boolean {
    if (tokens.length > 0) return true;
    try {
      const value: unknown = JSON.parse(text);
      return Array.isArray(value) && value.length === 0;
    } catch {
      return false;
    }
  }

  private save(): void {
    const text = serializeNamedTokens(this.tokens);
    if (this.cipher !== undefined) {
      this.file.write(this.cipher.encrypt(text), 0o600);
    } else {
      this.file.write(Buffer.from(text, "utf8"), 0o600);
    }
  }
}
