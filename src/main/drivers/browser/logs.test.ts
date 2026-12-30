import { describe, expect, it } from "vitest";
import { MAX_CONSOLE_LINE, consoleCallLine, exceptionLine, loggedAddress, requestLine } from "./logs.js";

describe("browser logs", () => {
  it("hides query values, user info and fragments, and shortens data and blob addresses", () => {
    expect(loggedAddress("https://user:pass@example.com/a/b?token=secret&view=full#part")).toBe("https://example.com/a/b?token=…&view=…");
    expect(loggedAddress("http://example.com/p?flag&empty=")).toBe("http://example.com/p?flag=…&empty=…");
    expect(loggedAddress("data:text/plain,secret")).toBe("data:");
    expect(loggedAddress("blob:https://example.com/1234-5678")).toBe("blob:");
  });

  it("formats a request with its status, type and duration, and never its token", () => {
    const line = requestLine({
      requestId: "1",
      method: "GET",
      address: "https://example.com/cart?token=secret",
      type: "Fetch",
      loaderId: "L",
      start: 1,
      status: 200,
      failure: undefined,
      durationMs: 12.4,
      finished: true,
    });
    expect(line).toBe("GET https://example.com/cart?token=… 200 Fetch 12 ms");
    expect(line).not.toContain("secret");
  });

  it("takes only string, number and boolean values or the description of console arguments", () => {
    const line = consoleCallLine({
      type: "warning",
      args: [
        { type: "string", value: "hello" },
        { type: "number", value: 42 },
        { type: "boolean", value: true },
        { type: "object", description: "Object" },
        { type: "undefined" },
      ],
    });
    expect(line).toBe("warning: hello 42 true Object undefined");
    expect(consoleCallLine({ type: "log", args: [{ type: "string", value: `${"x".repeat(600)}\nmore` }] })).toHaveLength(MAX_CONSOLE_LINE);
  });

  it("adds the file and line of an uncaught error without its query", () => {
    const line = exceptionLine({
      text: "Uncaught",
      exception: { description: "Error: boom\n    at https://example.com/page?token=secret:2:3" },
      url: "https://example.com/page?token=secret",
      lineNumber: 4,
    });
    expect(line).toContain("Error: boom");
    expect(line).toContain("https://example.com/page?token=…:5");
    expect(line).not.toContain("secret");
    expect(line).not.toContain("at https");
  });
});
