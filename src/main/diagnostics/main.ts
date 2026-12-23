import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import {
  app,
  BrowserWindow,
  clipboard,
  crashReporter,
  dialog,
  ipcMain,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from "electron";
import { z } from "zod";
import { IPC } from "../../shared/api.js";
import type { CameraEvent } from "../../shared/camera.js";
import type {
  DiagnosticsEvent,
  DiagnosticsStartup,
  OpenLogFolderResult,
  ProblemReportCopyResult,
  ProblemReportOpenResult,
  ProblemReportRequest,
  ProblemReportResult,
  ProblemReportSaveResult,
} from "../../shared/diagnostics.js";
import { displayName, isReady, type Device } from "../../shared/devices.js";
import type { DualCameraEvent } from "../../shared/dual-camera.js";
import type { ReportPhone } from "../../shared/problem-report.js";
import { isGhosthandsIssueUrl } from "../../shared/problem-report.js";
import { redact } from "../../shared/redact.js";
import type { ScreenEvent } from "../../shared/screen.js";
import { listDevices, type AdbRunner } from "../adb.js";
import type { AgentHub } from "../agents/hub.js";
import type { PhoneMicService } from "../audio/phone-mic.js";
import type { PhoneSpeakerService } from "../audio/phone-speaker.js";
import type { DualCameraManager } from "../camera/dual-manager.js";
import type { CameraManager } from "../camera/manager.js";
import type { ScreenManager } from "../screens.js";
import {
  AppLog,
  configureAppLog,
  devConsoleEcho,
  logError,
  logInfo,
  logWarn,
  type AppLogRedactContext,
} from "./app-log.js";
import { countNativeCrashDumps } from "./crash-dumps.js";
import { CrashMarker } from "./crash-marker.js";
import { DeviceMilestoneLog, deviceConnectionLabel, deviceModelLabel } from "./device-log.js";
import { detectInstallType } from "./install-type.js";
import { CameraMilestones, ScreenMilestones } from "./milestones.js";
import { ProcessErrorGuard, type ProcessErrorKind } from "./process-errors.js";
import { RendererGonePolicy } from "./renderer-gone.js";
import { RendererErrorSink } from "./renderer-errors.js";
import { buildRedactedProblemReport, buildIssueUrlFor, type ProblemReportData } from "./report-service.js";
import { readAppImageEnv } from "../config.js";

export interface DiagnosticsDeps {
  readonly dataDir: string;
  readonly isTrusted: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean;
  readonly getAdbPath: () => string;
  readonly adbSource: () => string;
  readonly runAdb: AdbRunner;
  readonly getHub: () => AgentHub;
  readonly getScreens: () => ScreenManager;
  readonly getCamera: () => CameraManager;
  readonly getDualCamera: () => DualCameraManager;
  readonly getPhoneMic: () => PhoneMicService;
  readonly getPhoneSpeaker: () => PhoneSpeakerService;
  readonly pauseAllAgents: () => void;
}

let appLog: AppLog | undefined;
let crashMarker: CrashMarker | undefined;
let redactContext: AppLogRedactContext = {};
let crashedLastTime = false;
let startedAt = new Date();
let cleanFinished = false;
let deps: DiagnosticsDeps | undefined;
let deviceLog: DeviceMilestoneLog | undefined;
let screenMilestones: ScreenMilestones | undefined;
let cameraMilestones: CameraMilestones | undefined;
let rendererErrors: RendererErrorSink | undefined;
let processGuard = new ProcessErrorGuard();
let processHandlersInstalled = false;
let rendererGonePolicy = new RendererGonePolicy();
let adbVersionText: string | undefined;
let adbVersionPromise: Promise<string | undefined> | undefined;
let registered = false;

function platformName(): string {
  if (process.platform === "win32") return "Windows";
  if (process.platform === "darwin") return "macOS";
  if (process.platform === "linux") return "Linux";
  return process.platform;
}

function userName(): string | undefined {
  try {
    const name = os.userInfo().username;
    return name === "" ? undefined : name;
  } catch {
    return undefined;
  }
}

function buildRedactContext(): AppLogRedactContext {
  return {
    homeDir: os.homedir(),
    userName: userName(),
    hostName: os.hostname(),
  };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sendDiagnosticsEvent(event: DiagnosticsEvent): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (window.isDestroyed() || window.webContents.isDestroyed()) continue;
    window.webContents.send(IPC.diagnosticsEvent, event);
  }
}

