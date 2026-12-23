import { ACTION_PERMISSIONS } from "../../shared/actions/registry.js";
import {
  MAX_PHONES,
  MAX_TIMELINE_EVENTS_PER_PART,
  MAX_TIMELINE_EVENTS_PER_RUN,
  MAX_TIMELINE_SECONDS,
  MAX_TIMELINE_SEQUENCE,
  actionIdSchema,
  type UsageAgents,
  type UsageBasics,
  type UsageCategory,
  type UsageCategorySwitches,
  type UsageFeatures,
  type UsagePhone,
  type UsageProblems,
  type UsageReport,
  type UsageTimelineEvent,
  type UsageUiEvent,
} from "../../shared/usage/index.js";
import {
  countRange,
  firstPictureRange,
  nonzeroCountRange,
  phonesAtOnceRange,
  reconnectRange,
  runLengthRange,
  setupTimeRange,
  timeSinceInstallRange,
} from "./buckets.js";
import type { OpenFlags } from "./dates.js";
import { cleanPhoneModel, type AgentProgram, type FailureCode, type UsageOs, type AppLanguage, type InstallType } from "./mapping.js";

export type UsageConnection = "usb" | "wifi" | "emulator";
export type UsageActor = "you" | "agent" | "script";
export type UsageCapabilityName = keyof UsagePhone["capabilities"];
export type UsageCapabilityState = UsagePhone["capabilities"][UsageCapabilityName];
type FeatureName = NonNullable<UsageFeatures["items"]>[number]["feature"];
type FailureArea = NonNullable<UsageProblems["failures"]>[number]["area"];
type UpdateResult = NonNullable<UsageProblems["update_result"]>;
type SetupStep = NonNullable<UsageProblems["setup"]>["last_step"];
type AdbSource = NonNullable<UsageProblems["setup"]>["adb_source"];
type TimelineDraft = UsageTimelineEvent extends infer E ? (E extends unknown ? Omit<E, "t" | "n"> : never) : never;

/** The facts that only come from the app's environment. Undefined values leave basics out. */
export interface UsageEnvironment {
  readonly appVersion: string;
  readonly os: UsageOs | undefined;
  readonly language: AppLanguage;
  readonly installType: InstallType | undefined;
}

export interface SeenDevice {
  readonly serial: string;
  readonly state: string;
  readonly model?: string | undefined;
  readonly connection: UsageConnection;
  /** Android version, once it is known. Phones without one are left out of the report. */
  readonly android?: string | undefined;
}

export interface RecorderOptions {
  readonly runCode: string;
  readonly switches: UsageCategorySwitches;
  readonly now: () => number;
  /** When the app started, for the seconds on each timeline event. */
  readonly appStartedAt: number;
  readonly runStartedAt: number;
  readonly environment: UsageEnvironment;
  readonly flags: OpenFlags;
  readonly lastRunCrashed: boolean;
  readonly adbSource: AdbSource;
}

interface PhoneRecord {
  readonly number: number;
  connects: number;
  connected: boolean;
  model?: string | undefined;
  android?: string | undefined;
  connection?: UsageConnection | undefined;
  capabilities: UsagePhone["capabilities"];
}

interface SetupState {
  readonly startedAt: number;
  finishedAt?: number;
  lastStep: SetupStep;
  helpShown: boolean;
  firstPhoneConnected: boolean;
}

interface FeatureFlags {
  opened: boolean;
  worked: boolean;
  failed: boolean;
}

const FEATURE_BY_BUTTON: Partial<Record<string, FeatureName>> = {
  "camera-start": "camera",
  "virtual-camera-add": "virtual-camera",
  "macro-run": "macros",
  "file-copy": "file-copy",
  "grid-open": "grid",
  "extra-screen-start": "extra-screens",
  "rescue-open": "rescue",
  "games-open": "games",
};

const SETUP_DONE_STEPS: readonly SetupStep[] = ["done", "skipped"];

