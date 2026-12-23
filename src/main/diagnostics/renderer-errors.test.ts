import { describe, expect, it } from "vitest";
import { RENDERER_ERROR_MAX_BYTES } from "../../shared/diagnostics.js";
import { RendererErrorSink, rendererErrorReportSchema } from "./renderer-errors.js";

function memorySink(now: () => number) {
  const logs: string[] = [];
  const sink = new RendererErrorSink({ log: (message) => logs.push(message), now });
  return { sink, logs };
}

describe("renderer error IPC validation", () => {
  it("accepts a valid report and writes one log entry with its stack", () => {
    const { sink, logs } = memorySink(() => 0);
    const accepted = sink.receive({
      source: "react-boundary",
      message: "Cannot read properties",
      stack: "Error: Cannot read properties\n at Panel",
      componentStack: " at Panel",
      scope: "panel",
      label: "settings",
    });
    expect(accepted).toBe(true);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain("Renderer error (react-boundary, panel)");
    expect(logs[0]).toContain("Cannot read properties");
    expect(logs[0]).toContain("component stack");
  });

  it("rejects invalid shapes, unknown fields and bad sources", () => {
    const { sink, logs } = memorySink(() => 0);
    expect(sink.receive(undefined)).toBe(false);
    expect(sink.receive({ source: "other", message: "bad" })).toBe(false);
    expect(sink.receive({ source: "window", message: "" })).toBe(false);
    expect(sink.receive({ source: "window", message: "ok", extra: true })).toBe(false);
    expect(sink.receive({ source: "window", message: "ok", scope: 12 })).toBe(false);
    expect(logs).toEqual([]);
  });

  it("rejects payloads above the 8 KB limit even when fields look valid", () => {
    const { sink, logs } = memorySink(() => 0);
    const huge = { source: "window", message: "x".repeat(RENDERER_ERROR_MAX_BYTES) };
    expect(sink.receive(huge)).toBe(false);
    const overStack = { source: "window", message: "ok", stack: "y".repeat(RENDERER_ERROR_MAX_BYTES) };
    expect(sink.receive(overStack)).toBe(false);
    expect(rendererErrorReportSchema.safeParse({ source: "window", message: "ok" }).success).toBe(true);
    expect(logs).toEqual([]);
  });

  it("rate-limits repeated errors and carries the suppressed count", () => {
    let now = 0;
    const { sink, logs } = memorySink(() => now);
    const report = { source: "window", message: "same failure", scope: "app" };
    expect(sink.receive(report)).toBe(true);
    now = 1000;
    expect(sink.receive(report)).toBe(false);
    now = 2000;
    expect(sink.receive(report)).toBe(false);
    now = 10_000;
    expect(sink.receive(report)).toBe(true);
    expect(logs).toHaveLength(2);
    expect(logs[1]).toContain("2 similar reports suppressed");
  });

  it("caps total renderer error entries per window", () => {
    const now = 0;
    const { sink, logs } = memorySink(() => now);
    for (let index = 0; index < 25; index++) {
      sink.receive({ source: "window", message: `different ${index}` });
    }
    expect(logs).toHaveLength(20);
  });
});