function showNotice(message: string): void {
  sendDiagnosticsEvent({ kind: "notice", message });
}

function installProcessHandlers(): void {
  if (processHandlersInstalled) return;
  processHandlersInstalled = true;
  const handle = (kind: ProcessErrorKind, error: unknown): void => {
    const outcome = processGuard.handle(kind, error);
    if (outcome.log !== undefined) logError("app", outcome.log);
    if (outcome.showNotice) {
      showNotice("Ghosthands hit an unexpected error and kept running. Restart if something stops working.");
    }
    if (!outcome.keepRunning) {
      logError("app", "Stopping after a fatal error.");
      appLog?.flush();
      app.exit(1);
    }
  };
  process.on("uncaughtException", (error) => handle("uncaughtException", error));
  process.on("unhandledRejection", (reason) => handle("unhandledRejection", reason));
}

/**
 * Sets up the app log, crash reporter, crash marker and process error handlers
 * as early as possible in the primary instance.
 */
export function initializeEarlyDiagnostics(dataDir: string): void {
  startedAt = new Date();
  let crashReporterFailure: unknown;
  try {
    // Native crash dumps stay on this PC; nothing is uploaded.
    crashReporter.start({ uploadToServer: false });
  } catch (error) {
    crashReporterFailure = error;
  }
  redactContext = buildRedactContext();
  const log = new AppLog({
    dir: join(dataDir, "logs"),
    redactContext,
    ...(app.isPackaged ? {} : { echo: devConsoleEcho }),
  });
  configureAppLog(log);
  appLog = log;
  if (crashReporterFailure !== undefined) {
    logError("app", "Could not start the native crash reporter:", crashReporterFailure);
  }
  crashMarker = new CrashMarker(join(dataDir, "crash.marker"));
  try {
    crashedLastTime = crashMarker.begin(true);
  } catch {
    crashedLastTime = false;
  }
  logInfo(
    "app",
    `Ghosthands ${app.getVersion()} starting (${app.isPackaged ? "packaged" : "dev"}), ${platformName()} ${os.release()}, Electron ${
      process.versions.electron ?? "unknown"
    }`,
  );
  if (crashedLastTime) logWarn("app", "Previous session ended unexpectedly.");
  installProcessHandlers();
}

async function ensureAdbVersion(runAdb: AdbRunner): Promise<string | undefined> {
  if (adbVersionText !== undefined) return adbVersionText;
  if (adbVersionPromise === undefined) {
    adbVersionPromise = runAdb(["version"], { timeoutMs: 4000 })
      .then((output) => {
        const line = output
          .toString("utf8")
          .split(/\r?\n/)
          .map((candidate) => candidate.trim())
          .find((candidate) => candidate !== "");
        adbVersionText = line;
        return line;
      })
      .catch((error: unknown) => {
        logError("adb", "Could not read the adb version:", error);
        return undefined;
      });
  }
  return adbVersionPromise;
}

async function logReadyMilestones(diagnostics: DiagnosticsDeps): Promise<void> {
  const version = await ensureAdbVersion(diagnostics.runAdb);
  const source = diagnostics.adbSource();
  const path = diagnostics.getAdbPath();
  if (version === undefined) logWarn("adb", `adb: ${source} (${path}), version unknown`);
  else logInfo("adb", `adb: ${source} (${path}), ${version}`);
}

function finishClean(kind: "quit" | "session-end"): void {
  if (cleanFinished) return;
  cleanFinished = true;
  crashMarker?.markClean(true);
  logInfo("app", kind === "session-end" ? "Clean quit (Windows session end)." : "Clean quit.");
  appLog?.flush();
  appLog?.close();
}

function attachWindowDiagnostics(window: BrowserWindow): void {
  window.on("unresponsive", () => {
    logWarn("window", "The window stopped responding.");
  });
  window.on("responsive", () => {
    logInfo("window", "The window is responding again.");
  });
  // On Windows a session end (shutdown, restart or log-off) counts as a clean quit.
  window.on("session-end", () => {
    finishClean("session-end");
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    const decision = rendererGonePolicy.decide({ reason: details.reason, exitCode: details.exitCode });
    if (decision.clean) return;
    logError(
      "window",
      `The window process stopped: reason ${details.reason}, exit code ${details.exitCode}.`,
    );
    if (decision.pauseAgents) {
      deps?.pauseAllAgents();
      logWarn("window", "Paused all agents after the window process stopped.");
    }
    if (decision.reload) {
      logWarn("window", "Reloading the window once.");
      if (!window.isDestroyed()) {
        try {
          window.webContents.reload();
        } catch (error) {
          logError("window", "Could not reload the window:", error);
        }
      }
      return;
    }
    if (decision.dialog) showRestartDialog(window);
  });
}