function freshCapabilities(): UsagePhone["capabilities"] {
  return {
    screen: { status: "not-tried" },
    files: { status: "not-tried" },
    camera: { status: "not-tried" },
    "dual-camera": { status: "not-tried" },
    "virtual-camera": { status: "not-tried" },
    "extra-screen": { status: "not-tried" },
    sound: { status: "not-tried" },
  };
}

/**
 * Keeps the state of the current run and its timeline. Every write checks its category first, so a category
 * that is off is never recorded. Phone serials stay in memory only and never reach a report.
 */
export class UsageRecorder {
  private readonly runCode: string;
  private part = 0;
  private switches: UsageCategorySwitches;
  private readonly phones = new Map<string, PhoneRecord>();
  private nextPhone = 1;
  private maxAtOnce = 0;
  private setup: SetupState | undefined;
  private lastUpdate: UpdateResult | undefined;
  private readonly failures = new Map<string, { code: FailureCode; area: FailureArea; count: number }>();
  private readonly features = new Map<FeatureName, FeatureFlags>();
  private firstPictureMs: number | undefined;
  private screenMs = 0;
  private readonly openScreens = new Map<string, number>();
  /** Screens that started and still wait for their first picture. */
  private readonly awaitingPicture = new Set<string>();
  private reconnects = 0;
  private peopleTaps = 0;
  private agentTaps = 0;
  private macrosRun = 0;
  private filesCopiedCount = 0;
  private readonly programs = new Set<AgentProgram>();
  private readonly actions = new Map<string, { worked: number; failed: number }>();
  private readonly permissions = { allowed: 0, denied: 0, unanswered: 0 };
  private timeline: UsageTimelineEvent[] = [];
  private nextN = 0;
  private recorded = 0;
  private crashed: boolean;

  constructor(private readonly options: RecorderOptions) {
    this.runCode = options.runCode;
    this.switches = { ...options.switches };
    this.crashed = options.lastRunCrashed;
  }

  get run(): string {
    return this.runCode;
  }

  /** The end of a clean quit. */
  quit(): void {
    this.push({ kind: "quit" });
  }

  /** Screens on right now. A new run that replaces this one keeps counting them. */
  get screensOn(): readonly string[] {
    return [...this.openScreens.keys()];
  }

  /** A screen that was already on when this run began. */
  screenAlreadyOn(serial: string): void {
    if (this.phones.has(serial)) this.openScreens.set(serial, this.now());
  }

  /** Turns the categories on or off. A category switched off drops its data at once. */
  setSwitches(next: UsageCategorySwitches): void {
    for (const category of ["basics", "phones", "problems", "features", "agents", "timeline"] as const) {
      if (this.switches[category] && !next[category]) this.dropCategory(category);
    }
    this.switches = { ...next };
  }

  /** Forgets a category's data. The unsent timeline is dropped with the timeline category. */
  dropCategory(category: UsageCategory): void {
    switch (category) {
      case "basics":
        this.maxAtOnce = 0;
        this.crashed = false;
        break;
      case "phones":
        for (const record of this.phones.values()) {
          record.model = undefined;
          record.android = undefined;
          record.connection = undefined;
          record.capabilities = freshCapabilities();
        }
        break;
      case "problems":
        this.failures.clear();
        this.setup = undefined;
        this.lastUpdate = undefined;
        break;
      case "features":
        this.features.clear();
        this.firstPictureMs = undefined;
        this.screenMs = 0;
        this.reconnects = 0;
        this.peopleTaps = 0;
        this.agentTaps = 0;
        this.macrosRun = 0;
        this.filesCopiedCount = 0;
        break;
      case "agents":
        this.programs.clear();
        this.actions.clear();
        this.permissions.allowed = 0;
        this.permissions.denied = 0;
        this.permissions.unanswered = 0;
        break;
      case "timeline":
        this.timeline = [];
        break;
    }
  }

