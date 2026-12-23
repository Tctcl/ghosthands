import { describe, expect, it } from "vitest";
import { ACTION_IDS, MAX_TIMELINE_EVENTS_PER_RUN, USAGE_CATEGORIES, parseUsageReport, switchesForLevel, type UsageCategory, type UsageCategorySwitches } from "../../shared/usage/index.js";
import { UsageRecorder, type RecorderOptions, type SeenDevice } from "./recorder.js";
import { runCode, START_MS } from "./test-support.js";

const ACTION = ACTION_IDS[0] ?? "list_devices";
const SERIAL = "R58MX123SECRET";
const flags = { firstOpenToday: true, firstOpenWeek: false, firstOpenMonth: false, daysSinceInstall: 3 };

function recorder(categories: UsageCategorySwitches | UsageCategory[], extra: Partial<RecorderOptions> = {}) {
  let ms = START_MS;
  const switches = Array.isArray(categories)
    ? Object.fromEntries(USAGE_CATEGORIES.map((category) => [category, categories.includes(category)])) as UsageCategorySwitches
    : categories;
  const options: RecorderOptions = {
    runCode: runCode(1),
    switches,
    now: () => ms,
    appStartedAt: START_MS,
    runStartedAt: START_MS,
    environment: { appVersion: "0.1.0-alpha.2", os: "windows-11", language: "en", installType: "installer" },
    flags,
    lastRunCrashed: false,
    adbSource: "system-path",
    ...extra,
  };
  return {
    rec: new UsageRecorder(options),
    advance: (seconds: number) => {
      ms += seconds * 1000;
    },
  };
}

function phone(serial = SERIAL, model = "Pixel 8 Pro"): SeenDevice {
  return { serial, state: "device", model, connection: "usb", android: "14" };
}

function build(rec: UsageRecorder, final = false) {
  const built = rec.buildReport(final);
  const parsed = parseUsageReport(built.report);
  if (!parsed.ok) throw new Error(parsed.error);
  return built.report;
}

describe("UsageRecorder: nothing is recorded for a category that is off", () => {
  it("records nothing at all when every category is off", () => {
    const { rec, advance } = recorder(switchesForLevel("none"));
    rec.devicesSeen([phone()]);
    rec.screenStarted(SERIAL);
    rec.screenFirstPicture(SERIAL);
    rec.agentConnected("claude-code");
    rec.agentAction(ACTION, "worked", "agent");
    rec.permissionAnswered("allowed", "control");
    rec.paused(true);
    rec.problem("screen", "timeout");
    rec.windowEvent({ kind: "page_opened", page: "device" });
    advance(60);
    const report = build(rec, true);
    expect(Object.keys(report).sort()).toEqual(["final", "format", "late", "part", "run"]);
  });

  it("drops a category switched off mid-run, including its timeline", () => {
    const { rec } = recorder(["basics", "phones", "timeline"]);
    rec.devicesSeen([phone()]);
    rec.windowEvent({ kind: "page_opened", page: "canvas" });
    rec.setSwitches({ ...switchesForLevel("none"), basics: true, phones: true });
    const report = build(rec);
    expect(report.timeline).toBeUndefined();
    expect(report.phones).toHaveLength(1);
  });

  it("starts a category switched on mid-run from that moment", () => {
    const { rec } = recorder(["basics"]);
    rec.windowEvent({ kind: "page_opened", page: "canvas" });
    rec.setSwitches({ ...switchesForLevel("none"), basics: true, timeline: true, agents: true });
    rec.agentConnected("opencode");
    const report = build(rec);
    expect(report.timeline?.map((event) => event.kind)).toEqual(["agent_connected", "feature_worked"]);
    expect(report.agents?.programs).toEqual(["opencode"]);
  });
});

describe("UsageRecorder: each category alone gives a report with only that category", () => {
  const everything = (rec: UsageRecorder) => {
    rec.devicesSeen([phone()]);
    rec.screenStarted(SERIAL);
    rec.screenFirstPicture(SERIAL);
    rec.screenStopped(SERIAL);
    rec.cameraStatus("camera", undefined, "running");
    rec.agentConnected("codex");
    rec.agentAction(ACTION, "failed", "you");
    rec.permissionAnswered("denied", "control");
    rec.paused(false);
    rec.problem("connect", "adb-missing");
    rec.macroRun("worked");
    rec.filesCopied("failed", SERIAL);
    rec.updateResult("up-to-date");
    rec.windowEvent({ kind: "setup_step", step: "adb" });
    rec.windowEvent({ kind: "feature_opened", feature: "grid" });
  };
  const expected: Record<UsageCategory, string[]> = {
    basics: ["basics"],
    phones: ["phones"],
    problems: ["problems"],
    features: ["features"],
    agents: ["agents"],
    timeline: ["timeline"],
  };

  for (const category of USAGE_CATEGORIES) {
    it(`gives only ${category} when it is the only switch on`, () => {
      const { rec } = recorder([category]);
      everything(rec);
      const report = build(rec);
      const keys = Object.keys(report).filter((key) => !["format", "run", "part", "final", "late"].includes(key));
      expect(keys).toEqual(expected[category]);
    });
  }

  it("gives all six groups when everything is on", () => {
    const { rec } = recorder(switchesForLevel("all"));
    everything(rec);
    const report = build(rec);
    expect(Object.keys(report).filter((key) => !["format", "run", "part", "final", "late"].includes(key)).sort()).toEqual(
      ["agents", "basics", "features", "phones", "problems", "timeline"],
    );
  });
});

