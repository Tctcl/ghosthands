import { describe, expect, it } from "vitest";
import type { ActivityEntry } from "../../../shared/agents.js";
import type { Device } from "../../../shared/devices.js";
import type { Macro, MacroRunProgress } from "../../../shared/macros.js";
import type { Schedule } from "../../../shared/schedules.js";
import {
  describeLastRun,
  failedStepIndex,
  filterMacros,
  groupMacros,
  blankLabel,
  chosenPlaces,
  isPasswordLikeName,
  lastMacroRun,
  macroDeviceInfo,
  macroDeviceKinds,
  macroKindIcon,
  macroQuietLine,
  macroScheduleText,
  macroSchemaProblem,
  macroStepDevice,
  macroWhereText,
  missingBlanks,
  panelStepInstruction,
  findMacro,
  planMacroRun,
  defaultScheduleSelection,
  resolveRunChoices,
  runProgressLine,
  runProgressPercent,
  runSerialForMacro,
  scheduleDeviceLine,
  scheduleInputsFor,
  scheduleLine,
  scheduleUnavailable,
  scheduleUnavailableTitle,
  splitBlanks,
  waitWords,
  type MacroRunContext,
} from "./model";

const NOW = Date.parse("2026-12-22T12:00:00.000Z");

const PIXEL: Device = { serial: "PIXEL7PRO", state: "device", model: "Pixel_7_Pro" };
const OFFLINE: Device = { serial: "OLD", state: "offline", model: "Pixel_4" };

const DAILY: Schedule = {
  id: "11111111-1111-4111-8111-111111111111",
  macroId: "macro-1",
  mode: "daily",
  time: "07:30",
  serials: ["PIXEL7PRO"],
  enabled: true,
};

const INTERVAL: Schedule = {
  id: "22222222-2222-4222-8222-222222222222",
  macroId: "macro-1",
  mode: "interval",
  everyMinutes: 30,
  serials: ["OLD"],
  enabled: true,
};

function entry(
  agentName: string,
  tool: string,
  summary: string,
  secondsAgo: number,
  ok = true,
): ActivityEntry {
  return {
    time: new Date(NOW - secondsAgo * 1000).toISOString(),
    agentName,
    slot: 1,
    actor: agentName === "you" ? "you" : "agent",
    serial: "PIXEL7PRO",
    deviceName: "Pixel 7 Pro",
    tool,
    summary,
    ok,
  };
}

describe("macroScheduleText", () => {
  it("says No schedule when nothing is scheduled", () => {
    expect(macroScheduleText("macro-1", [])).toBe("No schedule");
  });

  it("describes one schedule in plain words", () => {
    expect(macroScheduleText("macro-1", [DAILY])).toBe("Daily at 07:30");
    expect(macroScheduleText("macro-1", [INTERVAL])).toBe("Every 30 minutes");
  });

  it("summarizes more than one schedule", () => {
    expect(macroScheduleText("macro-1", [DAILY, INTERVAL])).toBe("Daily at 07:30 +1 more");
  });
});

describe("macro device helpers", () => {
  it("uses the first scheduled device name for the card chip", () => {
    expect(macroDeviceInfo("macro-1", [DAILY], [PIXEL])).toEqual({
      serial: "PIXEL7PRO",
      label: "Pixel 7 Pro",
    });
    expect(macroDeviceInfo("macro-2", [], [PIXEL])).toEqual({
      serial: undefined,
      label: "Any phone",
    });
  });

  it("runs on a ready scheduled device, else any ready device", () => {
    expect(runSerialForMacro("macro-1", [DAILY, INTERVAL], [OFFLINE, PIXEL])).toBe("PIXEL7PRO");
    expect(runSerialForMacro("macro-1", [INTERVAL], [OFFLINE, PIXEL])).toBe("PIXEL7PRO");
    expect(runSerialForMacro("macro-1", [DAILY], [OFFLINE])).toBeUndefined();
  });
});

