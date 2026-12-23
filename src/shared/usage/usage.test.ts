import { describe, expect, it } from "vitest";
import {
  ACTION_IDS,
  DEFAULT_SEND_INTERVAL,
  MAX_REPORT_BYTES,
  MAX_TIMELINE_EVENTS_PER_PART,
  SEND_INTERVAL_LABELS,
  SEND_INTERVALS,
  USAGE_CATEGORIES,
  USAGE_CATEGORY_DESCRIPTIONS,
  USAGE_CATEGORY_LABELS,
  USAGE_LEVELS,
  categoriesForLevel,
  parseUsageReport,
  sharingLevelOfState,
  usageReportSchema,
  usageStateFromReport,
  type UsageReport,
} from "./index.js";

function capabilities() {
  return {
    screen: { status: "worked" as const },
    files: { status: "not-tried" as const },
    camera: { status: "failed" as const, failure: "camera-failed" as const },
    "dual-camera": { status: "not-tried" as const },
    "virtual-camera": { status: "not-tried" as const },
    "extra-screen": { status: "not-tried" as const },
    sound: { status: "not-tried" as const },
  };
}

function validReport(): UsageReport {
  const action = ACTION_IDS[0] ?? "list_devices";
  return {
    format: 1,
    run: "0123456789abcdef0123456789abcdef",
    part: 0,
    final: false,
    late: false,
    basics: {
      app_version: "0.1.0-alpha.2",
      os: "windows-11",
      language: "en",
      install_type: "installer",
      first_open_today: true,
      first_open_week: true,
      first_open_month: true,
      time_since_install: "first-week",
      run_length: "5-15m",
      phones_at_once: "1",
      last_run_crashed: false,
    },
    phones: [
      {
        phone: 1,
        model: "Pixel 8 Pro",
        android: "14",
        connection: "wifi",
        capabilities: capabilities(),
      },
    ],
    problems: {
      failures: [{ code: "camera-failed", area: "camera", count: "1" }],
      crash_place: "screen",
      setup: {
        last_step: "media",
        help_shown: true,
        first_phone_connected: true,
        time_taken: "1-5m",
        adb_source: "android-sdk",
        last_update_result: "up-to-date",
      },
    },
    features: {
      items: [{ feature: "camera", opened: true, worked: false, failed: true }],
      time_to_first_picture: "5-15s",
      smoothness: "30-59fps",
      reconnects: "0",
      totals: { screen_minutes: 12, people_taps: 4, agent_taps: 9, macros_run: 1, files_copied: 0 },
    },
    agents: {
      programs: ["claude-code", "other"],
      actions: [{ action, worked: "1-5", failed: "0" }],
      permissions: { allowed: 2, denied: 1, unanswered: 0 },
    },
    timeline: [
      { t: 0, n: 0, kind: "page_opened", page: "canvas" },
      { t: 2, n: 1, kind: "phone_connected", phone: 1, connection: "usb" },
      { t: 4, n: 2, kind: "agent_action", action, outcome: "worked" },
    ],
  };
}

describe("usage format presets and labels", () => {
  it("turns categories on for each level", () => {
    expect(categoriesForLevel("all")).toEqual(USAGE_CATEGORIES);
    expect(categoriesForLevel("basics")).toEqual(["basics", "phones", "problems"]);
    expect(categoriesForLevel("none")).toEqual([]);
    expect(USAGE_LEVELS).toEqual(["all", "basics", "none"]);
  });

  it("exports a label and one sentence for every category", () => {
    for (const category of USAGE_CATEGORIES) {
      expect(USAGE_CATEGORY_LABELS[category].length).toBeGreaterThan(0);
      const sentence = USAGE_CATEGORY_DESCRIPTIONS[category];
      expect(sentence.endsWith(".")).toBe(true);
      expect(sentence).not.toContain("!");
    }
  });

  it("exports send intervals with labels and the 5 minute default", () => {
    expect(SEND_INTERVALS).toEqual(["5min", "hourly", "on-close"]);
    expect(DEFAULT_SEND_INTERVAL).toBe("5min");
    expect(SEND_INTERVAL_LABELS["5min"]).toBe("Every 5 minutes");
    expect(SEND_INTERVAL_LABELS.hourly).toBe("Once an hour");
    expect(SEND_INTERVAL_LABELS["on-close"]).toBe("When I close the app");
  });
});