describe("UsageRecorder: privacy", () => {
  it("never puts a serial, a file name or error text into the JSON", () => {
    const { rec } = recorder(switchesForLevel("all"));
    rec.devicesSeen([phone()]);
    rec.screenFailed(SERIAL, "other");
    rec.problem("files", "other");
    rec.windowEvent({ kind: "button", control: "file-copy" });
    const text = JSON.stringify(build(rec));
    expect(text).not.toContain(SERIAL);
    expect(text).not.toContain("secret");
    expect(text).not.toContain("Anna");
  });

  it("cleans the phone model to the allowed pattern", () => {
    const { rec } = recorder(["phones"]);
    rec.devicesSeen([phone(SERIAL, "Pixel_8 (Pro)*")]);
    expect(build(rec).phones?.[0]?.model).toBe("Pixel 8 (Pro)");
  });

  it("numbers phones in the order they appear and leaves out a phone whose Android version is not known yet", () => {
    const { rec } = recorder(["phones"]);
    rec.devicesSeen([{ ...phone("A"), android: undefined }, phone("B", "Pixel 6")]);
    rec.devicesSeen([{ ...phone("A"), android: "13" }, phone("B", "Pixel 6")]);
    const phones = build(rec).phones ?? [];
    expect(phones.map((item) => [item.phone, item.model, item.android])).toEqual([
      [1, "Pixel 6", "14"],
      [2, "Pixel 8 Pro", "13"],
    ]);
  });
});

describe("UsageRecorder: parts and timeline", () => {
  it("numbers timeline events and moves to the next part after a commit", () => {
    const { rec, advance } = recorder(["timeline"]);
    rec.windowEvent({ kind: "page_opened", page: "device" });
    advance(3);
    rec.paused(true);
    const first = build(rec);
    expect(first.part).toBe(0);
    expect(first.timeline?.map((event) => [event.n, event.t])).toEqual([[0, 0], [1, 3]]);
    rec.settle(rec.nextPart(false).report);
    rec.paused(false);
    const second = build(rec);
    expect(second.part).toBe(1);
    expect(second.timeline?.map((event) => event.n)).toEqual([2]);
  });

  it("caps the run at the maximum number of events and keeps counting nothing past it", () => {
    const { rec } = recorder(["timeline"]);
    for (let index = 0; index < MAX_TIMELINE_EVENTS_PER_RUN + 25; index += 1) rec.paused(index % 2 === 0);
    let total = 0;
    for (;;) {
      const { report, hasMore } = rec.nextPart(false);
      total += report.timeline?.length ?? 0;
      rec.settle(report);
      if (!hasMore) break;
    }
    expect(total).toBe(MAX_TIMELINE_EVENTS_PER_RUN);
  });

  it("counts the first picture once, however many frames follow", () => {
    const { rec, advance } = recorder(["features", "timeline"]);
    rec.devicesSeen([phone()]);
    rec.screenStarted(SERIAL);
    advance(2);
    for (let frame = 0; frame < 50; frame += 1) rec.screenFirstPicture(SERIAL);
    advance(120);
    rec.screenStarted(SERIAL);
    advance(60);
    const report = build(rec);
    expect(report.timeline?.filter((event) => event.kind === "screen_first_picture")).toHaveLength(1);
    expect(report.features).toMatchObject({ time_to_first_picture: "lt-5s", totals: { screen_minutes: 3 } });
  });

  it("does not mistake an update check for an unfinished setup", () => {
    const { rec } = recorder(["problems"]);
    rec.updateResult("up-to-date");
    expect(build(rec).problems).toEqual({ failures: [], update_result: "up-to-date" });
  });

  it("keeps people's taps and agents' taps apart", () => {
    const { rec } = recorder(["features", "agents", "timeline"]);
    rec.peopleTap();
    rec.agentAction("tap", "worked", "agent");
    rec.agentAction("tap", "worked", "agent");
    rec.agentAction("tap", "worked", "you");
    const report = build(rec);
    expect(report.features?.totals).toMatchObject({ people_taps: 1, agent_taps: 2 });
    expect(report.agents?.actions).toEqual([{ action: "tap", worked: "1-5", failed: "0" }]);
    expect(report.timeline).toHaveLength(2);
  });

  it("writes the basics, with the crash flag after a crash", () => {
    const { rec } = recorder(["basics"], { lastRunCrashed: true });
    rec.lastRunCrashed();
    const basics = build(rec).basics;
    expect(basics).toMatchObject({ app_version: "0.1.0-alpha.2", os: "windows-11", last_run_crashed: true, time_since_install: "first-week" });
  });

  it("leaves out basics when the install type is unknown", () => {
    const { rec } = recorder(["basics"], { environment: { appVersion: "0.1.0-alpha.2", os: "windows-11", language: "en", installType: undefined } });
    expect(build(rec).basics).toBeUndefined();
  });
});
