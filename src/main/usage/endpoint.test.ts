import { describe, expect, it } from "vitest";
import { parseUsageEndpointOverride } from "../config.js";

describe("GHOSTHANDS_USAGE_ENDPOINT override", () => {
  it("accepts only a local http address with a port, outside packaged builds", () => {
    expect(parseUsageEndpointOverride("http://127.0.0.1:8787", false)).toBe("http://127.0.0.1:8787");
    expect(parseUsageEndpointOverride(" http://localhost:3000 ", false)).toBe("http://localhost:3000");
    expect(parseUsageEndpointOverride("http://127.0.0.1:8787", true)).toBeUndefined();
  });

  it("refuses other hosts, https, paths and bad ports", () => {
    for (const value of [
      "https://127.0.0.1:8787",
      "http://example.com:8787",
      "http://0.0.0.0:8787",
      "http://127.0.0.1:8787/v1",
      "http://127.0.0.1:99999",
      "http://127.0.0.1",
      "",
    ]) {
      expect(parseUsageEndpointOverride(value, false)).toBeUndefined();
    }
    expect(parseUsageEndpointOverride(undefined, false)).toBeUndefined();
  });
});