  devicesSeen(devices: readonly SeenDevice[]): void {
    const ready = devices.filter((device) => device.state === "device");
    if (this.isOn("basics")) this.maxAtOnce = Math.max(this.maxAtOnce, ready.length);
    if (!this.isOn("phones") && !this.isOn("timeline") && !this.isOn("features") && !this.isOn("problems")) return;
    const present = new Set<string>();
    for (const device of ready) {
      if (device.android === undefined) continue;
      let record = this.phones.get(device.serial);
      if (record === undefined) {
        if (this.nextPhone > MAX_PHONES) continue;
        record = { number: this.nextPhone, connects: 0, connected: false, capabilities: freshCapabilities() };
        this.nextPhone += 1;
        this.phones.set(device.serial, record);
      }
      present.add(device.serial);
      if (!record.connected) {
        record.connected = true;
        record.connects += 1;
        if (record.connects > 1 && this.isOn("features")) this.reconnects += 1;
        if (this.setup !== undefined && !SETUP_DONE_STEPS.includes(this.setup.lastStep)) this.setup.firstPhoneConnected = true;
        this.push({ kind: "phone_connected", phone: record.number, connection: device.connection });
      }
      if (this.isOn("phones")) {
        record.model = cleanPhoneModel(device.model);
        record.android = device.android;
        record.connection = device.connection;
      }
    }
    for (const [serial, record] of this.phones) {
      if (record.connected && !present.has(serial)) {
        record.connected = false;
        this.push({ kind: "phone_lost", phone: record.number });
      }
    }
  }

  screenStarted(serial: string): void {
    const record = this.phones.get(serial);
    if (record === undefined) return;
    this.closeScreen(serial);
    this.openScreens.set(serial, this.now());
    this.awaitingPicture.add(serial);
    this.push({ kind: "screen_started", phone: record.number });
  }

  screenFirstPicture(serial: string): void {
    const record = this.phones.get(serial);
    const started = this.openScreens.get(serial);
    // Called for every frame: only the first one after a start counts.
    if (!this.awaitingPicture.delete(serial) || record === undefined || started === undefined) return;
    if (this.firstPictureMs === undefined && this.isOn("features")) this.firstPictureMs = this.now() - started;
    this.setCapability(record, "screen", { status: "worked" });
    this.push({ kind: "screen_first_picture", phone: record.number });
  }

  screenStopped(serial: string): void {
    const record = this.phones.get(serial);
    this.closeScreen(serial);
    if (record === undefined) return;
    this.push({ kind: "screen_stopped", phone: record.number });
  }

  screenFailed(serial: string, code: FailureCode): void {
    const record = this.phones.get(serial);
    this.closeScreen(serial);
    if (record !== undefined) {
      this.setCapability(record, "screen", { status: "failed", failure: code });
      this.push({ kind: "screen_failed", phone: record.number, code });
    }
    this.problem("screen", code);
  }

  /** An extra screen (a virtual or second display) on a phone. */
  extraScreen(serial: string, outcome: "worked" | "failed", code: FailureCode = "other"): void {
    this.capability(serial, "extra-screen", outcome, code);
    this.feature("extra-screens", outcome, code);
    if (outcome === "failed") this.problem("screen", code);
  }

  /** The phone's microphone on this PC, or this PC's sound on the phone. */
  sound(feature: "phone-mic" | "phone-speaker", serial: string, outcome: "worked" | "failed", code: FailureCode = "sound-failed"): void {
    this.capability(serial, "sound", outcome, code);
    this.feature(feature, "opened");
    this.feature(feature, outcome, code);
    if (outcome === "failed") this.problem("audio", code);
  }

  /** A tap a person made on a phone's screen. Only the count is kept, never where. */
  peopleTap(): void {
    if (this.isOn("features")) this.peopleTaps += 1;
  }