describe("lastMacroRun", () => {
  it("matches the macro's latest run activity entry", () => {
    const activity = [
      entry("you", "run_macro", "ran macro Morning check", 10),
      entry("you", "run_macro", "ran macro Morning check", 100),
      entry("you", "run_macro", "ran macro Other", 5),
    ];
    expect(lastMacroRun({ name: "Morning check" }, activity)?.time).toBe(
      new Date(NOW - 10_000).toISOString(),
    );
  });

  it("ignores other tools and other macros", () => {
    const activity = [entry("you", "tap", "ran macro Morning check", 10)];
    expect(lastMacroRun({ name: "Morning check" }, activity)).toBeUndefined();
  });

  it("formats relative run times with the result", () => {
    expect(describeLastRun({ time: new Date(NOW - 20_000).toISOString(), ok: true }, NOW)).toBe(
      "just now · ok",
    );
    expect(describeLastRun({ time: new Date(NOW - 5 * 60_000).toISOString(), ok: false }, NOW)).toBe(
      "5 min ago · failed",
    );
    expect(describeLastRun({ time: new Date(NOW - 2 * 3600_000).toISOString(), ok: true }, NOW)).toBe(
      "2 h ago · ok",
    );
    expect(describeLastRun({ time: new Date(NOW - 3 * 86400_000).toISOString(), ok: true }, NOW)).toBe(
      "3 d ago · ok",
    );
  });
});

const PHONE_MACRO: Macro = {
  schemaVersion: 2,
  id: "phone-one",
  name: "Morning check",
  createdBy: "user",
  devices: [{ id: "phone", kind: "phone" }],
  steps: [
    { kind: "tap", target: { role: "button", name: "Search" } },
    { kind: "wait", ms: 500 },
  ],
};

const WEB_MACRO: Macro = {
  schemaVersion: 2,
  id: "web-one",
  name: "Shop order",
  about: "Check the shop",
  createdBy: "claude",
  devices: [{ id: "shop", kind: "browser", scope: "web:example.com" }],
  steps: [{ kind: "open", what: "https://example.com" }],
};

const GENERIC_WEB: Macro = {
  schemaVersion: 2,
  id: "web-any",
  name: "Any site",
  createdBy: "user",
  devices: [{ id: "tab", kind: "browser" }],
  steps: [{ kind: "scroll", direction: "down", amount: 1 }],
};

const DESKTOP_MACRO: Macro = {
  schemaVersion: 2,
  id: "desk-one",
  name: "Write a note",
  createdBy: "user",
  devices: [
    { id: "notes", kind: "desktop", scope: "desktop:notepad.exe" },
    { id: "phone", kind: "phone" },
  ],
  steps: [
    { kind: "fill", target: { role: "textbox", name: "Text" }, text: "Hello" },
    { kind: "tap", on: "phone", target: { role: "button", name: "Save" } },
  ],
};

