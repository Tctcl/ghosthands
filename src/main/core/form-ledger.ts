import { createHmac, randomBytes } from "node:crypto";
import type { FormFact, FormFieldFact, FormSentEvidence } from "../drivers/contract.js";

/** How long a sent form stays remembered. */
export const FORM_WINDOW_MS = 30 * 60_000;
/** The most hashes a browser keeps. */
export const MAX_FORM_ENTRIES = 200;
/** The most fields a form is read or hashed with. */
export const MAX_FORM_FIELDS = 300;
/** Longer values are hashed by their start and their full length. */
export const MAX_FORM_VALUE = 5_000;

export function newFormSalt(): string {
  return randomBytes(32).toString("hex");
}

const TOKEN_NAME =
  /(?:csrf|xsrf|token|nonce|authenticity|viewstate|eventvalidation|timestamp|signature|captcha|session|sessid|request[-_ ]?id|reqid|form[-_ ]?key|formkey|security|verification|verify|digest)/iu;
const UUID = /^\{?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}?$/iu;
const UUID_HEX = /^[0-9a-f]{32}$/iu;

/** A hidden field name that usually carries a fresh token, not form content. */
export function tokenName(name: string): boolean {
  return TOKEN_NAME.test(name);
}

/** A value that looks like a token: a UUID, or 16 or more characters mixing letters and digits. */
export function randomValue(value: string): boolean {
  const text = value.trim();
  if (UUID.test(text) || UUID_HEX.test(text)) return true;
  return text.length >= 16 && /[a-z]/iu.test(text) && /\d/u.test(text);
}

/** What of one field is hashed. Secrets and hidden tokens count only as filled or empty, long values as start and length. */
export function hashedValue(field: FormFieldFact): string | { readonly start: string; readonly length: number } {
  if (field.secret === true) return field.value === "" ? "" : "filled";
  if (field.hidden === true && (tokenName(field.name) || randomValue(field.value))) return field.value === "" ? "" : "filled";
  const length = Math.max(field.length ?? field.value.length, field.value.length);
  const start = field.value.slice(0, MAX_FORM_VALUE);
  return length > MAX_FORM_VALUE ? { start, length } : start;
}

/** What a form carries, with bounded values and without fresh tokens. */
function plain(form: FormFact): string {
  return JSON.stringify({
    origin: form.origin,
    path: form.path,
    method: form.method.trim().toLowerCase(),
    outsideForm: form.outsideForm === true,
    button: form.button,
    fields: form.fields.slice(0, MAX_FORM_FIELDS).map((field) => ({
      label: field.label,
      name: field.name,
      kind: field.kind,
      secret: field.secret === true,
      search: field.search === true,
      hidden: field.hidden === true,
      value: hashedValue(field),
    })),
  });
}

/** The salted hash of what a form would send, or undefined for forms that are only search or filter fields. */
export function formHash(salt: string, form: FormFact): string | undefined {
  if (form.outsideForm !== true) {
    const fields = form.fields.slice(0, MAX_FORM_FIELDS);
    const visible = fields.filter((field) => field.hidden !== true);
    if (visible.length > 0 && visible.every((field) => field.search === true)) return undefined;
  }
  return createHmac("sha256", salt).update(plain(form)).digest("hex");
}

/** Whether this evidence proves the form was sent. A GET form needs a non-GET request. */
export function countsAsSent(method: string, evidence: FormSentEvidence): boolean {
  return method.trim().toLowerCase() === "get" ? evidence !== "navigation" : true;
}

export function repeatMessage(ageMs: number): string {
  const seconds = Math.max(1, Math.round(Math.max(0, ageMs) / 1000));
  const minutes = Math.max(1, Math.round(seconds / 60));
  const time = seconds < 60 ? `${seconds} ${seconds === 1 ? "second" : "seconds"}` : `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  return `This form was already sent with the same content ${time} ago. Look at the page before you do it again. To send it once more on purpose, repeat the step with again: true.`;
}

/** What one browser sent, by salted hash only, with the time it was last sent. */
export class FormLedger {
  private readonly entries = new Map<string, number>();

  constructor(
    private readonly salt: string = newFormSalt(),
    private readonly windowMs: number = FORM_WINDOW_MS,
    private readonly limit: number = MAX_FORM_ENTRIES,
  ) {}

  get size(): number {
    return this.entries.size;
  }

  hash(form: FormFact): string | undefined {
    return formHash(this.salt, form);
  }

  /** How long ago the hash was sent, while it is still inside the window. */
  age(hash: string, now: number): number | undefined {
    const at = this.entries.get(hash);
    if (at === undefined) return undefined;
    const age = now - at;
    if (age < 0 || age >= this.windowMs) {
      this.entries.delete(hash);
      return undefined;
    }
    return age;
  }

  remember(hash: string, now: number): void {
    this.entries.delete(hash);
    this.entries.set(hash, now);
    while (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }
}
