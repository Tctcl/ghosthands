import { connectionKind, isReady, type Device } from "../../shared/devices.js";
import type { CameraEvent } from "../../shared/camera.js";
import type { DualCameraEvent } from "../../shared/dual-camera.js";
import type { ScreenEvent } from "../../shared/screen.js";
import {
  DEFAULT_USAGE_SETTINGS,
  androidVersionSchema,
  isSharingAnything,
  type SendInterval,
  type UsageCategorySwitches,
  type UsageDeleteResult,
  type UsageReport,
  type UsageSettings,
  type UsageSharingState,
  type UsageUiEvent,
} from "../../shared/usage/index.js";
import { agentProgramFor, adbSourceFrom, failureCodeFor } from "./mapping.js";
import { openFlags, parseLocalDates, type LocalDates } from "./dates.js";
import type { UsageHubEvent } from "./hub-event.js";
import { readJson, type JsonFile } from "./json-file.js";
import { PendingReports } from "./pending.js";
import { RunCodeStore } from "./run-codes.js";
import { UsageRecorder, type SeenDevice, type UsageEnvironment } from "./recorder.js";
import { UsageSettingsStore } from "./settings-store.js";
import { UsageSender, type SendOutcome, type UsageFetch } from "./sender.js";

const DAY_MS = 24 * 60 * 60 * 1000;
export const USAGE_TICK_MS = 60_000;
const QUIT_WAIT_MS = 2000;
const INTERVAL_MS: Readonly<Record<SendInterval, number>> = {
  "5min": 5 * 60_000,
  hourly: 60 * 60_000,
  "on-close": Number.POSITIVE_INFINITY,
};

export interface UsageFiles {
  readonly settings: JsonFile;
  readonly runCodes: JsonFile;
  readonly pending: JsonFile;
  readonly dates: JsonFile;
}

export interface UsageServiceDeps {
  /** The server address, from USAGE_ENDPOINT or the local override. Undefined turns sharing off completely. */
  readonly endpoint: string | undefined;
  readonly files: UsageFiles;
  readonly fetch: UsageFetch;
  /** Milliseconds, from any clock. */
  readonly now: () => number;
  /** A new run code: 32 lowercase hex characters. */
  readonly randomRun: () => string;
  readonly appStartedAt: number;
  readonly environment: () => UsageEnvironment;
  /** The label of the adb source, as the app shows it. */
  readonly adbSourceLabel: () => string;
  /** Reads the Android version of a phone. Undefined when it cannot be read. */
  readonly androidVersion: (serial: string) => Promise<string | undefined>;
  readonly crashedLastTime: boolean;
  readonly sleep: (ms: number) => Promise<void>;
  /** One line without details. */
  readonly log: (message: string) => void;
}

/** A copy of the report with the switched-off categories removed. */
export function withCategories(report: UsageReport, on: UsageCategorySwitches): UsageReport {
  return {
    format: 1,
    run: report.run,
    part: report.part,
    final: report.final,
    late: report.late,
    ...(on.basics && report.basics !== undefined ? { basics: report.basics } : {}),
    ...(on.phones && report.phones !== undefined ? { phones: report.phones } : {}),
    ...(on.problems && report.problems !== undefined ? { problems: report.problems } : {}),
    ...(on.features && report.features !== undefined ? { features: report.features } : {}),
    ...(on.agents && report.agents !== undefined ? { agents: report.agents } : {}),
    ...(on.timeline && report.timeline !== undefined ? { timeline: report.timeline } : {}),
  };
}

/** Ties the recorder, the sender and the stores together. Every entry point does nothing unless sharing is on. */
export class UsageService {
  private readonly settingsStore: UsageSettingsStore;
  private readonly runCodes: RunCodeStore;
  private readonly pendingStore: PendingReports;
  private readonly sender: UsageSender | undefined;
  private settings: UsageSettings = DEFAULT_USAGE_SETTINGS;
  private recorder: UsageRecorder | undefined;
  private runStartedAt = 0;
  /** Reports from a file or a failed quit: sent again with late set. */
  private unsent: UsageReport[] = [];
  /** The newest state of the current run, kept in the pending file for a crash. */
  private snapshot: UsageReport | undefined;
  private lastAttemptAt: number | undefined;
  private lastSentAt: number | undefined;
  private readonly androidBySerial = new Map<string, string>();
  private readonly androidTries = new Map<string, number>();
  /** The camera's phone, from its last state. Status events don't name it. */
  private cameraSerial: string | undefined;
  /** Runs whose code is saved for deletion, once something of them was sent. */
  private readonly savedCodes = new Set<string>();
  private busy = false;
  private lastDevices: readonly Device[] = [];

