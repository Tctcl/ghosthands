// Made-up usage data for the demo server. Fixed seed, so the same data comes out every time.
// Every report is checked with parseUsageReport, and the demo sends it through the store's
// normal acceptReport, so nothing here bypasses the real rules.
import { ACTION_PERMISSIONS } from "../../src/shared/actions/registry.js";
import {
  ACTION_IDS,
  ADB_SOURCES,
  AGENT_PROGRAMS,
  COUNT_RANGES,
  FAILURE_AREAS,
  FAILURE_CODES,
  FEATURES,
  FIRST_PICTURE_RANGES,
  PHONE_CAPABILITIES,
  PHONES_AT_ONCE_RANGES,
  RECONNECT_RANGES,
  RUN_LENGTH_RANGES,
  SETUP_TIME_RANGES,
  TIME_SINCE_INSTALL_RANGES,
  UPDATE_RESULTS,
  parseUsageReport,
  type UsagePhone,
  type UsageProblems,
  type UsageReport,
  type UsageTimelineEvent,
} from "../../src/shared/usage/index.js";

export const DEMO_SEED = 20261223;
export const DEMO_RUN_COUNT = 500;
/** Runs start within this many days before now. */
export const DEMO_DAYS = 56;

const OPEN_RUN_COUNT = 8;
const CUT_OFF_RUN_INDEX = 20;
const MINUTE_MS = 60 * 1000;
const PART_MS = 5 * MINUTE_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** One report as the app would send it, with the time the server receives it. */
export interface DemoDelivery {
  readonly report: UsageReport;
  readonly receivedAt: number;
}

type Rand = () => number;
type Weighted<T> = readonly (readonly [T, number])[];
type CountRange = (typeof COUNT_RANGES)[number];
type RunLengthRange = (typeof RUN_LENGTH_RANGES)[number];
type PhonesAtOnce = (typeof PHONES_AT_ONCE_RANGES)[number];
type FailureCode = (typeof FAILURE_CODES)[number];
type FailureArea = (typeof FAILURE_AREAS)[number];

/** Small seeded generator (mulberry32). The same seed gives the same numbers. */
function seededRandom(seed: number): Rand {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rand: Rand, items: readonly T[]): T {
  const item = items[Math.floor(rand() * items.length)];
  if (item === undefined) throw new Error("The demo has nothing to pick from.");
  return item;
}

function weighted<const T>(rand: Rand, table: Weighted<T>): T {
  const total = table.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = rand() * total;
  for (const [value, weight] of table) {
    roll -= weight;
    if (roll < 0) return value;
  }
  const last = table[table.length - 1];
  if (last === undefined) throw new Error("The demo has an empty table.");
  return last[0];
}

/** A whole number from min to max, both included. */
function between(rand: Rand, min: number, max: number): number {
  return min + Math.floor(rand() * (max - min + 1));
}

function runCodeFrom(rand: Rand): string {
  let code = "";
  for (let index = 0; index < 4; index += 1) code += between(rand, 0, 0xffffffff).toString(16).padStart(8, "0");
  return code;
}

const DEMO_PHONES: readonly { readonly model: string; readonly android: string; readonly failRate: number }[] = [
  { model: "Pixel 8", android: "14", failRate: 0.06 },
  { model: "Pixel 7a", android: "14", failRate: 0.08 },
  { model: "Pixel 6", android: "13", failRate: 0.12 },
  { model: "Pixel 4a", android: "12", failRate: 0.3 },
  { model: "SM-S911B", android: "14", failRate: 0.07 },
  { model: "SM-A546B", android: "13", failRate: 0.16 },
  { model: "SM-G991B", android: "13", failRate: 0.1 },
  { model: "moto g84 5G", android: "14", failRate: 0.14 },
  { model: "CPH2581", android: "13", failRate: 0.18 },
  { model: "2201123G", android: "12", failRate: 0.35 },
  { model: "Xiaomi 13", android: "14", failRate: 0.09 },
  { model: "Nothing Phone (2a)", android: "14", failRate: 0.11 },
];

const FAILURE_AREA_BY_CODE: Readonly<Record<FailureCode, FailureArea>> = {
  "adb-missing": "connect",
  "phone-unauthorized": "connect",
  "phone-offline": "connect",
  "pairing-failed": "connect",
  "connect-failed": "connect",
  "screen-server-failed": "screen",
  "no-picture": "screen",
  "video-decoder-failed": "screen",
  "camera-refused": "camera",
  "camera-failed": "camera",
  "virtual-camera-failed": "camera",
  "sound-failed": "audio",
  "file-failed": "files",
  "action-failed": "agents",
  "permission-denied": "agents",
  timeout: "agents",
  "update-failed": "update",
  other: "other",
};

