import { describe, expect, it } from "vitest";
import type { FormFact, FormFieldFact, FormSentEvidence } from "../drivers/contract.js";
import {
  FORM_WINDOW_MS,
  FormLedger,
  MAX_FORM_ENTRIES,
  MAX_FORM_FIELDS,
  MAX_FORM_VALUE,
  countsAsSent,
  formHash,
  hashedValue,
  newFormSalt,
  repeatMessage,
} from "./form-ledger.js";

const email: FormFieldFact = { label: "Email", name: "email", kind: "input:email", value: "ada@example.org" };
const city: FormFieldFact = { label: "City", name: "city", kind: "input:text", value: "Bremen" };

const base: FormFact = {
  origin: "https://shop.example",
  path: "/cart",
  method: "post",
  button: "Send form",
  fields: [email, city],
};

const search: FormFieldFact = { label: "Search", name: "q", kind: "input:search", value: "mugs", search: true };

const withPassword = (value: string): FormFact => ({
  ...base,
  fields: [{ label: "Password", name: "password", kind: "input:password", value, secret: true }],
});

const hidden = (name: string, value: string): FormFact => ({
  ...base,
  fields: [{ label: name, name, kind: "input:hidden", value, hidden: true }, email],
});

describe("form hashes", () => {
  it("cover the page, the form identity and the contents, with a salt", () => {
    const hash = formHash("salt-a", base);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(formHash("salt-b", base)).not.toBe(hash);
    expect(formHash("salt-a", base)).toBe(hash);
    expect(formHash("salt-a", { ...base, origin: "https://other.example" })).not.toBe(hash);
    expect(formHash("salt-a", { ...base, path: "/checkout" })).not.toBe(hash);
    expect(formHash("salt-a", { ...base, button: "Pay" })).not.toBe(hash);
    expect(formHash("salt-a", { ...base, fields: [{ ...email, label: "Mail" }, city] })).not.toBe(hash);
    expect(formHash("salt-a", { ...base, fields: [email, { ...city, value: "Hamburg" }] })).not.toBe(hash);
    expect(newFormSalt()).not.toBe(newFormSalt());
  });

  it("counts secret fields only as filled or empty", () => {
    const first = formHash("salt", withPassword("one"));
    expect(formHash("salt", withPassword("two"))).toBe(first);
    expect(formHash("salt", withPassword(""))).not.toBe(first);
  });

  it("counts hidden tokens and random hidden values only as filled or empty", () => {
    const table: readonly (readonly [string, string, string])[] = [
      ["csrf", "first", "second"],
      ["csrf_token", "first", "second"],
      ["_xsrf", "first", "second"],
      ["authenticity_token", "first", "second"],
      ["__VIEWSTATE", "first", "second"],
      ["__EVENTVALIDATION", "first", "second"],
      ["nonce", "first", "second"],
      ["timestamp", "first", "second"],
      ["signature", "first", "second"],
      ["captcha", "first", "second"],
      ["PHPSESSID", "first", "second"],
      ["request_id", "first", "second"],
      ["reqid", "first", "second"],
      ["form_key", "first", "second"],
      ["security", "first", "second"],
      ["verify", "first", "second"],
      ["digest", "first", "second"],
      ["opaque", "550e8400-e29b-41d4-a716-446655440000", "550e8400-e29b-41d4-a716-446655440001"],
      ["opaque", "abc123def456ghi789", "zyx987wvu654tsr321"],
      ["opaque", "a".repeat(15) + "1", "b".repeat(15) + "2"],
    ];
    for (const [name, first, second] of table) {
      expect(formHash("salt", hidden(name, first)), `${name} ${first}`).toBe(formHash("salt", hidden(name, second)));
    }
    expect(formHash("salt", hidden("csrf", "value"))).not.toBe(formHash("salt", hidden("csrf", "")));
    expect(hashedValue({ label: "", name: "captcha", kind: "input:hidden", value: "abc", hidden: true })).toBe("filled");
    expect(hashedValue({ label: "", name: "captcha", kind: "input:hidden", value: "", hidden: true })).toBe("");
  });

  it("keeps normal hidden values, so different product ids make different forms", () => {
    expect(formHash("salt", hidden("item", "blue"))).not.toBe(formHash("salt", hidden("item", "red")));
    expect(formHash("salt", hidden("product_id", "1001"))).not.toBe(formHash("salt", hidden("product_id", "1002")));
    expect(formHash("salt", hidden("id", "one"))).not.toBe(formHash("salt", hidden("id", "two")));
    expect(hashedValue({ label: "", name: "item", kind: "input:hidden", value: "blue", hidden: true })).toBe("blue");
  });

  it("keeps GET forms, but skips forms that only search or filter", () => {
    expect(formHash("salt", { ...base, method: "get" })).toBeTypeOf("string");
    expect(formHash("salt", { ...base, method: "GET" })).toBeTypeOf("string");
    expect(formHash("salt", { ...base, fields: [search] })).toBeUndefined();
    expect(formHash("salt", { ...base, method: "get", fields: [search] })).toBeUndefined();
    expect(
      formHash("salt", {
        ...base,
        fields: [{ label: "", name: "token", kind: "input:hidden", value: "1", hidden: true }, search],
      }),
    ).toBeUndefined();
    expect(formHash("salt", { ...base, fields: [search, { ...search, label: "Filter", name: "filter" }] })).toBeUndefined();
    expect(formHash("salt", { ...base, fields: [search, email] })).toBeTypeOf("string");
    expect(formHash("salt", { ...base, outsideForm: true, fields: [search] })).toBeTypeOf("string");
  });

  it("decides by the method and what the session saw", () => {
    const table: readonly (readonly [string, FormSentEvidence, boolean])[] = [
      ["get", "navigation", false],
      ["GET", "navigation", false],
      ["get", "request", true],
      ["get", "both", true],
      ["post", "navigation", true],
      ["POST", "request", true],
      ["post", "both", true],
    ];
    for (const [method, evidence, counts] of table) expect(countsAsSent(method, evidence), `${method} ${evidence}`).toBe(counts);
  });

  it("bounds fields to 300 and long values to their start and length", () => {
    expect(MAX_FORM_FIELDS).toBe(300);
    expect(MAX_FORM_VALUE).toBe(5_000);
    const many = (count: number, last = "x"): FormFact => ({
      ...base,
      fields: Array.from({ length: count }, (_, index) => ({ ...email, name: `f${index}`, value: index === count - 1 ? last : "v" })),
    });
    expect(formHash("salt", many(MAX_FORM_FIELDS, "a"))).not.toBe(formHash("salt", many(MAX_FORM_FIELDS, "b")));
    const full = many(MAX_FORM_FIELDS, "v").fields;
    const withExtra = (value: string): FormFact => ({ ...base, fields: [...full, { ...email, name: "extra", value }] });
    expect(formHash("salt", withExtra("a"))).toBe(formHash("salt", withExtra("b")));
    const long = (text: string, length?: number): FormFact => ({
      ...base,
      fields: [{ ...email, value: text, ...(length === undefined ? {} : { length }) }],
    });
    const start = "x".repeat(MAX_FORM_VALUE);
    expect(formHash("salt", long(`${start}a`))).toBe(formHash("salt", long(`${start}b`)));
    expect(formHash("salt", long(`${start}a`))).not.toBe(formHash("salt", long(`${start}ab`)));
    expect(formHash("salt", long(`${start}a`))).toBe(formHash("salt", long(start, MAX_FORM_VALUE + 1)));
    expect(formHash("salt", long("x".repeat(MAX_FORM_VALUE - 1) + "a"))).not.toBe(formHash("salt", long("x".repeat(MAX_FORM_VALUE - 1) + "b")));
  });
});