  /** Camera or dual camera status. The serial is only known for phones that were seen. */
  cameraStatus(
    kind: "camera" | "dual-camera",
    serial: string | undefined,
    status: "starting" | "running" | "stopped" | "error",
    code: FailureCode = "camera-failed",
  ): void {
    const record = serial === undefined ? undefined : this.phones.get(serial);
    if (record !== undefined) {
      if (status === "running") this.setCapability(record, kind, { status: "worked" });
      if (status === "error") this.setCapability(record, kind, { status: "failed", failure: code });
    }
    if (kind === "camera") {
      if (status === "starting") this.feature("camera", "opened");
      if (status === "running") this.feature("camera", "worked");
      if (status === "error") {
        this.feature("camera", "failed", code);
        this.problem("camera", code);
      }
    } else if (status === "error") {
      this.problem("camera", code);
    }
  }

  agentConnected(program: AgentProgram): void {
    if (this.isOn("agents")) this.programs.add(program);
    this.push({ kind: "agent_connected", program });
    this.feature("agents", "opened");
    this.feature("agents", "worked");
  }

  agentAction(action: string, outcome: "worked" | "failed", actor: UsageActor): void {
    // What people do themselves arrives as pages, buttons and taps instead.
    if (actor === "you") return;
    const parsed = actionIdSchema.safeParse(action);
    if (!parsed.success) return;
    if (this.isOn("agents")) {
      const counts = this.actions.get(parsed.data) ?? { worked: 0, failed: 0 };
      counts[outcome] += 1;
      this.actions.set(parsed.data, counts);
    }
    if (this.isOn("features") && (parsed.data === "tap" || parsed.data === "tap_element")) this.agentTaps += 1;
    this.push({ kind: "agent_action", action: parsed.data, outcome });
  }

  permissionAnswered(answer: "allowed" | "denied" | "unanswered", permission: string): void {
    const known = (ACTION_PERMISSIONS as readonly string[]).includes(permission);
    if (!known) return;
    const name = permission as (typeof ACTION_PERMISSIONS)[number];
    if (this.isOn("agents")) this.permissions[answer] += 1;
    this.push({ kind: "permission_answered", answer, permission: name });
  }

  paused(paused: boolean): void {
    this.push({ kind: "pause", paused });
  }

  macroRun(outcome: "worked" | "failed"): void {
    this.feature("macros", "opened");
    this.feature("macros", outcome, "action-failed");
    if (this.isOn("features")) this.macrosRun += 1;
  }

  filesCopied(outcome: "worked" | "failed", serial?: string): void {
    this.feature("file-copy", "opened");
    this.feature("file-copy", outcome, "file-failed");
    if (this.isOn("features") && outcome === "worked") this.filesCopiedCount += 1;
    if (serial !== undefined) this.capability(serial, "files", outcome, "file-failed");
    if (outcome === "failed") this.problem("files", "file-failed");
  }

  updateResult(result: UpdateResult): void {
    if (!this.isOn("problems")) return;
    this.lastUpdate = result;
  }

  /** A failure, counted by area and code. The text of the error never gets here. */
  problem(area: FailureArea, code: FailureCode): void {
    if (this.isOn("problems")) {
      const key = `${area}|${code}`;
      const entry = this.failures.get(key) ?? { code, area, count: 0 };
      entry.count += 1;
      this.failures.set(key, entry);
    }
    this.push({ kind: "problem", code });
  }

  lastRunCrashed(): void {
    this.crashed = true;
  }

  /** The window's own events: pages, setup steps and buttons. */
  windowEvent(event: UsageUiEvent): void {
    switch (event.kind) {
      case "page_opened":
        this.push({ kind: "page_opened", page: event.page });
        return;
      case "setup_step":
        this.setupStep(event.step);
        this.push({ kind: "setup_step", step: event.step });
        return;
      case "setup_help":
        if (this.isOn("problems")) this.setupState().helpShown = true;
        return;
      case "button": {
        const feature = FEATURE_BY_BUTTON[event.control];
        if (feature !== undefined) this.feature(feature, "opened");
        this.push({ kind: "button", control: event.control });
        return;
      }
      case "feature_opened":
        this.feature(event.feature, "opened");
        this.push({ kind: "feature_opened", feature: event.feature });
        return;
    }
  }

