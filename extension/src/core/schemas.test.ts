import { describe, expect, it } from "vitest";
import { toExtensionSchema } from "./schemas.js";

const base = { kind: "cursor", id: 1, tab: 2, label: "agent-1", color: "#7cf2c4" } as const;

describe("page extract ask", () => {
  it("accepts extract with optional what and find, and refuses bad values", () => {
    expect(toExtensionSchema.safeParse({ kind: "page", id: 1, tab: 2, ask: { do: "extract", what: "product" } }).success).toBe(true);
    expect(toExtensionSchema.safeParse({ kind: "page", id: 1, tab: 2, ask: { do: "extract", what: "find", find: "lamps" } }).success).toBe(true);
    expect(toExtensionSchema.safeParse({ kind: "page", id: 1, tab: 2, ask: { do: "extract", what: "list", quick: true } }).success).toBe(true);
    expect(toExtensionSchema.safeParse({ kind: "page", id: 1, tab: 2, ask: { do: "extract", what: "other" } }).success).toBe(false);
    expect(toExtensionSchema.safeParse({ kind: "page", id: 1, tab: 2, ask: { do: "extract", extra: true } }).success).toBe(false);
  });
});

describe("cursor schema", () => {
  it("accepts a cursor without a look, as older apps send it", () => {
    expect(toExtensionSchema.safeParse(base).success).toBe(true);
  });

  it("accepts a strict hat and face look", () => {
    const parsed = toExtensionSchema.safeParse({ ...base, look: { hat: "top_hat", face: "cool" } });
    expect(parsed).toMatchObject({ success: true, data: { kind: "cursor", look: { hat: "top_hat", face: "cool" } } });
  });

  it("refuses unknown, missing or extra look fields", () => {
    const results = [
      { hat: "wizard", face: "normal" },
      { hat: "crown", face: "smile" },
      { hat: "crown" },
      { face: "happy" },
      { hat: "crown", face: "happy", extra: true },
      null,
      "crown",
    ].map((look) => toExtensionSchema.safeParse({ ...base, look }).success);
    expect(results).toEqual([false, false, false, false, false, false, false]);
  });
});
