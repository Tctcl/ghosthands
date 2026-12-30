import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { saveHelperInputSchema } from "../../shared/actions/schemas.js";
import { helperChoiceSchema, helperPlanSchema, helperReadingSchema, writtenHelperSchema } from "../../shared/written-helpers.js";
import type { GameProfileFiles } from "../games/store.js";
import { HelperStore } from "./helper-store.js";

function memoryFiles() {
  const kept = new Map<string, string>();
  const files: GameProfileFiles = {
    list: () => [...kept.keys()],
    read: (name) => kept.get(name),
    write: (name, content) => void kept.set(name, content),
    remove: (name) => void kept.delete(name),
  };
  return { kept, files };
}

const CODE = `function read(input) {
  return { screen: "list", values: { count: input.elements.length }, actions: ["open"], rows: [{ name: "One", price: 2 }] };
}
function act(input, action) {
  return { steps: [{ click: input.elements[0].ref }] };
}`;

function oldHash(source: { package: string; name: string; about: string; pictures: unknown[]; code: string }): string {
  return createHash("sha256").update(JSON.stringify([source.package, source.name, source.about, source.pictures, source.code])).digest("hex");
}

describe("helpers keep working with scopes", () => {
  it("loads a file in today's package format as android:<package>, with its permission and hash", () => {
    const { kept, files } = memoryFiles();
    const source = { package: "com.example.counter", name: "Counter", about: "Reads the counter and adds one.", pictures: [], code: CODE };
    const hash = oldHash(source);
    kept.set(
      "com.example.counter.json",
      JSON.stringify({ allowed: { source, hash, madeBy: "claude", date: "2026-12-25" } }),
    );
    const store = new HelperStore(files);
    expect(store.allowed("com.example.counter")?.hash).toBe(hash);
    expect(store.allowed("android:com.example.counter")?.hash).toBe(hash);
    expect(store.list()).toMatchObject([{ scope: "android:com.example.counter", package: "com.example.counter", allowed: { hash } }]);
    // A changed version waits, and the old allowed version stays in place.
    const changed = store.propose({ ...source, about: "Reads the counter and adds one, now with rows." }, "claude", "2026-12-26");
    expect(changed.allowed).toBe(false);
    expect(store.allowed("android:com.example.counter")?.hash).toBe(hash);
    expect(store.waitsFor("android:com.example.counter")).toBe(false);
    expect(store.waiting()).toBe(1);
    // Allowing by the new scope name works and keeps the user's OK for that exact code.
    store.allow({ scope: "android:com.example.counter", hash: changed.helper.hash });
    expect(store.allowed("com.example.counter")?.hash).toBe(changed.helper.hash);
    expect(store.list()[0]?.package).toBe("com.example.counter");
  });

  it("keeps a waiting helper in today's format waiting until the user allows it by scope", () => {
    const { kept, files } = memoryFiles();
    const source = { package: "com.example.waiting", name: "Waiting", about: "Reads a screen and waits for the user.", pictures: [], code: CODE };
    const hash = oldHash(source);
    kept.set(
      "com.example.waiting.json",
      JSON.stringify({ waiting: { source, hash, madeBy: "claude", date: "2026-12-25" } }),
    );
    const store = new HelperStore(files);
    expect(store.allowed("com.example.waiting")).toBeUndefined();
    expect(store.waitsFor("com.example.waiting")).toBe(true);
    store.allow({ scope: "android:com.example.waiting", hash });
    expect(store.allowed("com.example.waiting")?.hash).toBe(hash);
    expect(store.waitsFor("android:com.example.waiting")).toBe(false);
  });

  it("does not run an old file edited after it was allowed", () => {
    const { kept, files } = memoryFiles();
    const source = { package: "com.example.counter", name: "Counter", about: "Reads the counter and adds one.", pictures: [], code: CODE };
    kept.set(
      "com.example.counter.json",
      JSON.stringify({ allowed: { source, hash: oldHash(source), madeBy: "claude", date: "2026-12-25" } }),
    );
    kept.set("com.example.counter.json", (kept.get("com.example.counter.json") ?? "").replace("One", "Two"));
    expect(new HelperStore(files).allowed("com.example.counter")).toBeUndefined();
  });

  it("saves and allows a website helper under web:example.com without a colon in its file name", () => {
    const { kept, files } = memoryFiles();
    const store = new HelperStore(files);
    const saved = store.propose({ scope: "web:example.com", name: "Shop", about: "Reads offers on Example and opens one.", code: CODE }, "claude", "2026-12-30");
    expect(saved.allowed).toBe(false);
    expect(store.allowed("web:example.com")).toBeUndefined();
    expect([...kept.keys()]).toEqual(["web-example.com.json"]);
    expect([...kept.keys()].some((name) => name.includes(":"))).toBe(false);
    store.allow({ scope: "web:example.com", hash: saved.helper.hash });
    expect(store.allowed("web:example.com")?.hash).toBe(saved.helper.hash);
    expect(store.allowed("example.com")).toBeUndefined();
    expect(store.list()).toMatchObject([{ scope: "web:example.com", allowed: { name: "Shop" } }]);
    expect(store.list()[0]?.package).toBeUndefined();
  });

  it("saves and allows a desktop helper and refuses public suffixes", () => {
    const store = new HelperStore(memoryFiles().files);
    expect(() => store.propose({ scope: "web:co.uk", name: "All UK", about: "Tries to cover every UK site.", code: CODE }, "claude", "2026-12-30")).toThrow("scope");
    const saved = store.propose({ scope: "desktop:NOTEPAD.EXE", name: "Notes", about: "Reads the notes window and adds a line.", code: CODE }, "claude", "2026-12-30");
    store.allow({ scope: "desktop:notepad.exe", hash: saved.helper.hash });
    expect(store.allowed("desktop:notepad.exe")?.hash).toBe(saved.helper.hash);
    expect(store.list()[0]?.scope).toBe("desktop:notepad.exe");
  });

  it("accepts either scope or package in a helper and a user choice, never both", () => {
    expect(writtenHelperSchema.safeParse({ scope: "web:example.com", name: "A", about: "Does a useful thing on Example.", code: "function read() { return null; }" }).success).toBe(true);
    expect(writtenHelperSchema.safeParse({ package: "com.example.app", name: "A", about: "Does a useful thing on the app.", code: "function read() { return null; }" }).success).toBe(true);
    expect(writtenHelperSchema.safeParse({ scope: "web:example.com", package: "com.example.app", name: "A", about: "Does a useful thing on Example.", code: "function read() { return null; }" }).success).toBe(false);
    expect(helperChoiceSchema.safeParse({ scope: "web:example.com", hash: "a".repeat(64) }).success).toBe(true);
    expect(helperChoiceSchema.safeParse({ package: "com.example.app", hash: "a".repeat(64) }).success).toBe(true);
    expect(helperChoiceSchema.safeParse({ scope: "web:co.uk", hash: "a".repeat(64) }).success).toBe(false);
    expect(saveHelperInputSchema.safeParse({ scope: "web:example.com", name: "A", about: "Does a useful thing on Example.", code: "function read() { return null; }" }).success).toBe(true);
    expect(saveHelperInputSchema.safeParse({ package: "com.example.app", name: "A", about: "Does a useful thing on the app.", code: "function read() { return null; }" }).success).toBe(true);
  });
});