describe("macro grouping and quiet lines", () => {
  it("puts macros for the selected website first and the rest in Other macros", () => {
    const target = { kind: "browser" as const, name: "example.com", scope: "web:example.com" };
    const grouped = groupMacros([PHONE_MACRO, WEB_MACRO, GENERIC_WEB, DESKTOP_MACRO], target);
    expect(grouped.forTarget.map((macro) => macro.id)).toEqual(["web-one", "web-any"]);
    expect(grouped.other.map((macro) => macro.id)).toEqual(["phone-one", "desk-one"]);
  });

  it("lets a website scope cover its subdomains and keeps another website out", () => {
    const target = { kind: "browser" as const, name: "shop.example.com", scope: "web:shop.example.com" };
    expect(groupMacros([WEB_MACRO], target).forTarget).toHaveLength(1);
    const other = { kind: "browser" as const, name: "other.org", scope: "web:other.org" };
    expect(groupMacros([WEB_MACRO], other).forTarget).toHaveLength(0);
    expect(groupMacros([WEB_MACRO], other).other).toHaveLength(1);
  });

  it("fits a macro with no scope to every device of its kind", () => {
    const phoneTarget = { kind: "phone" as const, name: "Pixel 7 Pro" };
    expect(groupMacros([PHONE_MACRO], phoneTarget).forTarget).toHaveLength(1);
    expect(groupMacros([WEB_MACRO], phoneTarget).forTarget).toHaveLength(0);
    const scopedPhone: Macro = { ...PHONE_MACRO, id: "app", devices: [{ id: "phone", kind: "phone", scope: "android:com.example" }] };
    expect(groupMacros([scopedPhone], phoneTarget).forTarget).toHaveLength(0);
  });

  it("puts a desktop program in its own group and names its scope", () => {
    const target = { kind: "desktop" as const, name: "notepad.exe", scope: "desktop:notepad.exe" };
    expect(groupMacros([DESKTOP_MACRO], target).forTarget.map((macro) => macro.id)).toEqual(["desk-one"]);
    expect(macroWhereText(DESKTOP_MACRO)).toBe("notepad.exe + Any phone");
    const both: Macro = { ...DESKTOP_MACRO, devices: [{ id: "browser", kind: "browser" }, { id: "notes", kind: "desktop", scope: "desktop:notepad.exe" }] };
    expect(groupMacros([both], target).forTarget).toHaveLength(1);
    expect(groupMacros([both], { kind: "browser", name: "x.org", scope: "web:x.org" }).forTarget).toHaveLength(0);
    expect(macroQuietLine(WEB_MACRO)).toBe("example.com · 1 step · made by claude");
    expect(macroQuietLine(PHONE_MACRO)).toBe("Any phone · 2 steps");
    expect(macroDeviceKinds(DESKTOP_MACRO)).toEqual(["desktop", "phone"]);
    expect(macroKindIcon("desktop")).toBe("monitor");
  });

  it("searches names, descriptions and scopes", () => {
    expect(filterMacros([PHONE_MACRO, WEB_MACRO, GENERIC_WEB], "morning").map((m) => m.id)).toEqual(["phone-one"]);
    expect(filterMacros([PHONE_MACRO, WEB_MACRO, GENERIC_WEB], "claude").map((m) => m.id)).toEqual(["web-one"]);
    expect(filterMacros([PHONE_MACRO, WEB_MACRO, GENERIC_WEB], "example").map((m) => m.id)).toEqual(["web-one"]);
    expect(filterMacros([PHONE_MACRO, WEB_MACRO], "  ")).toHaveLength(2);
  });

  it("finds a step's device and falls back to the first", () => {
    expect(macroStepDevice(DESKTOP_MACRO, DESKTOP_MACRO.steps[0] ?? {})?.id).toBe("notes");
    expect(macroStepDevice(DESKTOP_MACRO, DESKTOP_MACRO.steps[1] ?? {})?.id).toBe("phone");
  });
});

const CONTEXT: MacroRunContext = {
  selectedTarget: { kind: "phone", name: "Pixel 7 Pro" },
  selectedDeviceKey: "PIXEL7PRO",
  selectedDisplay: "main",
  phones: [
    { serial: "PIXEL7PRO", name: "Pixel 7 Pro", display: "main" },
    { serial: "PIXEL8", name: "Pixel 8" },
  ],
  browsers: [
    { id: "browser-1", name: "example.com", scope: "web:example.com" },
    { id: "browser-2", name: "other.org", scope: "web:other.org" },
  ],
  apps: [{ id: "app-1", name: "notepad.exe", scope: "desktop:notepad.exe" }],
  savedSessions: ["work"],
};

