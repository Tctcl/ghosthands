import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hasAcceptedTerms, rememberTermsAcceptance } from "./terms.js";

describe("terms acceptance", () => {
  it("starts unaccepted, then remembers acceptance", () => {
    const dir = mkdtempSync(join(tmpdir(), "ghosthands-terms-"));
    try {
      expect(hasAcceptedTerms(dir)).toBe(false);
      rememberTermsAcceptance(dir);
      expect(hasAcceptedTerms(dir)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("treats a corrupt terms file as not accepted", () => {
    const dir = mkdtempSync(join(tmpdir(), "ghosthands-terms-"));
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "platform-tools-terms.json"), "{ broken", "utf8");
      expect(hasAcceptedTerms(dir)).toBe(false);
      writeFileSync(join(dir, "platform-tools-terms.json"), JSON.stringify({ accepted: false }), "utf8");
      expect(hasAcceptedTerms(dir)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