describe("helper rows and element steps", () => {
  it("accepts short rows of up to 200 rows and 20 fields, and refuses more or larger ones", () => {
    const row = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [`field${index}`, index % 2 === 0 ? "x".repeat(200) : index]));
    expect(helperReadingSchema.safeParse({ screen: "offers", rows: Array.from({ length: 200 }, () => row) }).success).toBe(false);
    expect(helperReadingSchema.safeParse({ screen: "offers", rows: Array.from({ length: 200 }, () => ({ name: "One", price: 2, ok: true })) }).success).toBe(true);
    expect(helperReadingSchema.safeParse({ screen: "offers", rows: Array.from({ length: 201 }, () => ({ name: "One" })) }).success).toBe(false);
    expect(helperReadingSchema.safeParse({ screen: "offers", rows: [Object.fromEntries(Array.from({ length: 21 }, (_, index) => [`f${index}`, "x"]))] }).success).toBe(false);
    expect(helperReadingSchema.safeParse({ screen: "offers", rows: [{ name: "x".repeat(201) }] }).success).toBe(false);
    expect(helperReadingSchema.safeParse({ screen: "offers", rows: [{ name: { nested: "no" } }] }).success).toBe(false);
    const many = Array.from({ length: 200 }, () => Object.fromEntries(Array.from({ length: 10 }, (_, index) => [`f${index}`, "y".repeat(15)])));
    expect(helperReadingSchema.safeParse({ screen: "offers", rows: many }).success).toBe(false);
  });

  it("accepts steps by element next to position steps", () => {
    for (const step of [{ click: 1 }, { fill: 2, text: "Ada" }, { select: 3, option: "DE" }, { press: "Enter" }, { goto: "https://example.com/a" }, { tap: [0.5, 0.5] }, { hold: [0.5, 0.5], ms: 500 }, { swipe: [[0.1, 0.1], [0.9, 0.9]], ms: 100 }, { key: "back" }, { wait: 10 }]) {
      expect(helperPlanSchema.safeParse({ steps: [step] }).success).toBe(true);
    }
    expect(helperPlanSchema.safeParse({ steps: [{ click: 0 }] }).success).toBe(false);
    expect(helperPlanSchema.safeParse({ steps: [{ fill: 1 }] }).success).toBe(false);
    expect(helperPlanSchema.safeParse({ steps: [{ unknown: 1 }] }).success).toBe(false);
  });
});
