import { describe, expect, it } from "vitest";
import { redactText } from "./redact.js";

describe("redactText", () => {
  it("hides a long secret whole when a shorter one is part of it", () => {
    expect(redactText("typed hunter22 here", ["hunter", "hunter22"])).toBe("typed [hidden] here");
  });

  it("ignores upper and lower case and special characters", () => {
    expect(redactText("A.B+c and a.b+C", ["a.b+c"])).toBe("[hidden] and [hidden]");
  });
});