const SCREEN_FAILURES: readonly FailureCode[] = [
  "no-picture",
  "screen-server-failed",
  "connect-failed",
  "camera-refused",
  "sound-failed",
  "file-failed",
  "timeout",
  "other",
];

function runLengthRange(durationMs: number): RunLengthRange {
  const minutes = durationMs / MINUTE_MS;
  if (minutes < 1) return "lt-1m";
  if (minutes < 5) return "1-5m";
  if (minutes < 15) return "5-15m";
  if (minutes < 60) return "15-60m";
  if (minutes < 240) return "1-4h";
  return "gt-4h";
}

function phonesAtOnce(count: number): PhonesAtOnce {
  if (count === 0) return "0";
  if (count === 1) return "1";
  if (count <= 3) return "2-3";
  return "4-9";
}

function countRange(rand: Rand): CountRange {
  return weighted(rand, [
    ["0", 2],
    ["1-5", 5],
    ["6-20", 4],
    ["21-100", 2],
    ["gt-100", 1],
  ]);
}

const DEMO_ACTIONS = ["list_devices", "screenshot", "tap", "tap_element", "swipe", "type_text", "launch_app", "wait_for_element", "press_key"].filter((action) =>
  ACTION_IDS.includes(action),
);

type CapabilityResult = UsagePhone["capabilities"]["screen"];

function capabilityResult(rand: Rand, failRate: number): CapabilityResult {
  const roll = rand();
  if (roll < 0.25) return { status: "not-tried" };
  if (roll < 0.25 + failRate) return { status: "failed", failure: pick(rand, SCREEN_FAILURES) };
  return { status: "worked" };
}

function makePhones(rand: Rand, count: number): UsagePhone[] {
  const phones: UsagePhone[] = [];
  for (let number = 1; number <= count; number += 1) {
    const device = pick(rand, DEMO_PHONES);
    const rate = device.failRate;
    const capabilities: UsagePhone["capabilities"] = {
      screen: capabilityResult(rand, rate),
      files: capabilityResult(rand, rate),
      camera: capabilityResult(rand, rate),
      "dual-camera": capabilityResult(rand, rate),
      "extra-screen": capabilityResult(rand, rate),
      sound: capabilityResult(rand, rate),
    };
    phones.push({
      phone: number,
      model: device.model,
      android: device.android,
      connection: weighted(rand, [
        ["usb", 70],
        ["wifi", 25],
        ["emulator", 5],
      ]),
      capabilities,
    });
  }
  return phones;
}

type EventDraft = UsageTimelineEvent extends infer E ? (E extends unknown ? Omit<E, "t" | "n"> : never) : never;

/** One thing a person or an agent does, as the events it leaves behind. */
function activity(rand: Rand, phoneCount: number): EventDraft[] {
  const phone = between(rand, 1, Math.max(1, phoneCount));
  const failed = rand() < 0.12;
  const options: readonly (readonly [() => EventDraft[], number])[] = [
    [() => [{ kind: "agent_action", action: pick(rand, DEMO_ACTIONS), outcome: failed ? "failed" : "worked" }], 50],
    [() => [{ kind: "page_opened", page: "device" }, { kind: "page_opened", page: "canvas" }], 10],
    [
      () => [
        { kind: "button", control: "camera-start" },
        failed ? { kind: "feature_failed", feature: "camera", code: "camera-refused" } : { kind: "feature_worked", feature: "camera" },
        ...(failed ? [] : [{ kind: "button", control: "camera-stop" } as const]),
      ],
      7,
    ],
    [
      () => [
        { kind: "button", control: "file-copy" },
        failed ? { kind: "feature_failed", feature: "file-copy", code: "file-failed" } : { kind: "feature_worked", feature: "file-copy" },
      ],
      7,
    ],
    [
      () => [
        { kind: "page_opened", page: "macros" },
        { kind: "feature_worked", feature: "macros" },
        { kind: "page_opened", page: "canvas" },
      ],
      7,
    ],
    [
      () => [
        { kind: "phone_lost", phone },
        { kind: "phone_connected", phone, connection: "wifi" },
        { kind: "screen_started", phone },
        { kind: "screen_first_picture", phone },
      ],
      5,
    ],
    [() => [{ kind: "permission_answered", answer: failed ? "denied" : "allowed", permission: pick(rand, ACTION_PERMISSIONS) }], 8],
    [() => [{ kind: "button", control: "pause-all" }, { kind: "pause", paused: true }, { kind: "button", control: "resume-all" }, { kind: "pause", paused: false }], 3],
    [() => [{ kind: "page_opened", page: "settings" }, { kind: "button", control: "theme" }, { kind: "page_opened", page: "canvas" }], 3],
  ];
  return weighted(rand, options)();
}