  constructor(private readonly deps: UsageServiceDeps) {
    this.settingsStore = new UsageSettingsStore(deps.files.settings);
    this.runCodes = new RunCodeStore(deps.files.runCodes);
    this.pendingStore = new PendingReports(deps.files.pending);
    this.sender = deps.endpoint === undefined ? undefined : new UsageSender(deps.endpoint, deps.fetch);
    if (this.sender !== undefined) this.settings = this.settingsStore.load();
  }

  /** Starts the run when sharing is on, and sends the reports left from before. Call once at start. */
  async start(): Promise<void> {
    if (this.sender === undefined) return;
    try {
      this.unsent = this.pendingStore.load();
      if (!isSharingAnything(this.settings)) {
        this.dropAll();
        return;
      }
      this.beginRun(this.deps.appStartedAt, this.deps.crashedLastTime);
      await this.exclusive(() => this.flushUnsent());
    } catch {
      this.deps.log("Usage sharing could not start.");
    }
  }

  state(): UsageSharingState {
    const lastSentAt = this.lastSentAt === undefined ? undefined : new Date(this.lastSentAt).toISOString();
    return {
      available: this.sender !== undefined,
      settings: this.settings,
      sharedRuns: this.runCodes.list(this.deps.now()).length,
      ...(lastSentAt === undefined ? {} : { lastSentAt }),
    };
  }

  setSettings(next: UsageSettings): UsageSharingState {
    if (this.sender === undefined) return this.state();
    this.settings = next;
    try {
      this.settingsStore.save(next);
    } catch {
      this.deps.log("Could not save the usage sharing answer.");
    }
    if (!isSharingAnything(next)) {
      this.dropAll();
    } else if (this.recorder === undefined) {
      this.beginRun(this.deps.now(), false);
    } else {
      this.recorder.setSwitches(next.categories);
      this.unsent = this.unsent.map((report) => withCategories(report, next.categories));
      if (this.snapshot !== undefined) this.snapshot = withCategories(this.snapshot, next.categories);
      this.writePending();
    }
    return this.state();
  }

  /** The JSON of the report as it would be sent now. */
  preview(): string {
    if (this.recorder === undefined || !isSharingAnything(this.settings)) return "Nothing is sent.";
    return `${JSON.stringify(this.recorder.buildReport(false).report, null, 2)}\n`;
  }

  /** Deletes every shared run on the server, then starts a new run code for the run in progress. */
  async deleteShared(): Promise<UsageDeleteResult> {
    try {
      return await this.deleteRuns();
    } catch {
      this.deps.log("Could not delete the shared runs.");
      return { ok: false, error: "Could not delete the shared runs. Try again." };
    }
  }

  private async deleteRuns(): Promise<UsageDeleteResult> {
    const sender = this.sender;
    if (sender === undefined) return { ok: false, error: "Sharing is not set up in this build." };
    const now = this.deps.now();
    let deleted = 0;
    let failed = 0;
    for (const run of this.runCodes.list(now)) {
      if (await sender.deleteRun(run)) {
        this.runCodes.forget(run, this.deps.now());
        deleted += 1;
      } else {
        failed += 1;
      }
    }
    // What was recorded so far belongs to the deleted run, so it goes too.
    if (this.recorder !== undefined) this.beginRun(this.deps.now(), false);
    this.snapshot = undefined;
    this.unsent = [];
    this.pendingStore.save([]);
    if (failed > 0) return { ok: false, error: `Could not delete ${failed} shared runs. Try again.` };
    return { ok: true, deleted };
  }

  /** True when quitting has a last report to send or keep. */
  get hasLastReport(): boolean {
    return this.active();
  }

  /**
   * Clean quit: send what is left, for at most two seconds. The rest is kept for the next start.
   * Without `send`, everything is kept, for a restart that must not wait.
   */
  async quit(send = true): Promise<void> {
    const recorder = this.recorder;
    const sender = this.sender;
    if (recorder === undefined || sender === undefined || !isSharingAnything(this.settings)) return;
    try {
      recorder.quit();
      const parts = this.lastParts(recorder);
      this.snapshot = undefined;
      this.unsent.push(...parts.map((report) => ({ ...report, late: true })));
      this.writePending();
      if (!send) return;
      let waiting = true;
      const sendAll = async (): Promise<void> => {
        for (const report of parts) {
          if (!waiting || (await this.post(sender, report)) === "retry") return;
          this.unsent = this.unsent.filter((item) => item.run !== report.run || item.part !== report.part);
          this.writePending();
        }
      };
      await Promise.race([sendAll(), this.deps.sleep(QUIT_WAIT_MS)]);
      waiting = false;
    } catch {
      this.deps.log("Could not send the last usage report.");
    }
  }

