import { describe, expect, it } from "vitest";
import { RENDERER_ERROR_MAX_BYTES } from "../../../shared/diagnostics.js";
import {
  boundaryMessage,
  boundaryPrefill,
  buildBoundaryErrorReport,
  buildRendererErrorReport,
  errorMessage,
} from "./model.js";

describe("diagnostics model", () => {
  it("describes each boundary scope in plain sentence case", () => {
    expect(boundaryMessage("app", undefined)).toBe("Ghosthands stopped working in this window.");
    expect(boundaryMessage("page", "settings")).toBe("The settings stopped working.");
    expect(boundaryMessage("panel", "camera")).toBe("The camera panel stopped working.");
    expect(boundaryMessage("panel", "  ")).toBe("This panel stopped working.");
    expect(boundaryPrefill("panel", "camera")).toContain("Other parts of Ghosthands keep running.");
  });

  it("builds a report with source, scope, label and component stack", () => {
    const error = new Error("boom");
    const report = buildBoundaryErrorReport(error, " at CameraPanel", "panel", "camera");
    expect(report.source).toBe("react-boundary");
    expect(report.message).toBe("boom");
    expect(report.scope).toBe("panel");
    expect(report.label).toBe("camera");
    expect(report.componentStack).toBe("at CameraPanel");
    expect(report.stack).toContain("Error: boom");
  });

  it("handles unknown thrown values and fits very large stacks in the 8 KB limit", () => {
    expect(errorMessage(undefined)).toBe("Unknown error");
    expect(errorMessage("plain text")).toBe("plain text");
    const report = buildRendererErrorReport(
      "window",
      new Error("x".repeat(20_000)),
      `https://example.invalid/${"a".repeat(500)}`,
    );
    expect(new TextEncoder().encode(JSON.stringify(report)).length).toBeLessThanOrEqual(RENDERER_ERROR_MAX_BYTES);
    expect(report.message.length).toBeGreaterThan(0);
  });
});