describe("planning a macro run", () => {
  it("uses the selected panel when it fits", () => {
    const plan = planMacroRun(PHONE_MACRO, CONTEXT);
    expect(plan.problem).toBeUndefined();
    expect(plan.needsPrompt).toBe(false);
    expect(plan.slots[0]?.choice).toEqual({ slot: "phone", device: "PIXEL7PRO", display: "main" });
    const resolved = resolveRunChoices(plan, {});
    expect(resolved).toEqual({ ok: true, devices: [{ slot: "phone", device: "PIXEL7PRO", display: "main" }] });
  });

  it("asks for the blanks of the macros inside a macro", () => {
    const inner = { ...PHONE_MACRO, id: "inner", name: "Sign in", steps: [{ kind: "type" as const, text: "{{mail}}" }] };
    const outer = { ...PHONE_MACRO, steps: [{ kind: "macro" as const, macro: "sign in" }] };
    const plan = planMacroRun(outer, CONTEXT, (reference) => findMacro([inner], reference));
    expect(plan.blanks).toEqual(["mail"]);
    expect(plan.needsPrompt).toBe(true);
  });

  it("asks when there is a choice and picks the only device when there is not", () => {
    const noSelected = planMacroRun(PHONE_MACRO, { ...CONTEXT, selectedTarget: undefined, selectedDeviceKey: undefined });
    expect(noSelected.slots[0]?.choice).toBeUndefined();
    expect(noSelected.slots[0]?.needsChoice).toBe(true);
    expect(noSelected.slots[0]?.candidates.map((c) => c.device)).toEqual(["PIXEL7PRO", "PIXEL8"]);
    expect(noSelected.needsPrompt).toBe(true);
    const onePhone = planMacroRun(PHONE_MACRO, {
      ...CONTEXT,
      selectedTarget: undefined,
      selectedDeviceKey: undefined,
      phones: [{ serial: "PIXEL7PRO", name: "Pixel 7 Pro" }],
    });
    expect(onePhone.slots[0]?.choice).toEqual({ slot: "phone", device: "PIXEL7PRO" });
    expect(onePhone.needsPrompt).toBe(false);
  });

  it("offers open browsers, Empty browser and saved sessions", () => {
    const target = { kind: "browser" as const, name: "other.org", scope: "web:other.org" };
    const plan = planMacroRun(WEB_MACRO, {
      ...CONTEXT,
      selectedTarget: target,
      selectedDeviceKey: "browser-2",
    });
    expect(plan.needsPrompt).toBe(true);
    const slotPlan = plan.slots[0];
    expect(slotPlan?.needsChoice).toBe(true);
    expect(slotPlan?.candidates.map((c) => c.device)).toEqual(["browser-1", "new", "saved:work"]);
    expect(slotPlan?.candidates.map((c) => c.label)).toEqual([
      "example.com",
      "Empty browser",
      "Saved session: work",
    ]);
    const resolved = resolveRunChoices(plan, { shop: "saved:work" });
    expect(resolved).toEqual({ ok: true, devices: [{ slot: "shop", device: "saved:work" }] });
  });

  it("uses the selected browser when it fits the macro's website", () => {
    const plan = planMacroRun(
      WEB_MACRO,
      { ...CONTEXT, selectedTarget: { kind: "browser", name: "example.com", scope: "web:example.com" }, selectedDeviceKey: "browser-1" },
    );
    expect(plan.needsPrompt).toBe(false);
    expect(plan.slots[0]?.choice).toEqual({ slot: "shop", device: "browser-1" });
  });

  it("auto-picks the browser when it is the only candidate", () => {
    const plan = planMacroRun(WEB_MACRO, {
      ...CONTEXT,
      selectedTarget: { kind: "browser", name: "other.org", scope: "web:other.org" },
      selectedDeviceKey: "browser-2",
      browsers: [],
      savedSessions: [],
    });
    expect(plan.needsPrompt).toBe(false);
    expect(plan.slots[0]?.choice).toEqual({ slot: "shop", device: "new" });
  });

  it("uses the selected program when it fits and explains when no program is open", () => {
    const desktopTarget = { kind: "desktop" as const, name: "notepad.exe", scope: "desktop:notepad.exe" };
    const plan = planMacroRun(DESKTOP_MACRO, {
      ...CONTEXT,
      selectedTarget: desktopTarget,
      selectedDeviceKey: "app-1",
    });
    expect(plan.problem).toBeUndefined();
    expect(plan.slots[0]?.choice).toEqual({ slot: "notes", device: "app-1" });
    expect(plan.slots[1]?.needsChoice).toBe(true);
    expect(plan.needsPrompt).toBe(true);
    const none = planMacroRun(DESKTOP_MACRO, { ...CONTEXT, apps: [] });
    expect(none.problem).toBe("Open notepad.exe first, then run this macro.");
  });

  it("asks for blanks and keeps password-like names secret", () => {
    const withBlanks: Macro = {
      ...PHONE_MACRO,
      id: "blanks",
      steps: [{ kind: "fill", target: { role: "textbox", name: "Password" }, text: "{{password}}" }],
    };
    const plan = planMacroRun(withBlanks, CONTEXT);
    expect(plan.blanks).toEqual(["password"]);
    expect(plan.needsPrompt).toBe(true);
    expect(missingBlanks(plan.blanks, {})).toEqual(["password"]);
    expect(missingBlanks(plan.blanks, { password: "secret" })).toEqual([]);
    expect(isPasswordLikeName("password")).toBe(true);
    expect(isPasswordLikeName("user_password")).toBe(true);
    expect(isPasswordLikeName("apiKey")).toBe(true);
    expect(isPasswordLikeName("pin")).toBe(true);
    expect(isPasswordLikeName("login_code")).toBe(true);
    expect(isPasswordLikeName("name")).toBe(false);
    expect(isPasswordLikeName("shipping_address")).toBe(false);
    expect(isPasswordLikeName("passenger")).toBe(false);
    expect(isPasswordLikeName("password2")).toBe(true);
    expect(isPasswordLikeName("city")).toBe(false);
  });

  it("names blanks and the place of a run in words", () => {
    expect(blankLabel("text_input")).toBe("Text input");
    expect(blankLabel("name")).toBe("Name");
    const slot = { id: "browser", kind: "browser" } as const;
    const candidates = [{ device: "browser-1", label: "shop.example" }, { device: "new", label: "Empty browser" }];
    const plan = { slots: [{ slot, candidates, choice: { slot: "browser", device: "browser-1" }, needsChoice: false }], blanks: [], needsPrompt: false };
    expect(chosenPlaces(plan)).toBe("shop.example");
    expect(chosenPlaces({ ...plan, slots: [{ slot, candidates, needsChoice: true }] })).toBe("");
  });

  it("returns a plain error when a needed choice is missing", () => {
    const plan = planMacroRun(PHONE_MACRO, { ...CONTEXT, selectedTarget: undefined, selectedDeviceKey: undefined });
    expect(resolveRunChoices(plan, {})).toEqual({ ok: false, error: "Choose a phone for phone." });
  });
});