  noteDevices(devices: readonly Device[]): void {
    if (!this.active()) return;
    this.lastDevices = devices;
    for (const device of devices) {
      const tries = this.androidTries.get(device.serial) ?? 0;
      if (!isReady(device) || this.androidBySerial.has(device.serial) || tries >= 3) continue;
      this.androidTries.set(device.serial, tries + 1);
      void this.loadAndroid(device.serial);
    }
    this.withRecorder((recorder) => recorder.devicesSeen(this.seen(devices)));
  }

  traceScreenEvent(event: ScreenEvent): void {
    if (event.display !== "main") {
      if (event.kind !== "status") return;
      this.withRecorder((recorder) => {
        if (event.status === "running") recorder.extraScreen(event.serial, "worked");
        else if (event.status === "error") recorder.extraScreen(event.serial, "failed", failureCodeFor(event.message));
      });
      return;
    }
    this.withRecorder((recorder) => {
      if (event.kind === "frame") {
        recorder.screenFirstPicture(event.serial);
      } else if (event.kind === "status") {
        if (event.status === "starting") recorder.screenStarted(event.serial);
        else if (event.status === "stopped") recorder.screenStopped(event.serial);
        else if (event.status === "error") recorder.screenFailed(event.serial, failureCodeFor(event.message));
      }
    });
  }

  traceCameraEvent(event: CameraEvent): void {
    if (event.kind === "state") this.cameraSerial = event.state.serial ?? this.cameraSerial;
    if (event.kind !== "status") return;
    this.withRecorder((recorder) => {
      recorder.cameraStatus("camera", this.cameraSerial, event.status, failureCodeFor(event.message));
    });
  }

  traceDualCameraEvent(event: DualCameraEvent): void {
    if (event.type !== "status") return;
    this.withRecorder((recorder) => {
      recorder.cameraStatus("dual-camera", event.serial, event.status, failureCodeFor(event.message));
    });
  }

  hubEvent(event: UsageHubEvent): void {
    this.withRecorder((recorder) => {
      switch (event.kind) {
        case "agent-connected":
          recorder.agentConnected(agentProgramFor(event.clientName));
          return;
        case "action":
          recorder.agentAction(event.tool, event.ok ? "worked" : "failed", event.actor);
          return;
        case "permission":
          recorder.permissionAnswered(event.answer, event.capability);
          return;
        case "pause":
          recorder.paused(event.paused);
          return;
      }
    });
  }

  macroRun(ok: boolean): void {
    this.withRecorder((recorder) => recorder.macroRun(ok ? "worked" : "failed"));
  }

  filesCopied(ok: boolean, serial?: string): void {
    this.withRecorder((recorder) => recorder.filesCopied(ok ? "worked" : "failed", serial));
  }

  sound(feature: "phone-mic" | "phone-speaker", serial: string, error?: string): void {
    this.withRecorder((recorder) =>
      error === undefined ? recorder.sound(feature, serial, "worked") : recorder.sound(feature, serial, "failed", "sound-failed"),
    );
  }

  peopleTap(): void {
    this.withRecorder((recorder) => recorder.peopleTap());
  }

  updateResult(result: "installed" | "up-to-date" | "failed" | "unknown"): void {
    this.withRecorder((recorder) => recorder.updateResult(result));
  }

  uiEvent(event: UsageUiEvent): void {
    this.withRecorder((recorder) => recorder.windowEvent(event));
  }

  /** The send timer: saves the snapshot, opens a new run code after a day, and sends when the interval is due. */
  async tick(): Promise<void> {
    await this.exclusive(() => this.runTick());
  }