/** The timeline of one run: connect, start the screens, do things, stop. Whole seconds since the app opened. */
function makeTimeline(rand: Rand, durationSeconds: number, phoneCount: number, clean: boolean): UsageTimelineEvent[] {
  const opening: EventDraft[] = [{ kind: "page_opened", page: "canvas" }];
  for (let phone = 1; phone <= phoneCount; phone += 1) {
    opening.push({ kind: "phone_connected", phone, connection: rand() < 0.7 ? "usb" : "wifi" });
    opening.push({ kind: "button", control: "screen-start" }, { kind: "screen_started", phone });
    opening.push(rand() < 0.93 ? { kind: "screen_first_picture", phone } : { kind: "screen_failed", phone, code: "no-picture" });
  }
  if (phoneCount === 0) opening.push({ kind: "button", control: "connect-open" }, { kind: "problem", code: "pairing-failed" });
  else if (rand() < 0.6) opening.push({ kind: "agent_connected", program: pick(rand, AGENT_PROGRAMS) });

  const events: UsageTimelineEvent[] = [];
  let t = 0;
  const add = (drafts: readonly EventDraft[], pause: number): void => {
    for (const draft of drafts) {
      if (t >= durationSeconds) return;
      events.push({ ...draft, n: events.length, t });
      t += between(rand, 1, 4);
    }
    t += pause;
  };
  add(opening, 5);
  while (phoneCount > 0 && t < durationSeconds) add(activity(rand, phoneCount), between(rand, 3, 40));
  if (clean) events.push({ kind: "quit", n: events.length, t: durationSeconds });
  return events;
}

function problemsFor(rand: Rand, phones: readonly UsagePhone[], setup: UsageProblems["setup"]): UsageProblems {
  const codes = new Set<FailureCode>();
  for (const phone of phones) {
    for (const capability of PHONE_CAPABILITIES) {
      const result = phone.capabilities[capability];
      if (result.status === "failed" && result.failure !== undefined) codes.add(result.failure);
    }
  }
  if (rand() < 0.2) codes.add(pick(rand, FAILURE_CODES));
  const failures = [...codes].map((code) => ({
    code,
    area: FAILURE_AREA_BY_CODE[code],
    count: weighted(rand, [
      ["1", 6],
      ["2-5", 3],
      ["6-20", 1],
    ] as const),
  }));
  return {
    failures,
    update_result: pick(rand, UPDATE_RESULTS),
    ...(setup === undefined ? {} : { setup }),
  };
}

function setupFor(rand: Rand, phoneCount: number): UsageProblems["setup"] {
  const lastStep = weighted(rand, [
    ["welcome", 5],
    ["adb", 8],
    ["phone", 12],
    ["media", 5],
    ["agents", 5],
    ["done", 55],
    ["skipped", 10],
  ]);
  return {
    last_step: lastStep,
    first_phone_connected: phoneCount > 0 && (lastStep === "done" || lastStep === "agents" || lastStep === "media"),
    time_taken: pick(rand, SETUP_TIME_RANGES),
    adb_source: pick(rand, ADB_SOURCES),
  };
}

function featuresFor(rand: Rand, durationSeconds: number): UsageReport["features"] {
  const items = FEATURES.map((feature) => {
    const opened = rand() < 0.45;
    const worked = opened && rand() < 0.85;
    return { feature, opened, worked, failed: opened && !worked };
  });
  return {
    items,
    time_to_first_picture: pick(rand, FIRST_PICTURE_RANGES),
    reconnects: pick(rand, RECONNECT_RANGES),
    totals: {
      screen_minutes: Math.floor(Math.min(durationSeconds / 60, 600)),
      people_taps: between(rand, 0, 400),
      agent_taps: between(rand, 0, 900),
      macros_run: between(rand, 0, 4),
      files_copied: between(rand, 0, 6),
    },
  };
}

