import { describe, expect, it } from "vitest";
import { isFatalProcessError, ProcessErrorGuard, processErrorSignature } from "./process-errors.js";

describe("ProcessErrorGuard", () => {
  it("logs the same error at most once per 10 seconds with a count of suppressed repeats", () => {
    let now = 0;
    const guard = new ProcessErrorGuard(() => now);
    const error = new Error("lookup failed");
    const first = guard.handle("uncaughtException", error);
    expect(first.log).toContain("Uncaught exception");
    expect(first.log).toContain("lookup failed");
    expect(first.showNotice).toBe(true);
    expect(first.keepRunning).toBe(true);

    now = 1000;
    const second = guard.handle("uncaughtException", new Error("lookup failed"));
    expect(second.log).toBeUndefined();
    expect(second.showNotice).toBe(false);

    now = 2000;
    expect(guard.handle("uncaughtException", new Error("lookup failed")).log).toBeUndefined();

    now = 10_000;
    const fourth = guard.handle("uncaughtException", new Error("lookup failed"));
    expect(fourth.log).toContain("repeated 2 more times");
    expect(fourth.showNotice).toBe(true);
  });

  it("logs different errors and unhandled rejections separately with stacks", () => {
    const guard = new ProcessErrorGuard(() => 0);
    const first = guard.handle("unhandledRejection", new Error("one"));
    const second = guard.handle("unhandledRejection", new Error("two"));
    expect(first.log).toContain("Unhandled rejection");
    expect(first.log).toContain("Error: one");
    expect(second.log).toContain("Error: two");
    expect(processErrorSignature("unhandledRejection", "text")).toContain("text");
  });

  it("does not keep running after a fatal out-of-memory exception", () => {
    const guard = new ProcessErrorGuard(() => 0);
    const error = Object.assign(new Error("heap"), { code: "ERR_OUT_OF_MEMORY" });
    expect(isFatalProcessError(error)).toBe(true);
    expect(guard.handle("uncaughtException", error).keepRunning).toBe(false);
    expect(guard.handle("uncaughtException", new Error("Maximum call stack")).keepRunning).toBe(true);
  });
});