  /** One round of sending at a time: a slow server must not make rounds overlap. */
  private async exclusive(work: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await work();
    } finally {
      this.busy = false;
    }
  }

  private async runTick(): Promise<void> {
    try {
      if (this.recorder === undefined || !this.active()) return;
      const now = this.deps.now();
      if (now - this.runStartedAt > DAY_MS) this.rotateRun(this.recorder, now);
      const recorder = this.recorder;
      this.snapshot = recorder.buildReport(false).report;
      this.writePending();
      if (this.settings.interval === "on-close") return;
      if (this.lastAttemptAt !== undefined && now - this.lastAttemptAt < INTERVAL_MS[this.settings.interval]) return;
      await this.flushUnsent();
      await this.sendRegular(recorder);
    } catch {
      this.deps.log("Usage sharing hit a problem and will try again.");
    }
  }

  private active(): boolean {
    return this.recorder !== undefined && isSharingAnything(this.settings);
  }

  private withRecorder(action: (recorder: UsageRecorder) => void): void {
    const recorder = this.recorder;
    if (recorder === undefined || !this.active()) return;
    try {
      action(recorder);
    } catch {
      this.deps.log("Usage sharing hit a problem and was skipped.");
    }
  }

  /** Starts an empty run. Phones and screens that are on stay known, everything else counts from zero. */
  private beginRun(startedAt: number, crashedBefore: boolean): void {
    const now = this.deps.now();
    const run = this.deps.randomRun();
    const screensOn = this.recorder?.screensOn ?? [];
    const stored = parseLocalDates(readJson(this.deps.files.dates));
    const { flags, next } = openFlags(stored, new Date(now));
    try {
      this.saveDates(next);
    } catch {
      this.deps.log("Could not save the usage dates.");
    }
    this.runStartedAt = now;
    this.recorder = new UsageRecorder({
      runCode: run,
      switches: this.settings.categories,
      now: this.deps.now,
      appStartedAt: startedAt,
      runStartedAt: startedAt,
      environment: this.deps.environment(),
      flags,
      lastRunCrashed: crashedBefore,
      adbSource: adbSourceFrom(this.deps.adbSourceLabel()),
    });
    this.withRecorder((recorder) => {
      recorder.devicesSeen(this.seen(this.lastDevices));
      for (const serial of screensOn) recorder.screenAlreadyOn(serial);
    });
  }

  /** Turning sharing off: the recorded data and the pending reports go, the run codes stay for deletion. */
  private dropAll(): void {
    this.recorder = undefined;
    this.snapshot = undefined;
    this.unsent = [];
    try {
      this.pendingStore.save([]);
    } catch {
      this.deps.log("Could not remove the pending usage reports.");
    }
  }

  /** A run code that is kept for deletion. If it cannot be saved, the run still goes on. */
  private saveRunCode(run: string, now: number): void {
    try {
      this.runCodes.add(run, now);
    } catch {
      this.deps.log("Could not save a usage run code.");
    }
  }

  private rotateRun(recorder: UsageRecorder, now: number): void {
    this.unsent.push(...this.lastParts(recorder).map((report) => ({ ...report, late: true })));
    this.snapshot = undefined;
    this.beginRun(now, false);
  }

  /** Everything a run still has to say, as its last parts. */
  private lastParts(recorder: UsageRecorder): UsageReport[] {
    const parts: UsageReport[] = [];
    for (;;) {
      const more = recorder.buildReport(false).hasMore;
      const { report } = recorder.nextPart(!more);
      recorder.settle(report);
      parts.push(report);
      if (!more) return parts;
    }
  }

  /** Every report goes through here, so a run code is saved for deletion before anything of it is sent. */
  private async post(sender: UsageSender, report: UsageReport): Promise<SendOutcome> {
    if (!this.savedCodes.has(report.run)) {
      this.savedCodes.add(report.run);
      this.saveRunCode(report.run, this.deps.now());
    }
    const outcome = await sender.sendReport(report);
    if (outcome === "sent") this.lastSentAt = this.deps.now();
    return outcome;
  }

  private saveDates(dates: LocalDates): void {
    this.deps.files.dates.write(`${JSON.stringify(dates, null, 2)}\n`);
  }

  private async sendRegular(recorder: UsageRecorder): Promise<void> {
    const sender = this.sender;
    if (sender === undefined) return;
    this.lastAttemptAt = this.deps.now();
    for (let more = true; more; ) {
      const built = recorder.nextPart(false);
      more = built.hasMore;
      if ((await this.post(sender, built.report)) === "retry") return;
      // Deleting or turning sharing off while this was on its way starts over; then there is nothing to settle.
      if (this.recorder !== recorder) return;
      recorder.settle(built.report);
      this.snapshot = undefined;
      this.writePending();
    }
  }

  /** Sends the reports from before, oldest first, and stops at the first one that must be retried. */
  private async flushUnsent(): Promise<void> {
    const sender = this.sender;
    if (sender === undefined) return;
    for (const report of this.unsent) {
      if ((await this.post(sender, { ...report, late: true })) === "retry") break;
      this.unsent = this.unsent.filter((item) => item !== report);
      this.writePending();
    }
  }

  private writePending(): void {
    try {
      this.pendingStore.save(this.snapshot === undefined ? this.unsent : [...this.unsent, this.snapshot]);
    } catch {
      this.deps.log("Could not save the pending usage reports.");
    }
  }

  private seen(devices: readonly Device[]): SeenDevice[] {
    return devices.map((device) => ({
      serial: device.serial,
      state: device.state,
      model: device.model,
      connection: connectionKind(device),
      android: this.androidBySerial.get(device.serial),
    }));
  }

  private async loadAndroid(serial: string): Promise<void> {
    try {
      const version = await this.deps.androidVersion(serial);
      // A preview build can name itself with a word. The report only takes numbers.
      if (version !== undefined && androidVersionSchema.safeParse(version).success) this.androidBySerial.set(serial, version);
    } catch {
      // Without a version the phone is left out of the report.
    }
    this.withRecorder((recorder) => recorder.devicesSeen(this.seen(this.lastDevices)));
  }
}