function showRestartDialog(window: BrowserWindow): void {
  const options = {
    type: "error" as const,
    title: "Ghosthands",
    message: "The Ghosthands window stopped unexpectedly.",
    detail: "Restart Ghosthands to keep going, or quit.",
    buttons: ["Restart Ghosthands", "Quit"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  };
  const shown =
    window.isDestroyed()
      ? dialog.showMessageBox(options)
      : dialog.showMessageBox(window, options);
  void shown
    .then((picked) => {
      // A normal quit stops adb, screens and agents. The marker stays, so the next start offers a report.
      cleanFinished = true;
      appLog?.flush();
      if (picked.response === 0) app.relaunch();
      app.quit();
    })
    .catch((error: unknown) => {
      logError("window", "Could not show the restart dialog:", error);
    });
}

function safeFeature(read: () => string | undefined): string | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

function currentFeatures(diagnostics: DiagnosticsDeps): string[] {
  const features: string[] = [];
  const add = (feature: string | undefined): void => {
    if (feature !== undefined && feature !== "") features.push(feature);
  };
  add(
    safeFeature(() => {
      const hub = diagnostics.getHub();
      const state = hub.state();
      const parts: string[] = [];
      if (state.listening) parts.push("MCP server listening");
      if (state.paused) parts.push("All agents paused");
      if (state.connected.length > 0) parts.push(`Agents connected: ${state.connected.length}`);
      if (state.questions.length > 0) parts.push(`Open agent questions: ${state.questions.length}`);
      return parts.join("; ");
    }),
  );
  add(
    safeFeature(() => {
      const active = diagnostics.getScreens().active();
      if (active.length === 0) return undefined;
      const running = active.filter((screen) => screen.running).length;
      return `Screens open: ${running} running of ${active.length}`;
    }),
  );
  add(
    safeFeature(() => {
      const camera = diagnostics.getCamera().state();
      if (!camera.running) return undefined;
      return camera.audioOnly === true ? "Audio-only mode running" : "Camera running";
    }),
  );
  add(
    safeFeature(() => {
      return diagnostics.getDualCamera().state().running ? "Dual camera running" : undefined;
    }),
  );
  add(
    safeFeature(() => {
      return diagnostics.getPhoneMic().state().running ? "Phone mic running" : undefined;
    }),
  );
  add(
    safeFeature(() => {
      return diagnostics.getPhoneSpeaker().state().running ? "Phone speaker running" : undefined;
    }),
  );
  // A single feature getter can contain several entries separated by "; ".
  return features.flatMap((feature) => feature.split("; ").filter((part) => part !== ""));
}

async function describePhones(runAdb: AdbRunner): Promise<ReportPhone[]> {
  let devices: Device[];
  try {
    devices = await listDevices(runAdb);
  } catch {
    return [];
  }
  return Promise.all(
    devices.map(async (device): Promise<ReportPhone> => {
      let androidVersion: string | undefined;
      if (isReady(device)) {
        try {
          const output = await runAdb(["-s", device.serial, "shell", "getprop", "ro.build.version.release"], {
            timeoutMs: 2500,
          });
          const version = output.toString("utf8").trim();
          if (version !== "") androidVersion = version;
        } catch {
          androidVersion = undefined;
        }
      }
      return {
        model: deviceModelLabel(device) || displayName(device),
        ...(androidVersion === undefined ? {} : { androidVersion }),
        connection: deviceConnectionLabel(device),
        state: device.state,
      };
    }),
  );
}

/** How this copy of the app was installed, as the problem report and usage sharing name it. */
export function currentInstallType(): string {
  return detectInstallType({
    packaged: app.isPackaged,
    platform: process.platform,
    execPath: process.execPath,
    resourcesPath: process.resourcesPath,
    appImage: readAppImageEnv(),
    exists: existsSync,
    readText: (path) => {
      try {
        return existsSync(path) ? readFileSync(path, "utf8") : undefined;
      } catch {
        return undefined;
      }
    },
  });
}

/** Whether the previous run ended without a clean quit. Set at start. */
export function previousSessionCrashed(): boolean {
  return crashedLastTime;
}

async function gatherProblemData(diagnostics: DiagnosticsDeps): Promise<ProblemReportData> {
  const now = new Date();
  const adbVersion = await ensureAdbVersion(diagnostics.runAdb);
  const installType = currentInstallType();
  let nativeCrashDumps = 0;
  try {
    const crashDumpsDir = app.getPath("crashDumps");
    nativeCrashDumps = countNativeCrashDumps(crashDumpsDir, crashMarker?.lastCleanAt());
  } catch {
    nativeCrashDumps = 0;
  }
  return {
    appVersion: app.getVersion(),
    osName: platformName(),
    osVersion: os.release(),
    installType,
    appLanguage: app.getLocale(),
    adbVersion,
    startedAt,
    now,
    phones: await describePhones(diagnostics.runAdb),
    features: currentFeatures(diagnostics),
    lastErrors: appLog?.recentErrors(10) ?? [],
    appLog: appLog?.tailLines(500) ?? [],
    crashedLastTime,
    nativeCrashDumps,
  };
}

function redactReportText(text: string): string {
  return appLog === undefined ? redact(text, redactContext) : appLog.redactText(text);
}

interface ShownReport {
  readonly includeLog: boolean;
  readonly data: ProblemReportData;
  readonly text: string;
}

let shownReport: ShownReport | undefined;

async function buildReport(diagnostics: DiagnosticsDeps, request: ProblemReportRequest): Promise<ShownReport> {
  const data = await gatherProblemData(diagnostics);
  const text = buildRedactedProblemReport(data, request, redactReportText);
  shownReport = { includeLog: request.includeLog, data, text };
  return shownReport;
}

/** The report the user is looking at. Copying, saving and opening never use anything else. */
async function reportOnScreen(diagnostics: DiagnosticsDeps, request: ProblemReportRequest): Promise<ShownReport> {
  if (shownReport !== undefined && shownReport.includeLog === request.includeLog) return shownReport;
  return buildReport(diagnostics, request);
}

const problemReportRequestSchema = z
  .object({
    what: z.string().max(20_000),
    includeLog: z.boolean(),
  })
  .strict();

function parseReportRequest(raw: unknown): ProblemReportRequest | undefined {
  const parsed = problemReportRequestSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

function registerIpc(diagnostics: DiagnosticsDeps): void {
  rendererErrors = new RendererErrorSink({ log: (message) => logError("window", message) });
  ipcMain.on(IPC.rendererError, (event, raw: unknown) => {
    if (!diagnostics.isTrusted(event)) return;
    rendererErrors?.receive(raw);
  });

  ipcMain.handle(IPC.diagnosticsStartup, (event): DiagnosticsStartup => {
    return { crashedLastTime: diagnostics.isTrusted(event) ? crashedLastTime : false };
  });

  ipcMain.handle(IPC.problemReportBuild, async (event, raw: unknown): Promise<ProblemReportResult> => {
    if (!diagnostics.isTrusted(event)) return { ok: false, error: "Not allowed." };
    const request = parseReportRequest(raw);
    if (request === undefined) return { ok: false, error: "That report request is not valid." };
    try {
      const { text } = await buildReport(diagnostics, request);
      return { ok: true, text };
    } catch (error) {
      logError("diagnostics", "Could not build the problem report:", error);
      return { ok: false, error: "Could not build the report. Try again." };
    }
  });

  ipcMain.handle(IPC.problemReportOpen, async (event, raw: unknown): Promise<ProblemReportOpenResult> => {
    if (!diagnostics.isTrusted(event)) return { ok: false, error: "Not allowed." };
    const request = parseReportRequest(raw);
    if (request === undefined) return { ok: false, error: "That report request is not valid." };
    try {
      const { data, text } = await reportOnScreen(diagnostics, request);
      const url = buildIssueUrlFor(data, request.what);
      if (!isGhosthandsIssueUrl(url)) {
        logError("diagnostics", "Refused to open a URL that is not the Ghosthands issue form.");
        return { ok: false, error: "Could not open the GitHub issue form." };
      }
      await clipboard.writeText(text);
      await shell.openExternal(url);
      return { ok: true, copied: true };
    } catch (error) {
      logError("diagnostics", "Could not open the GitHub issue form:", error);
      return { ok: false, error: "Could not open GitHub. The browser or clipboard did not respond." };
    }
  });

  ipcMain.handle(IPC.problemReportSave, async (event, raw: unknown): Promise<ProblemReportSaveResult> => {
    if (!diagnostics.isTrusted(event)) return { ok: false, error: "Not allowed." };
    const request = parseReportRequest(raw);
    if (request === undefined) return { ok: false, error: "That report request is not valid." };
    let text: string;
    try {
      ({ text } = await reportOnScreen(diagnostics, request));
    } catch (error) {
      logError("diagnostics", "Could not build the problem report:", error);
      return { ok: false, error: "Could not build the report. Try again." };
    }
    const parent = BrowserWindow.fromWebContents(event.sender);
    const options = {
      title: "Save the problem report",
      defaultPath: `ghosthands-report-${new Date().toISOString().replace(/[:.]/g, "-")}.txt`,
      filters: [{ name: "Text file", extensions: ["txt"] }],
    };
    try {
      const picked =
        parent === null ? await dialog.showSaveDialog(options) : await dialog.showSaveDialog(parent, options);
      if (picked.canceled || picked.filePath === "") {
        return { ok: false, error: "No file was chosen.", cancelled: true };
      }
      writeFileSync(picked.filePath, text, "utf8");
      return { ok: true, path: picked.filePath };
    } catch (error) {
      logError("diagnostics", "Could not save the problem report:", error);
      return { ok: false, error: `Could not save the report: ${errorText(error)}` };
    }
  });

  ipcMain.handle(IPC.problemReportCopy, async (event, raw: unknown): Promise<ProblemReportCopyResult> => {
    if (!diagnostics.isTrusted(event)) return { ok: false, error: "Not allowed." };
    const request = parseReportRequest(raw);
    if (request === undefined) return { ok: false, error: "That report request is not valid." };
    try {
      const { text } = await reportOnScreen(diagnostics, request);
      await clipboard.writeText(text);
      return { ok: true };
    } catch (error) {
      logError("diagnostics", "Could not copy the problem report:", error);
      return { ok: false, error: "Could not copy the report. Try again." };
    }
  });

  ipcMain.handle(IPC.openLogFolder, async (event): Promise<OpenLogFolderResult> => {
    if (!diagnostics.isTrusted(event)) return { ok: false, error: "Not allowed." };
    try {
      const dir = join(diagnostics.dataDir, "logs");
      mkdirSync(dir, { recursive: true });
      const failure = await shell.openPath(dir);
      if (failure !== "") return { ok: false, error: `Could not open the log folder: ${failure}` };
      return { ok: true };
    } catch (error) {
      logError("diagnostics", "Could not open the log folder:", error);
      return { ok: false, error: `Could not open the log folder: ${errorText(error)}` };
    }
  });
}

/** Wires diagnostics into the already-created main-process services. */
export function registerDiagnostics(diagnostics: DiagnosticsDeps): void {
  if (registered) return;
  registered = true;
  deps = diagnostics;
  deviceLog = new DeviceMilestoneLog((message) => logInfo("adb", message));
  screenMilestones = new ScreenMilestones((level, message) => {
    if (level === "error") logError("screen", message);
    else logInfo("screen", message);
  });
  cameraMilestones = new CameraMilestones((level, message) => {
    if (level === "error") logError("camera", message);
    else logInfo("camera", message);
  });
  registerIpc(diagnostics);
  app.on("child-process-gone", (_event, details) => {
    const message = `Child process gone: ${details.type} (${details.reason}, exit code ${details.exitCode}).`;
    if (details.reason === "clean-exit") logInfo("window", message);
    else logWarn("window", message);
  });
  app.on("will-quit", () => {
    finishClean("quit");
  });
  app.whenReady().then(() => {
    void logReadyMilestones(diagnostics);
  });
}

/** Remembers connected serials and logs device connected / changed / gone milestones. */
export function noteDevices(devices: readonly Device[]): void {
  for (const device of devices) appLog?.rememberSerial(device.serial);
  deviceLog?.observe(devices);
}

export function traceScreenEvent(event: ScreenEvent): void {
  appLog?.rememberSerial(event.serial);
  screenMilestones?.observe(event);
}

export function traceCameraEvent(event: CameraEvent): void {
  if (event.kind === "state" && event.state.serial !== undefined) appLog?.rememberSerial(event.state.serial);
  cameraMilestones?.observeCamera(event);
}

export function traceDualCameraEvent(event: DualCameraEvent): void {
  appLog?.rememberSerial(event.serial);
  cameraMilestones?.observeDualCamera(event);
}

export { attachWindowDiagnostics };
