import { describe, expect, it } from "vitest";
import {
  buildIssuePrefill,
  buildIssueUrl,
  buildProblemReport,
  formatDuration,
  GITHUB_ISSUE_BASE_URL,
  GITHUB_ISSUE_URL_MAX_LENGTH,
  isGhosthandsIssueUrl,
  REPORT_MAX_LOG_BYTES,
  REPORT_MAX_LOG_LINES,
  selectLogTail,
  type ProblemReportInput,
} from "./problem-report.js";

function baseInput(overrides: Partial<ProblemReportInput> = {}): ProblemReportInput {
  return {
    appVersion: "1.2.3",
    osName: "Windows",
    osVersion: "10.0.26100",
    installType: "installer",
    appLanguage: "en-GB",
    adbVersion: "Android Debug Bridge version 1.0.41",
    startedAt: "2026-12-23T10:00:00.000Z",
    now: "2026-12-23T10:05:30.000Z",
    phones: [
      { model: "Pixel 8", androidVersion: "15", connection: "USB", state: "device" },
      { model: "Emulator", connection: "Emulator", state: "offline" },
    ],
    features: ["MCP server listening", "Camera running"],
    lastErrors: ["ERROR app first error", "WARN window second warning"],
    appLog: ["2026-12-23T10:05:00.000Z INFO app line one", "2026-12-23T10:05:01.000Z ERROR adb line two"],
    includeLog: true,
    crashedLastTime: true,
    nativeCrashDumps: 2,
    ...overrides,
  };
}

describe("problem report builder", () => {
  it("includes every required system field and the exact details", () => {
    const text = buildProblemReport(baseInput());
    expect(text).toContain("App version: 1.2.3");
    expect(text).toContain("OS: Windows 10.0.26100");
    expect(text).toContain("Install type: installer");
    expect(text).toContain("App language: en-GB");
    expect(text).toContain("adb version: Android Debug Bridge version 1.0.41");
    expect(text).toContain("Uptime: 2026-12-23T10:00:00Z to 2026-12-23T10:05:30Z (5m 30s)");
    expect(text).toContain("Last session ended unexpectedly: yes");
    expect(text).toContain("Native crash dumps on this PC: 2 (not included)");
    expect(text).toContain("- Pixel 8 · Android 15 · USB · device");
    expect(text).toContain("- Emulator · Android version unknown · Emulator · offline");
    expect(text).toContain("- MCP server listening");
    expect(text).toContain("- WARN window second warning");
    expect(text).toContain("App log (last 2 lines,");
    expect(text).toContain("INFO app line one");
  });

  it("omits the app log when the user unticks Include the app log", () => {
    const text = buildProblemReport(baseInput({ includeLog: false, lastErrors: ["ERROR app kept"] }));
    expect(text).toContain("App log: not included.");
    expect(text).not.toContain("INFO app line one");
    expect(text).toContain("ERROR app kept");
  });

  it("handles no phones, features or errors cleanly", () => {
    const text = buildProblemReport(baseInput({ phones: [], features: [], lastErrors: [], nativeCrashDumps: 0 }));
    expect(text).toContain("Connected phones: none");
    expect(text).toContain("Running features now: none");
    expect(text).toContain("Last errors: none");
    expect(text).toContain("Native crash dumps on this PC: 0 (not included)");
  });

  it("keeps only the last 200 log lines and at most 60 KB of log text", () => {
    expect(REPORT_MAX_LOG_LINES).toBe(200);
    expect(REPORT_MAX_LOG_BYTES).toBe(60 * 1024);
    const lines = Array.from({ length: 250 }, (_value, index) => `line ${index + 1}`);
    const tail = selectLogTail(lines);
    expect(tail).toHaveLength(200);
    expect(tail[0]).toBe("line 51");
    expect(tail[199]).toBe("line 250");

    const huge = Array.from({ length: 1000 }, (_value, index) => `line ${index + 1} ${"x".repeat(1000)}`);
    const limited = selectLogTail(huge);
    expect(limited.length).toBeLessThan(200);
    expect(new TextEncoder().encode(limited.join("\n")).length).toBeLessThanOrEqual(REPORT_MAX_LOG_BYTES);
    expect(limited[limited.length - 1]).toContain("line 1000");
  });

  it("formats durations in plain units", () => {
    expect(formatDuration("2026-12-23T10:00:00Z", "2026-12-23T10:00:45Z")).toBe("45s");
    expect(formatDuration("2026-12-23T10:00:00Z", "2026-12-23T10:05:30Z")).toBe("5m 30s");
    expect(formatDuration("2026-12-23T10:00:00Z", "2026-12-23T12:04:00Z")).toBe("2h 4m");
    expect(formatDuration("2026-12-21T10:00:00Z", "2026-12-23T12:00:00Z")).toBe("2d 2h");
    expect(formatDuration("nonsense", "2026-12-23T12:00:00Z")).toBe("unknown");
  });
});

describe("GitHub issue form URL", () => {
  it("prefills the template and the short fields on the fixed Ghosthands issue form", () => {
    const input = baseInput();
    const url = buildIssueUrl(input, "The screen stays black after a rotation");
    const parsed = new URL(url);
    expect(`${parsed.origin}${parsed.pathname}`).toBe(GITHUB_ISSUE_BASE_URL);
    expect(parsed.searchParams.get("template")).toBe("bug_report.yml");
    expect(parsed.searchParams.get("title")).toBe("The screen stays black after a rotation");
    expect(parsed.searchParams.get("what")).toBe("The screen stays black after a rotation");
    expect(parsed.searchParams.get("version")).toBe("1.2.3 (installer)");
    expect(parsed.searchParams.get("environment")).toContain("Windows 10.0.26100");
    expect(parsed.searchParams.get("environment")).toContain("installer");
    expect(parsed.searchParams.get("environment")).toContain("2 phone(s) connected");
    expect(isGhosthandsIssueUrl(url)).toBe(true);
    expect(isGhosthandsIssueUrl("https://example.com/Tctcl/ghosthands/issues/new?template=bug_report.yml")).toBe(false);
    expect(isGhosthandsIssueUrl("https://github.com/someone/else/issues/new?template=bug_report.yml")).toBe(false);
  });

  it("keeps the URL under 6000 characters even with a very long description", () => {
    const what = Array.from({ length: 3000 }, (_value, index) => `words ${index}`).join(" ");
    const url = buildIssueUrl(baseInput(), what);
    expect(url.length).toBeLessThanOrEqual(GITHUB_ISSUE_URL_MAX_LENGTH);
    const parsed = new URL(url);
    expect(parsed.searchParams.get("template")).toBe("bug_report.yml");
    expect(parsed.searchParams.get("what")?.length ?? 0).toBeGreaterThan(100);
    expect(parsed.searchParams.get("title")?.length ?? 0).toBeGreaterThan(0);
    expect(parsed.searchParams.get("version")).toBe("1.2.3 (installer)");
    expect(isGhosthandsIssueUrl(url)).toBe(true);
  });

  it("uses a plain fallback title when What happened is empty", () => {
    expect(buildIssuePrefill(baseInput(), "  ").title).toBe("Problem report from Ghosthands 1.2.3");
  });
});