describe("usage report schema", () => {
  it("accepts a full report with state and event steps", () => {
    const parsed = parseUsageReport(validReport());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.report.phones?.[0]?.model).toBe("Pixel 8 Pro");
    expect(parsed.report.timeline?.length).toBe(3);
    expect(MAX_REPORT_BYTES).toBe(256 * 1024);
  });

  it("refuses unknown fields at every level", () => {
    expect(parseUsageReport({ ...validReport(), note: "free text" }).ok).toBe(false);
    const withExtraBasics = validReport();
    expect(
      parseUsageReport({ ...withExtraBasics, basics: { ...withExtraBasics.basics, prompt: "hi" } }).ok,
    ).toBe(false);
    const withExtraPhone = validReport();
    expect(
      parseUsageReport({
        ...withExtraPhone,
        phones: [{ ...withExtraPhone.phones?.[0], serial: "ABC123" }],
      }).ok,
    ).toBe(false);
    const withExtraEvent = validReport();
    expect(
      parseUsageReport({
        ...withExtraEvent,
        timeline: [{ t: 0, n: 0, kind: "page_opened", page: "canvas", text: "typed" }],
      }).ok,
    ).toBe(false);
  });

  it("accepts release and prerelease versions", () => {
    const base = validReport();
    if (base.basics === undefined) throw new Error("missing basics");
    for (const version of ["1.2.3", "0.1.0-alpha.1", "1.0.0-beta.12"]) {
      expect(parseUsageReport({ ...base, basics: { ...base.basics, app_version: version } }).ok).toBe(true);
    }
  });

  it("refuses free text, bad models, bad versions and huge values", () => {
    const base = validReport();
    const phone = base.phones?.[0];
    if (phone === undefined) throw new Error("missing phone");
    expect(
      parseUsageReport({
        ...base,
        phones: [{ ...phone, model: "Pixel <script>alert(1)</script>" }],
      }).ok,
    ).toBe(false);
    expect(
      parseUsageReport({ ...base, phones: [{ ...phone, model: "x".repeat(41) }] }).ok,
    ).toBe(false);
    expect(parseUsageReport({ ...base, phones: [{ ...phone, android: "14 beta" }] }).ok).toBe(false);
    expect(
      parseUsageReport({
        ...base,
        basics: base.basics === undefined ? undefined : { ...base.basics, app_version: "1.2.3-luke" },
      }).ok,
    ).toBe(false);
    expect(
      parseUsageReport({
        ...base,
        basics: base.basics === undefined ? undefined : { ...base.basics, language: "some language" },
      }).ok,
    ).toBe(false);
    expect(
      parseUsageReport({
        ...base,
        basics: base.basics === undefined ? undefined : { ...base.basics, first_open_today: "yes" as unknown as boolean },
      }).ok,
    ).toBe(false);
    expect(
      parseUsageReport({
        ...base,
        features:
          base.features === undefined
            ? undefined
            : { ...base.features, totals: { ...base.features.totals, people_taps: -1 } },
      }).ok,
    ).toBe(false);
  });

  it("requires the envelope fields and numeric run code", () => {
    const report = validReport();
    expect(parseUsageReport({ ...report, run: "not-hex" }).ok).toBe(false);
    expect(parseUsageReport({ ...report, part: -1 }).ok).toBe(false);
    expect(parseUsageReport({ ...report, format: 2 }).ok).toBe(false);
    expect(parseUsageReport({ ...report, final: undefined }).ok).toBe(false);
    expect(parseUsageReport({ ...report, late: undefined }).ok).toBe(false);
  });

  it("requires a failure code only on failed capabilities", () => {
    const base = validReport();
    const phone = base.phones?.[0];
    if (phone === undefined) throw new Error("missing phone");
    const missingFailure = {
      ...phone,
      capabilities: { ...phone.capabilities, camera: { status: "failed" as const } },
    };
    expect(parseUsageReport({ ...base, phones: [missingFailure] }).ok).toBe(false);
    const extraFailure = {
      ...phone,
      capabilities: { ...phone.capabilities, screen: { status: "worked" as const, failure: "other" as const } },
    };
    expect(parseUsageReport({ ...base, phones: [extraFailure] }).ok).toBe(false);
  });

  it("bounds timeline events and phone numbers", () => {
    const base = validReport();
    expect(parseUsageReport({ ...base, timeline: [{ t: 0, n: 0, kind: "quit" }] }).ok).toBe(true);
    expect(
      parseUsageReport({
        ...base,
        timeline: [{ t: 0, n: 0, kind: "phone_connected", phone: 51, connection: "usb" }],
      }).ok,
    ).toBe(false);
    expect(
      parseUsageReport({
        ...base,
        timeline: [{ t: 0, n: 0, kind: "phone_connected", phone: "ABC123", connection: "usb" }],
      }).ok,
    ).toBe(false);
    expect(
      parseUsageReport({ ...base, timeline: [{ t: -1, n: 0, kind: "quit" }] }).ok,
    ).toBe(false);
    const tooMany = Array.from({ length: MAX_TIMELINE_EVENTS_PER_PART + 1 }, (_, index) => ({
      t: index,
      n: index,
      kind: "quit" as const,
    }));
    expect(parseUsageReport({ ...base, timeline: tooMany }).ok).toBe(false);
    expect(parseUsageReport({ ...base, timeline: tooMany.slice(0, MAX_TIMELINE_EVENTS_PER_PART) }).ok).toBe(true);
  });

  it("refuses actions that are not in the registry", () => {
    const base = validReport();
    expect(
      usageReportSchema.safeParse({
        ...base,
        agents: {
          ...base.agents,
          actions: [{ action: "not_a_real_action", worked: "1-5", failed: "0" }],
        },
      }).success,
    ).toBe(false);
    expect(
      usageReportSchema.safeParse({
        ...base,
        timeline: [{ t: 0, n: 0, kind: "agent_action", action: "not_a_real_action", outcome: "worked" }],
      }).success,
    ).toBe(false);
  });
});

describe("usage state helpers", () => {
  it("keeps categories from a report without free fields", () => {
    const state = usageStateFromReport(validReport());
    expect(Object.keys(state).toSorted()).toEqual(["agents", "basics", "features", "phones", "problems"]);
    expect(sharingLevelOfState(state, true)).toBe("all");
    expect(sharingLevelOfState(state, false)).toBe("custom");
    const basicsOnly = usageStateFromReport({
      ...validReport(),
      phones: undefined,
      problems: undefined,
      features: undefined,
      agents: undefined,
      timeline: undefined,
    });
    expect(sharingLevelOfState(basicsOnly)).toBe("custom");
    const bare = usageStateFromReport({
      format: 1,
      run: validReport().run,
      part: 0,
      final: true,
      late: false,
    });
    expect(sharingLevelOfState(bare)).toBe("none");
  });
});
