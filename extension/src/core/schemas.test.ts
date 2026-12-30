import { describe, expect, it } from "vitest";
import { toExtensionSchema } from "./schemas.js";

const base = { kind: "cursor", id: 1, tab: 2, label: "agent-1", color: "#7cf2c4" } as const;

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