describe("form ledger", () => {
  it("remembers a hash for 30 minutes and then lets it go", () => {
    const ledger = new FormLedger("salt");
    const hash = ledger.hash(base) ?? "";
    expect(hash).toBe(formHash("salt", base));
    ledger.remember(hash, 1_000);
    expect(ledger.age(hash, 1_000)).toBe(0);
    expect(ledger.age(hash, 61_000)).toBe(60_000);
    expect(ledger.age(hash, 1_000 + FORM_WINDOW_MS - 1)).toBe(FORM_WINDOW_MS - 1);
    expect(ledger.age(hash, 1_000 + FORM_WINDOW_MS)).toBeUndefined();
    ledger.remember(hash, 5_000);
    expect(ledger.age(hash, 6_000)).toBe(1_000);
  });

  it("keeps at most 200 entries and drops the oldest", () => {
    const ledger = new FormLedger("salt");
    expect(MAX_FORM_ENTRIES).toBe(200);
    for (let index = 0; index <= MAX_FORM_ENTRIES; index += 1) ledger.remember(`hash-${index}`, index);
    expect(ledger.size).toBe(200);
    expect(ledger.age("hash-0", 300)).toBeUndefined();
    expect(ledger.age(`hash-${MAX_FORM_ENTRIES}`, 300)).toBe(300 - MAX_FORM_ENTRIES);
  });

  it("says how long ago and how to send again on purpose", () => {
    const seconds = repeatMessage(12_000);
    expect(seconds).toContain("already sent with the same content 12 seconds ago");
    expect(seconds).not.toContain("content at");
    expect(seconds).toContain("Look at the page");
    expect(seconds).toContain("again: true");
    expect(repeatMessage(1_000)).toContain("content 1 second ago");
    expect(repeatMessage(2 * 60_000)).toContain("content 2 minutes ago");
  });
});