describe("run progress text", () => {
  const run = (patch: Partial<MacroRunProgress>): MacroRunProgress => ({
    runId: "run-1",
    macroId: PHONE_MACRO.id,
    macroName: PHONE_MACRO.name,
    startedBy: "user",
    devices: [],
    step: 1,
    totalSteps: 2,
    state: "running",
    ...patch,
  });

  it("names the step while running", () => {
    expect(runProgressLine(run({ step: 1 }), PHONE_MACRO)).toBe('Step 1 of 2: Tap "Search"');
    expect(runProgressLine(run({ step: 2 }), PHONE_MACRO)).toBe("Step 2 of 2: Wait 0.5 s");
    expect(runProgressLine(run({ step: 1 }), undefined)).toBe("Step 1 of 2");
    expect(runProgressPercent(run({ step: 1 }))).toBe(50);
  });

  it("says done, stopped or which step failed and why", () => {
    expect(runProgressLine(run({ state: "done", step: 2 }), PHONE_MACRO)).toBe("Done.");
    expect(runProgressPercent(run({ state: "done", step: 2 }))).toBe(100);
    expect(runProgressLine(run({ state: "stopped", step: 2 }), PHONE_MACRO)).toBe("Stopped.");
    expect(runProgressLine(run({ state: "failed", step: 2, error: "It took too long." }), PHONE_MACRO)).toBe(
      "Step 2 of 2 failed: Wait 0.5 s. It took too long.",
    );
    expect(runProgressLine(run({ state: "failed", step: 1, error: "" }), PHONE_MACRO)).toBe(
      'Step 1 of 2 failed: Tap "Search". It stopped without a reason.',
    );
    expect(failedStepIndex(run({ state: "failed", step: 1 }), PHONE_MACRO)).toBe(0);
    expect(failedStepIndex(run({ state: "failed", step: 9 }), PHONE_MACRO)).toBeUndefined();
    expect(failedStepIndex(run({ state: "done", step: 1 }), PHONE_MACRO)).toBeUndefined();
  });

  it("uses Click and page words for browsers and programs, and seconds for waits in the panel", () => {
    expect(panelStepInstruction({ kind: "tap", target: { role: "link", name: "Deals" } }, "phone")).toBe(
      'Tap "Deals".',
    );
    expect(panelStepInstruction({ kind: "tap", target: { role: "link", name: "Deals" } }, "browser")).toBe(
      'Click "Deals".',
    );
    expect(panelStepInstruction({ kind: "tap", target: { role: "button", name: "Save" } }, "desktop")).toBe(
      'Click "Save".',
    );
    expect(panelStepInstruction({ kind: "tap", position: { x: 0.5, y: 0.5 } }, "browser")).toBe(
      "Click the page at 50% from the left and 50% from the top.",
    );
    expect(panelStepInstruction({ kind: "checkpoint", text: "Done" }, "browser")).toBe(
      'Check: the page shows "Done".',
    );
    expect(panelStepInstruction({ kind: "assert", text: "Saved" }, "desktop")).toBe(
      'Check that the program shows "Saved".',
    );
    expect(panelStepInstruction({ kind: "wait", ms: 500 }, "phone")).toBe("Wait 0.5 s.");
    expect(panelStepInstruction({ kind: "wait", ms: 1000 }, "browser")).toBe("Wait 1 s.");
    expect(waitWords(250)).toBe("0.25 s");
    const browserMacro: Macro = {
      ...WEB_MACRO,
      steps: [{ kind: "tap", target: { role: "link", name: "Deals" } }],
    };
    expect(runProgressLine(run({ step: 1, totalSteps: 1 }), browserMacro)).toBe('Step 1 of 1: Click "Deals"');
  });

  it("splits blanks for chips, so braces are never shown", () => {
    expect(splitBlanks('Write "{{password}}" into "Password".')).toEqual([
      { kind: "text", text: "Write " },
      { kind: "blank", name: "password" },
      { kind: "text", text: ' into "Password".' },
    ]);
    expect(splitBlanks('Check that the page shows "{{text}}".')).toEqual([
      { kind: "text", text: "Check that the page shows " },
      { kind: "blank", name: "text" },
      { kind: "text", text: "." },
    ]);
    expect(splitBlanks('Write "Hello {{name}}" into "Field".')).toEqual([
      { kind: "text", text: 'Write "Hello ' },
      { kind: "blank", name: "name" },
      { kind: "text", text: '" into "Field".' },
    ]);
    expect(splitBlanks("Type: {{ first }} and {{second}}")).toEqual([
      { kind: "text", text: "Type: " },
      { kind: "blank", name: "first" },
      { kind: "text", text: " and " },
      { kind: "blank", name: "second" },
    ]);
    expect(splitBlanks("Open the shop.")).toEqual([{ kind: "text", text: "Open the shop." }]);
  });

  it("writes schedules in plain words for phones, browsers and closed browsers", () => {
    const phoneName = (serial: string): string => (serial === "PIXEL7PRO" ? "Pixel 7 Pro" : serial);
    const phoneSchedule: Schedule = { ...DAILY, serials: ["PIXEL7PRO"] };
    expect(scheduleLine(phoneSchedule, PHONE_MACRO, phoneName)).toBe("Daily at 07:30 on Pixel 7 Pro");
    expect(scheduleUnavailable(phoneSchedule, PHONE_MACRO)).toBe(false);
    const browserSchedule: Schedule = {
      id: "33333333-3333-4333-8333-333333333333",
      macroId: "web-one",
      mode: "daily",
      time: "09:00",
      serials: [],
      devices: [{ slot: "shop", device: "saved:work" }],
      enabled: true,
    };
    expect(scheduleDeviceLine(browserSchedule, WEB_MACRO, phoneName)).toBe("Saved session: work");
    expect(scheduleLine(browserSchedule, WEB_MACRO, phoneName)).toBe("Daily at 09:00 on Saved session: work");
    expect(scheduleUnavailable(browserSchedule, WEB_MACRO)).toBe(false);
    expect(
      scheduleLine({ ...browserSchedule, devices: [{ slot: "shop", device: "new" }] }, WEB_MACRO, phoneName),
    ).toBe("Daily at 09:00 on Empty browser");
    expect(
      scheduleUnavailable({ ...browserSchedule, devices: [{ slot: "shop", device: "new" }] }, WEB_MACRO),
    ).toBe(false);
    const closedBrowser: Schedule = { ...browserSchedule, devices: [{ slot: "shop", device: "browser-1" }] };
    expect(scheduleLine(closedBrowser, WEB_MACRO, phoneName)).toBe("Daily at 09:00 on A browser that was closed");
    expect(scheduleUnavailable(closedBrowser, WEB_MACRO)).toBe(true);
    const closedProgram: Schedule = { ...browserSchedule, devices: [{ slot: "notes", device: "app-1" }] };
    expect(scheduleLine(closedProgram, DESKTOP_MACRO, phoneName)).toBe("Daily at 09:00 on A program that was closed");
    expect(scheduleUnavailable(closedProgram, DESKTOP_MACRO)).toBe(true);
    expect(scheduleUnavailableTitle(closedBrowser, WEB_MACRO)).toBe(
      "This browser was closed. It can't be switched on again.",
    );
    expect(scheduleUnavailableTitle(closedProgram, DESKTOP_MACRO)).toBe(
      "This program was closed. It can't be switched on again.",
    );
  });

  it("preselects a schedule slot only when it has one choice", () => {
    expect(defaultScheduleSelection([{ value: "new" }])).toEqual(["new"]);
    expect(defaultScheduleSelection([{ value: "new" }, { value: "saved:work" }])).toEqual([]);
    expect(defaultScheduleSelection([])).toEqual([]);
  });

  it("builds phone ticks as serials and every device choice for several devices", () => {
    const phoneInputs = scheduleInputsFor(PHONE_MACRO, { phone: ["PIXEL7PRO", "PIXEL8"] }, { mode: "daily", time: "08:15" });
    expect(phoneInputs).toEqual([
      { macroId: "phone-one", mode: "daily", time: "08:15", serials: ["PIXEL7PRO", "PIXEL8"] },
    ]);
    expect(scheduleInputsFor(PHONE_MACRO, { phone: [] }, { mode: "daily", time: "08:15" })).toEqual([]);
    const browserInputs = scheduleInputsFor(
      WEB_MACRO,
      { shop: ["saved:work", "new"] },
      { mode: "interval", everyMinutes: 30 },
    );
    expect(browserInputs).toEqual([
      {
        macroId: "web-one",
        mode: "interval",
        everyMinutes: 30,
        serials: [],
        devices: [{ slot: "shop", device: "saved:work" }],
      },
      {
        macroId: "web-one",
        mode: "interval",
        everyMinutes: 30,
        serials: [],
        devices: [{ slot: "shop", device: "new" }],
      },
    ]);
    const multiInputs = scheduleInputsFor(
      DESKTOP_MACRO,
      { notes: ["app-1"], phone: ["PIXEL7PRO"] },
      { mode: "daily", time: "10:00" },
    );
    expect(multiInputs).toEqual([
      {
        macroId: "desk-one",
        mode: "daily",
        time: "10:00",
        serials: [],
        devices: [
          { slot: "notes", device: "app-1" },
          { slot: "phone", device: "PIXEL7PRO" },
        ],
      },
    ]);
  });

  it("reports the first schema problem in plain words", () => {
    const bad: Macro = {
      ...PHONE_MACRO,
      id: "bad",
      steps: [{ kind: "select", target: { role: "combobox", name: "List" }, option: "One" }],
    };
    expect(macroSchemaProblem(bad)).toContain("Phones have no select step");
    expect(macroSchemaProblem(PHONE_MACRO)).toBeUndefined();
  });
});
