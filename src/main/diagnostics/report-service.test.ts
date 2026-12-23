import { describe, expect, it } from "vitest";
import { redact } from "../../shared/redact.js";
import { buildIssueUrlFor, buildRedactedProblemReport, type ProblemReportData } from "./report-service.js";

function data(overrides: Partial<ProblemReportData> = {}): ProblemReportData {
  return {
    appVersion: "1.2.3",
    osName: "Linux",
    osVersion: "6.8.0",
    installType: "AppImage",
    appLanguage: "de-DE",
    adbVersion: "1.0.41",
    startedAt: new Date("2026-12-23T10:00:00.000Z"),
    now: new Date("2026-12-23T10:02:00.000Z"),
    phones: [{ model: "Pixel 8", androidVersion: "15", connection: "Wi-Fi", state: "device" }],
    features: ["MCP server listening"],
    lastErrors: ["ERROR adb failed for R58M1234ABCD at /home/alice/x"],
    appLog: [
      "2026-12-23T10:00:00.000Z ERROR app failed token gh_abcdef123456",
      "2026-12-23T10:00:01.000Z INFO screen Pixel 8 on 192.168.1.40:5555",
    ],
    crashedLastTime: false,
    nativeCrashDumps: 1,
    ...overrides,
  };
}

function testRedact(text: string): string {
  return redact(text, {
    homeDir: "/home/alice",
    userName: "alice",
    hostName: "workstation",
  });
}

describe("problem report service", () => {
  it("redacts the final report text once more and leaves the user's own text out of the body", () => {
    const text = buildRedactedProblemReport(
      data(),
      { what: "My name is Alice and my token is gh_secret123456", includeLog: true },
      testRedact,
    );
    expect(text).toContain("App version: 1.2.3");
    expect(text).toContain("Install type: AppImage");
    expect(text).toContain("Pixel 8 · Android 15 · Wi-Fi · device");
    expect(text).not.toContain("R58M1234ABCD");
    expect(text).not.toContain("/home/alice");
    expect(text).not.toContain("gh_abcdef123456");
    expect(text).not.toContain("192.168.1.40");
    expect(text).not.toContain("My name is Alice");
    expect(text).toContain("<home>");
    expect(text).toContain("phone-");
  });

  it("keeps user text as typed in the issue URL and omits the log body when unticked", () => {
    const what = "My token is gh_secret123456 and my name is Alice";
    const url = buildIssueUrlFor(data(), what);
    expect(new URL(url).searchParams.get("what")).toBe(what);
    const text = buildRedactedProblemReport(data(), { what, includeLog: false }, testRedact);
    expect(text).toContain("App log: not included.");
    expect(text).not.toContain("gh_abcdef123456");
  });
});