  /** Builds the report for the categories that are on, with the timeline events waiting for an answer. */
  buildReport(final: boolean): { readonly report: UsageReport; readonly hasMore: boolean } {
    const now = this.now();
    const basics = this.basicsState(now);
    const phones = this.isOn("phones") ? this.phonesState() : undefined;
    const problems = this.isOn("problems") ? this.problemsState(now) : undefined;
    const features = this.isOn("features") ? this.featuresState(now) : undefined;
    const agents = this.isOn("agents") ? this.agentsState() : undefined;
    const timelineEvents = this.isOn("timeline") ? this.timeline.slice(0, MAX_TIMELINE_EVENTS_PER_PART) : undefined;
    const report: UsageReport = {
      format: 1,
      run: this.runCode,
      part: this.part,
      final,
      late: false,
      ...(basics === undefined ? {} : { basics }),
      ...(phones === undefined ? {} : { phones }),
      ...(problems === undefined ? {} : { problems }),
      ...(features === undefined ? {} : { features }),
      ...(agents === undefined ? {} : { agents }),
      ...(timelineEvents === undefined ? {} : { timeline: timelineEvents }),
    };
    return { report, hasMore: timelineEvents !== undefined && this.timeline.length > timelineEvents.length };
  }

  /**
   * The report to send now. It uses up its part number, so a part that arrived without an answer is
   * never followed by a different one with the same number.
   */
  nextPart(final: boolean): { readonly report: UsageReport; readonly hasMore: boolean } {
    const built = this.buildReport(final);
    this.part += 1;
    return built;
  }

  /** Forgets the timeline events of a report that was answered. */
  settle(report: UsageReport): void {
    const last = report.timeline?.at(-1)?.n;
    if (last !== undefined) this.timeline = this.timeline.filter((event) => event.n > last);
  }

  private closeScreen(serial: string): void {
    const started = this.openScreens.get(serial);
    this.openScreens.delete(serial);
    this.awaitingPicture.delete(serial);
    if (started !== undefined && this.isOn("features")) this.screenMs += Math.max(0, this.now() - started);
  }

  private capability(serial: string, name: UsageCapabilityName, outcome: "worked" | "failed", code: FailureCode): void {
    const record = this.phones.get(serial);
    if (record !== undefined) this.setCapability(record, name, outcome === "worked" ? { status: "worked" } : { status: "failed", failure: code });
  }

  private now(): number {
    return this.options.now();
  }

  private elapsedSeconds(): number {
    return Math.min(MAX_TIMELINE_SECONDS, Math.max(0, Math.floor((this.now() - this.options.appStartedAt) / 1000)));
  }

  private isOn(category: UsageCategory): boolean {
    return this.switches[category];
  }

  private push(draft: TimelineDraft): void {
    if (!this.isOn("timeline")) return;
    if (this.recorded >= MAX_TIMELINE_EVENTS_PER_RUN || this.nextN >= MAX_TIMELINE_SEQUENCE) return;
    this.recorded += 1;
    const event: UsageTimelineEvent = { ...draft, t: this.elapsedSeconds(), n: this.nextN };
    this.nextN += 1;
    this.timeline.push(event);
  }

  private feature(name: FeatureName, outcome: "opened" | "worked" | "failed", code: FailureCode = "other"): void {
    if (outcome === "worked") this.push({ kind: "feature_worked", feature: name });
    if (outcome === "failed") this.push({ kind: "feature_failed", feature: name, code });
    if (!this.isOn("features")) return;
    const flags = this.features.get(name) ?? { opened: false, worked: false, failed: false };
    flags[outcome] = true;
    this.features.set(name, flags);
  }