function agentsFor(rand: Rand): UsageReport["agents"] {
  const programs = new Set([pick(rand, AGENT_PROGRAMS)]);
  if (rand() < 0.3) programs.add(pick(rand, AGENT_PROGRAMS));
  const actions = new Map<string, { action: string; worked: CountRange; failed: CountRange }>();
  for (let index = 0; index < between(rand, 3, 6); index += 1) {
    const action = pick(rand, DEMO_ACTIONS);
    actions.set(action, { action, worked: countRange(rand), failed: rand() < 0.75 ? "0" : "1-5" });
  }
  return {
    programs: [...programs],
    actions: [...actions.values()],
    permissions: { allowed: between(rand, 0, 60), denied: between(rand, 0, 8), unanswered: between(rand, 0, 8) },
  };
}

interface RunPlan {
  readonly index: number;
  readonly code: string;
  readonly startMs: number;
  readonly durationMs: number;
  readonly open: boolean;
  readonly clean: boolean;
  readonly level: "all" | "basics" | "custom";
  readonly late: boolean;
}

function planRun(rand: Rand, index: number, nowMs: number): RunPlan {
  const code = runCodeFrom(rand);
  if (index < OPEN_RUN_COUNT) {
    // Still running: the last part was sent a few minutes ago.
    const startMs = nowMs - (15 + rand() * 45) * MINUTE_MS;
    return { index, code, startMs, durationMs: nowMs - 4 * MINUTE_MS - startMs, open: true, clean: false, level: "all", late: false };
  }
  if (index === CUT_OFF_RUN_INDEX) {
    return { index, code, startMs: nowMs - 19 * DAY_MS, durationMs: 11 * PART_MS, open: false, clean: false, level: "all", late: false };
  }
  const startMs = nowMs - rand() * DEMO_DAYS * DAY_MS;
  const lengthRoll = rand();
  const durationMs =
    lengthRoll < 0.55
      ? (1 + rand() * 14) * MINUTE_MS
      : lengthRoll < 0.85
        ? (15 + rand() * 45) * MINUTE_MS
        : lengthRoll < 0.97
          ? (60 + rand() * 180) * MINUTE_MS
          : (240 + rand() * 60) * MINUTE_MS;
  return {
    index,
    code,
    startMs: Math.floor(startMs / MINUTE_MS) * MINUTE_MS,
    durationMs: Math.floor(durationMs / MINUTE_MS) * MINUTE_MS,
    open: false,
    clean: rand() < 0.75,
    level: weighted<"all" | "basics" | "custom">(rand, [
      ["all", 55],
      ["basics", 30],
      ["custom", 15],
    ]),
    late: rand() < 0.05,
  };
}

function basicsFor(rand: Rand, plan: RunPlan, nowMs: number, phoneCount: number, crashed: boolean): UsageReport["basics"] {
  const recent = plan.startMs > nowMs - 14 * DAY_MS;
  const opened = rand();
  return {
    app_version: recent
      ? weighted(rand, [
          ["0.1.0-alpha.2", 70],
          ["0.1.0-beta.1", 30],
        ])
      : weighted(rand, [
          ["0.1.0-alpha.1", 60],
          ["0.1.0-alpha.2", 40],
        ]),
    os: weighted(rand, [
      ["windows-11", 60],
      ["windows-10", 25],
      ["linux", 15],
    ]),
    language: weighted(rand, [
      ["en", 55],
      ["de", 20],
      ["fr", 5],
      ["es", 5],
      ["ja", 3],
      ["other", 12],
    ]),
    install_type: weighted(rand, [
      ["installer", 65],
      ["zip", 15],
      ["appimage", 6],
      ["deb", 5],
      ["rpm", 3],
      ["dev", 6],
    ]),
    first_open_today: opened < 0.6,
    first_open_week: opened < 0.3,
    first_open_month: opened < 0.12,
    time_since_install: pick(rand, TIME_SINCE_INSTALL_RANGES),
    run_length: runLengthRange(plan.durationMs),
    phones_at_once: phonesAtOnce(phoneCount),
    last_run_crashed: crashed,
  };
}

