import { createCipheriv, createHmac, pbkdf2, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { browserKindSchema, type BrowserKind, type ExtensionHandshake } from "../../shared/extension-protocol.js";
import type { TokenCipher, TokenFile } from "../agents/store.js";

const derive = promisify(pbkdf2);
const ROUNDS = 600_000;
const CODE_MS = 120_000;
const MAX_TRIES = 3;
/** Without letters and digits that look alike. 12 of them can't be guessed, also not later from a recorded handshake. */
const LETTERS = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH = 12;

const pairedSchema = z.array(z.object({ id: z.uuid(), browser: browserKindSchema, created: z.string(), secret: z.string().regex(/^[0-9a-f]{64}$/) }).strict());
type Paired = z.infer<typeof pairedSchema>[number];
export type PairedBrowser = Omit<Paired, "secret">;

export const proofOf = (key: Buffer, who: "app" | "extension", first: string, second: string): string =>
  createHmac("sha256", key).update(`${who}:${first}:${second}`).digest("hex");

function same(a: string, b: string): boolean {
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
}

export type Welcome =
  | { readonly ok: true; readonly id: string; readonly browser: BrowserKind; readonly proof: string; readonly paired?: { readonly id: string; readonly iv: string; readonly secret: string } }
  | { readonly ok: false; readonly message: string };

const NO: Welcome = { ok: false, message: "This browser isn't paired with Ghosthands. Pair it again." };

/** The browsers whose extension may connect, and the code for a new one. Secrets are kept like agent tokens. */
export class ExtensionPairing {
  private paired: Paired[];
  private code: { readonly text: string; readonly until: number; tries: number; used: boolean } | undefined;

  constructor(
    private readonly file: TokenFile,
    private readonly cipher: TokenCipher | undefined,
    private readonly now: () => number = Date.now,
  ) {
    this.paired = this.load();
  }

  list(): PairedBrowser[] {
    return this.paired.map(({ secret: _secret, ...rest }) => rest);
  }

  /** Shows the user a code for one new browser. An older code ends. */
  newCode(): { readonly code: string; readonly until: number } {
    const text = Array.from({ length: CODE_LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join("");
    this.code = { text, until: this.now() + CODE_MS, tries: 0, used: false };
    return { code: text.replace(/(.{4})(?=.)/g, "$1-"), until: this.code.until };
  }

  endCode(): void {
    this.code = undefined;
  }

  forget(id: string): void {
    this.paired = this.paired.filter((entry) => entry.id !== id);
    this.save();
  }

  /** Checks the first message of an extension against the random value it was sent. */
  async answer(message: ExtensionHandshake, nonce: string): Promise<Welcome> {
    if (message.kind === "prove") {
      const known = this.paired.find((entry) => entry.id === message.id);
      if (known === undefined || known.browser !== message.browser) return NO;
      const key = Buffer.from(known.secret, "hex");
      if (!same(message.proof, proofOf(key, "extension", nonce, message.nonce))) return NO;
      return { ok: true, id: known.id, browser: known.browser, proof: proofOf(key, "app", message.nonce, nonce) };
    }
    const { code } = this;
    if (code === undefined || this.now() > code.until) return { ok: false, message: "There is no code right now, or it is too old. Ask Ghosthands for a new one." };
    // Counted before the slow part, so many tries at once count too.
    code.tries += 1;
    if (code.tries >= MAX_TRIES) this.code = undefined;
    const salt = `${nonce}${message.nonce}`;
    const key = await derive(code.text, salt, ROUNDS, 32, "sha256");
    if (!same(message.proof, proofOf(key, "extension", nonce, message.nonce))) return { ok: false, message: "The code is wrong." };
    // Someone else may have used it, or the user may have closed the window, while this was worked out.
    if (code.used || (this.code !== code && this.code !== undefined)) return { ok: false, message: "This code was used already. Ask Ghosthands for a new one." };
    code.used = true;
    this.code = undefined;
    const entry: Paired = { id: randomUUID(), browser: message.browser, created: new Date(this.now()).toISOString(), secret: randomBytes(32).toString("hex") };
    const iv = randomBytes(12);
    const lock = createCipheriv("aes-256-gcm", await derive(code.text, `wrap:${salt}`, ROUNDS, 32, "sha256"), iv);
    const secret = Buffer.concat([lock.update(Buffer.from(entry.secret, "hex")), lock.final(), lock.getAuthTag()]).toString("hex");
    this.paired.push(entry);
    this.save();
    return { ok: true, id: entry.id, browser: entry.browser, proof: proofOf(key, "app", message.nonce, nonce), paired: { id: entry.id, iv: iv.toString("hex"), secret } };
  }

  private load(): Paired[] {
    try {
      const data = this.file.read();
      if (data === undefined) return [];
      const parsed = pairedSchema.safeParse(JSON.parse(this.cipher === undefined ? data.toString("utf8") : this.cipher.decrypt(data)));
      return parsed.success ? parsed.data : [];
    } catch {
      return [];
    }
  }

  private save(): void {
    const text = JSON.stringify(this.paired);
    this.file.write(this.cipher === undefined ? Buffer.from(text, "utf8") : this.cipher.encrypt(text), 0o600);
  }
}