  private setCapability(record: PhoneRecord, name: UsageCapabilityName, state: UsageCapabilityState): void {
    if (!this.isOn("phones")) return;
    record.capabilities[name] = state;
  }

  private setupState(): SetupState {
    if (this.setup === undefined) {
      this.setup = {
        startedAt: this.now(),
        lastStep: "welcome",
        helpShown: false,
        firstPhoneConnected: false,
      };
    }
    return this.setup;
  }

  private setupStep(step: SetupStep): void {
    if (!this.isOn("problems")) return;
    const state = this.setupState();
    state.lastStep = step;
    if (SETUP_DONE_STEPS.includes(step)) state.finishedAt ??= this.now();
  }

  private basicsState(now: number): UsageBasics | undefined {
    if (!this.isOn("basics")) return undefined;
    const env = this.options.environment;
    if (env.os === undefined || env.installType === undefined) return undefined;
    const flags = this.options.flags;
    return {
      app_version: env.appVersion,
      os: env.os,
      language: env.language,
      install_type: env.installType,
      first_open_today: flags.firstOpenToday,
      first_open_week: flags.firstOpenWeek,
      first_open_month: flags.firstOpenMonth,
      time_since_install: timeSinceInstallRange(flags.daysSinceInstall),
      run_length: runLengthRange(now - this.options.runStartedAt),
      phones_at_once: phonesAtOnceRange(this.maxAtOnce),
      last_run_crashed: this.crashed,
    };
  }

  private phonesState(): UsagePhone[] {
    const result: UsagePhone[] = [];
    for (const record of this.phones.values()) {
      if (record.model === undefined || record.android === undefined || record.connection === undefined) continue;
      result.push({
        phone: record.number,
        model: record.model,
        android: record.android,
        connection: record.connection,
        capabilities: { ...record.capabilities },
      });
    }
    return result.toSorted((a, b) => a.phone - b.phone);
  }

  private problemsState(now: number): UsageProblems {
    const setup = this.setup;
    return {
      ...(this.lastUpdate === undefined ? {} : { update_result: this.lastUpdate }),
      failures: [...this.failures.values()].map((entry) => ({
        code: entry.code,
        area: entry.area,
        count: nonzeroCountRange(entry.count),
      })),
      ...(setup === undefined
        ? {}
        : {
            setup: {
              last_step: setup.lastStep,
              help_shown: setup.helpShown,
              first_phone_connected: setup.firstPhoneConnected,
              time_taken: setupTimeRange((setup.finishedAt ?? now) - setup.startedAt),
              adb_source: this.options.adbSource,
            },
          }),
    };
  }

  private featuresState(now: number): UsageFeatures {
    const openScreenMs = [...this.openScreens.values()].reduce((sum, started) => sum + Math.max(0, now - started), 0);
    const minutes = Math.min(1_000_000, Math.round((this.screenMs + openScreenMs) / 60_000));
    return {
      items: [...this.features.entries()].map(([feature, flags]) => ({
        feature,
        opened: flags.opened,
        worked: flags.worked,
        failed: flags.failed,
      })),
      ...(this.firstPictureMs === undefined ? {} : { time_to_first_picture: firstPictureRange(this.firstPictureMs) }),
      reconnects: reconnectRange(this.reconnects),
      totals: {
        screen_minutes: minutes,
        people_taps: this.peopleTaps,
        agent_taps: this.agentTaps,
        macros_run: this.macrosRun,
        files_copied: this.filesCopiedCount,
      },
    };
  }

  private agentsState(): UsageAgents {
    return {
      programs: [...this.programs],
      actions: [...this.actions.entries()].map(([action, counts]) => ({
        action,
        worked: countRange(counts.worked),
        failed: countRange(counts.failed),
      })),
      permissions: { ...this.permissions },
    };
  }
}