function reportsFor(rand: Rand, plan: RunPlan, nowMs: number): DemoDelivery[] {
  const durationSeconds = Math.round(plan.durationMs / 1000);
  const partCount = Math.max(1, Math.ceil(plan.durationMs / PART_MS));
  const phoneCount = weighted(rand, [
    [0, 10],
    [1, 50],
    [2, 25],
    [3, 10],
    [4, 5],
  ]);
  const phones = makePhones(rand, phoneCount);
  const crashed = !plan.clean && rand() < 0.3;
  const basics = basicsFor(rand, plan, nowMs, phoneCount, crashed);
  const setup = rand() < 0.4 ? undefined : setupFor(rand, phoneCount);
  const timeline = plan.level === "all" ? makeTimeline(rand, durationSeconds, phoneCount, plan.clean && !plan.open) : undefined;
  const features = plan.level === "basics" ? undefined : featuresFor(rand, durationSeconds);
  const agents = plan.level === "basics" ? undefined : agentsFor(rand);
  const problems = plan.level === "custom" ? undefined : problemsFor(rand, phones, setup);
  const sharedPhones = plan.level === "custom" ? undefined : phones;

  const deliveries: DemoDelivery[] = [];
  for (let part = 0; part < partCount; part += 1) {
    const isLast = part === partCount - 1;
    const sentAt = plan.startMs + Math.min((part + 1) * PART_MS, plan.durationMs) + between(rand, 0, 40) * 1000;
    const late = isLast && plan.late && !plan.open;
    const arrival = late ? sentAt + between(rand, 1, 3) * DAY_MS : sentAt;
    const receivedAt = Math.min(arrival, nowMs - MINUTE_MS);
    const partEvents = timeline?.filter((event) => Math.min(partCount - 1, Math.floor(event.t / 300)) === part);
    const report: UsageReport = {
      format: 1,
      run: plan.code,
      part,
      final: isLast && plan.clean && !plan.open,
      late,
      basics,
      ...(sharedPhones === undefined ? {} : { phones: sharedPhones }),
      ...(problems === undefined ? {} : { problems }),
      ...(features === undefined ? {} : { features }),
      ...(agents === undefined ? {} : { agents }),
      ...(partEvents === undefined ? {} : { timeline: partEvents }),
    };
    deliveries.push({ report, receivedAt });
  }
  return deliveries;
}

/** The cut-off run: 11 parts of 2000 events each, which goes past the 20000 event limit. */
function cutOffDeliveries(rand: Rand, plan: RunPlan, nowMs: number): DemoDelivery[] {
  const phones = makePhones(rand, 2);
  const deliveries: DemoDelivery[] = [];
  for (let part = 0; part < 11; part += 1) {
    const events: UsageTimelineEvent[] = [];
    for (let index = 0; index < 2000; index += 1) {
      events.push({
        kind: "button",
        control: "screen-start",
        n: part * 2000 + index,
        t: part * 300 + Math.floor((index * 300) / 2000),
      });
    }
    const report: UsageReport = {
      format: 1,
      run: plan.code,
      part,
      final: false,
      late: false,
      basics: {
        app_version: "0.1.0-alpha.2",
        os: "windows-11",
        language: "en",
        install_type: "installer",
        first_open_today: false,
        first_open_week: false,
        first_open_month: true,
        time_since_install: "5-12-weeks",
        run_length: "gt-4h",
        phones_at_once: "2-3",
        last_run_crashed: false,
      },
      phones,
      problems: { failures: [] },
      timeline: events,
    };
    deliveries.push({ report, receivedAt: Math.min(plan.startMs + (part + 1) * PART_MS, nowMs - MINUTE_MS) });
  }
  return deliveries;
}

/**
 * All demo deliveries in the order the server would receive them. Includes runs in many parts,
 * open runs, late parts, parts that arrive out of order, repeated parts and runs without a clean quit.
 */
export function makeDemoDeliveries(nowMs: number): DemoDelivery[] {
  const rand = seededRandom(DEMO_SEED);
  const deliveries: DemoDelivery[] = [];
  for (let index = 0; index < DEMO_RUN_COUNT; index += 1) {
    const plan = planRun(rand, index, nowMs);
    const runDeliveries =
      index === CUT_OFF_RUN_INDEX ? cutOffDeliveries(rand, plan, nowMs) : reportsFor(rand, plan, nowMs);
    const second = runDeliveries[1];
    const third = runDeliveries[2];
    if (second !== undefined && third !== undefined && rand() < 0.1) {
      // Out of order: the second part arrives after the third.
      runDeliveries[1] = { report: second.report, receivedAt: third.receivedAt + 30 * 1000 };
    }
    const first = runDeliveries[0];
    if (first !== undefined && rand() < 0.03) {
      runDeliveries.push({ report: first.report, receivedAt: first.receivedAt + 15 * 1000 });
    }
    deliveries.push(...runDeliveries);
  }
  const checked = deliveries.map((delivery) => {
    const parsed = parseUsageReport(JSON.parse(JSON.stringify(delivery.report)) as unknown);
    if (!parsed.ok) throw new Error(`A demo report is not valid: ${parsed.error}`);
    return { report: parsed.report, receivedAt: delivery.receivedAt };
  });
  return checked.toSorted((a, b) => a.receivedAt - b.receivedAt);
}
