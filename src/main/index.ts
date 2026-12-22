import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { homedir, release } from "node:os";
import { join } from "node:path";
import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, safeStorage, shell, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import electronUpdater from "electron-updater";
const { autoUpdater } = electronUpdater;
import { z } from "zod";
import scrcpyServer from "../../scrcpy-server.json";
import type { AgentsEvent, TokenStorage } from "../shared/agents.js";
import {
  IPC,
  type ActionLogClearResult,
  type ActionLogInfo,
  type AdbDownloadResult,
  type AdbSetupInfo,
  type ClientConfigPreview,
  type DeviceListResult,
  type OrientationResult,
  type PopoutStageEvent,
  type PopoutStageResult,
  type SettingsUpdateResult,
} from "../shared/api.js";
import { controlSetRequestSchema, type ControlState } from "../shared/control.js";
import type { DeviceOrientation } from "../shared/orientation.js";
import type { DeviceHealth } from "../shared/health.js";
import type { WifiDevice } from "../shared/wifi.js";
import type { CameraActionResult, CameraEvent, CameraModeInfo, CameraModeState } from "../shared/camera.js";
import { updateSettingsSchema, type UpdateActionResult, type UpdateState } from "../shared/updates.js";
import {
  gamePackageSchema,
  gameProfileSchema,
  gameTouchBatchSchema,
  parseGameProfileJson,
  serializeGameProfile,
  type GameForegroundResult,
  type GameProfile,
  type GameProfileDeleteResult,
  type GameProfileExportResult,
  type GameProfileResult,
} from "../shared/games.js";
import {
  macroIdSchema,
  type Macro,
  type MacroBulkOutcome,
  type MacroDeleteResult,
  type MacroExportResult,
  type MacroResult,
  type MacroRunOutcome,
  type MacroTarget,
} from "../shared/macros.js";
import {
  scheduleIdSchema,
  scheduleInputSchema,
  scheduleUpdateSchema,
  type Schedule,
  type ScheduleDeleteResult,
  type ScheduleResult,
} from "../shared/schedules.js";
import { screenKey, type BroadcastOutcome, type ScreenEvent } from "../shared/screen.js";
import type { ConnectActionOutcome, ConnectAdbInfo, QrPairResult } from "../shared/connect.js";
import type {
  EmulatorCreateResult,
  EmulatorInfo,
  FastbootIdentifyResult,
  FastbootRebootResult,
  PullFolderResult,
  RescueActionResult,
  SdcardListResult,
  ChooseFolderResult,
  SpeechInfo,
} from "../shared/rescue.js";
import { resolveAdbPath } from "./adb-path.js";
import { createAdbRunner, createAdbSpawner, listDevices, type AdbRunner, type AdbSpawner } from "./adb.js";
import { loadConfig, readPathEnv } from "./config.js";
import { ControlManager } from "./control.js";
import {
  buildEmulatorInfo,
  readInstalledImages,
  resolveSdkRoot,
  resolveSdkTools,
} from "./emulator.js";
import { RescueService } from "./rescue/service.js";
import { detectSpeech, speakText } from "./speech.js";
import { WifiReconnector } from "./wifi-reconnect.js";
import { nodeWifiDeviceFile, WifiDeviceStore } from "./wifi-store.js";
import { listMdnsServices } from "./connect/mdns.js";
import { pairWithQr } from "./connect/pair-qr.js";
import { connectManual as connectWifiManual, switchWiredToWifi } from "./connect/switch-wifi.js";
import { detectUsbDevices } from "./connect/usb.js";
import { AgentHub, type AdminControl } from "./agents/hub.js";
import { createCameraBackends } from "./camera/factory.js";
import { resolveWindowsCameraHelperPath } from "./camera/windows-helper.js";
import { registerWindowsCameraHelper } from "./camera/register.js";
import { CameraManager } from "./camera/manager.js";
import { DEFAULT_ONBOARDING_PROGRESS, onboardingProgressSchema, type OnboardingProgress } from "../shared/onboarding.js";
import { nodeSettingsFile, SettingsStore } from "./settings-store.js";
import { NamedTokenStore } from "./agents/named-tokens.js";
import { PermissionStore } from "./agents/permission-store.js";
import { TokenStore, type TokenCipher } from "./agents/store.js";
import type { ClientEnv, ClientPlatform, McpConnection } from "./clients/clients.js";
import { actionLogInfo, clearActionLog } from "./action-log.js";
import { DEFAULT_APP_SETTINGS, appSettingsSchema, type AppSettings } from "../shared/settings.js";
import {
  configureClients,
  detectClients,
  nodeConfigureFs,
  previewClient,
  removeClients,
  type ClientInfo,
  type ClientResult,
} from "./clients/configure.js";
import { forwardFile, ForwardStore } from "./forwards.js";
import { GameProfileStore, nodeGameProfileFiles } from "./games/store.js";
import { MacroStore, nodeMacroFiles } from "./macros/store.js";
import { nodeScheduleFile, ScheduleStore } from "./macros/schedule-store.js";
import { MacroScheduler } from "./macros/scheduler.js";
import { startMcpHttp } from "./mcp/http.js";
import { buildMcpServer } from "./mcp/tools.js";
import { installPlatformTools } from "./platform-tools/install.js";
import { downloadedAdbPath } from "./platform-tools/paths.js";
import { hasAcceptedTerms, rememberTermsAcceptance } from "./platform-tools/terms.js";
import { ScreenManager } from "./screens.js";
import { parseForegroundApp } from "./screen-state.js";
import { fetchGitHubReleaseVersions } from "./updates/github.js";
import { detectPackageManager } from "./updates/package-manager.js";
import { UpdateService } from "./updates/service.js";
import { UpdateSettingsStore, nodeUpdateSettingsFile } from "./updates/settings-store.js";
import {
  broadcastRequestSchema,
  cameraSettingsSchema,
  captureResultSchema,
  clientPreviewRequestSchema,
  configureClientsSchema,
  copyTextSchema,
  createMacroSchema,
  emulatorCreateSchema,
  fastbootIdentifySchema,
  fastbootRebootSchema,
  macroTargetAtSchema,
  namedTokenIdSchema,
  orientationRequestSchema,
  permissionAnswerSchema,
  popoutAlwaysOnTopSchema,
  popoutStageSchema,
  promptIdSchema,
  pullFolderSchema,
  rescueSerialSchema,
  roomIdSchema,
  runMacroManySchema,
  runMacroSchema,
  screenInputSchema,
  screenQualitySchema,
  serialSchema,
  speakSchema,
  stageFullscreenSchema,
  tokenNameSchema,
  updateMacroSchema,
  wifiDeviceAddressRequestSchema,
  wifiDeviceEnabledSchema,
  wifiPairSchema,
  qrPairSchema,
  manualConnectSchema,
  connectSerialSchema,
} from "./validate.js";

/** Longest side of screenshots agents get, in pixels. */
const SCREENSHOT_MAX_SIDE = 1280;
/** Pauses and resumes every agent, from anywhere. */
const PAUSE_SHORTCUT = "CommandOrControl+Alt+P";

const config = loadConfig();
const dataDir = app.getPath("userData");
const settingsStore = new SettingsStore(nodeSettingsFile(join(dataDir, "settings.json")));
let appSettings: AppSettings = settingsStore.get();
const speechDetection = detectSpeech({
  platform: process.platform,
  pathEnv: readPathEnv(),
  exists: (path) => existsSync(path),
});
let hub: AgentHub;
const macroStore = new MacroStore(nodeMacroFiles(join(dataDir, "macros")));
const scheduleStore = new ScheduleStore(nodeScheduleFile(join(dataDir, "schedules.json")));
const gameStore = new GameProfileStore(nodeGameProfileFiles(join(dataDir, "games")));
const adbLookup = { platform: process.platform, homeDir: homedir(), exists: existsSync, userDataDir: dataDir };
let adbPath = resolveAdbPath(config, adbLookup);
let directRunAdb = createAdbRunner(adbPath);
let directSpawnAdb = createAdbSpawner(adbPath);
/** Delegates pick up a downloaded adb after it is installed, without a restart. */
const runAdb: AdbRunner = (args, options) => directRunAdb(args, options);
const spawnAdb: AdbSpawner = (args) => directSpawnAdb(args);
const clientPlatform: ClientPlatform =
  process.platform === "win32" || process.platform === "darwin" ? process.platform : "linux";
const clientEnv: ClientEnv = {
  homeDir: homedir(),
  appData: config.appData,
  localAppData: config.localAppData,
};

const serverPath = app.isPackaged
  ? join(process.resourcesPath, "scrcpy-server")
  : join(app.getAppPath(), "resources", "scrcpy-server");

function sendToWindows(event: ScreenEvent): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.screenEvent, event);
  }
}

function sendControlState(state: ControlState): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.controlState, state);
  }
}

const control = new ControlManager(sendControlState);

/** Screen errors feed the health view's last error, then go on to the window. */
function handleScreenEvent(event: ScreenEvent): void {
  if (event.kind === "status") {
    if (event.status === "error") {
      hub.noteDeviceError(event.serial, event.message ?? "The screen stopped.");
    } else if (event.status === "running" && event.display === "main") {
      hub.clearDeviceError(event.serial);
    }
  }
  if (event.kind === "config") {
    updatePopoutAspect(event.serial, event.display, event.width, event.height);
  }
  sendToWindows(event);
}

const forwards = new ForwardStore(forwardFile(join(dataDir, "forwards.json")));

const screens = new ScreenManager(
  {
    runAdb,
    spawnAdb,
    connect: (port) => createConnection({ host: "127.0.0.1", port }),
    serverPath,
    serverVersion: scrcpyServer.version,
    log: (line) => console.error(line),
    forwards,
  },
  {
    emit: handleScreenEvent,
    // Only reached after the user pressed copy or cut in a screen: clipboard autosync is off.
    onDeviceClipboard: (_serial, text) => {
      clipboard.writeText(text).catch((error: unknown) => console.error("Could not write the PC clipboard:", error));
    },
  },
);
screens.setVideoOptions(appSettings.video);

function sendCameraEvent(event: CameraEvent): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.cameraEvent, event);
  }
}

const cameraHelperPath = resolveWindowsCameraHelperPath({
  packaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  appPath: app.getAppPath(),
});

const cameraBackends = createCameraBackends({
  platform: process.platform,
  osRelease: release(),
  pathEnv: readPathEnv(),
  exists: (path) => existsSync(path),
  windowsHelperPath: cameraHelperPath,
});

const camera = new CameraManager({
  runAdb,
  spawnAdb,
  connect: (port) => createConnection({ host: "127.0.0.1", port }),
  serverPath,
  serverVersion: scrcpyServer.version,
  virtualCamera: cameraBackends.virtualCamera,
  audioSink: cameraBackends.audioSink,
  emit: sendCameraEvent,
  forwards,
  log: (line) => console.error(line),
  platform: process.platform,
  cameraBaseName: appSettings.audio.cameraName,
  micBaseName: appSettings.audio.micName,
});

function sendUpdateState(state: UpdateState): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.updatesEvent, state);
  }
}

const updateService = new UpdateService({
  currentVersion: app.getVersion(),
  packaged: app.isPackaged,
  settingsStore: new UpdateSettingsStore(nodeUpdateSettingsFile(join(dataDir, "update-settings.json"))),
  detectManaged: () =>
    detectPackageManager({
      platform: process.platform,
      execPath: process.execPath,
      resourcesPath: process.resourcesPath,
      readTextFile: (path) => {
        try {
          return existsSync(path) ? readFileSync(path, "utf8") : undefined;
        } catch {
          return undefined;
        }
      },
    }),
  updater: {
    configure: (settings) => {
      autoUpdater.autoDownload = true;
      autoUpdater.autoInstallOnAppQuit = false;
      autoUpdater.autoRunAppAfterInstall = true;
      autoUpdater.allowPrerelease = settings.channel === "preview";
      autoUpdater.logger = null;
    },
    on: (handlers) => {
      autoUpdater.on("checking-for-update", () => handlers.checking());
      autoUpdater.on("update-available", (info) => handlers.updateAvailable(info.version));
      autoUpdater.on("update-not-available", () => handlers.notAvailable());
      autoUpdater.on("download-progress", (progress) => handlers.progress(progress.percent));
      autoUpdater.on("update-downloaded", (info) => handlers.downloaded(info.version));
      autoUpdater.on("error", (error) => handlers.error(error));
    },
    check: async () => {
      const result = await autoUpdater.checkForUpdates();
      if (result?.downloadPromise != null) {
        // The error event already reports download failures; keep the rejection from going unhandled.
        void result.downloadPromise.catch(() => undefined);
      }
    },
    quitAndInstall: () => {
      autoUpdater.quitAndInstall();
    },
  },
  fetchVersions: fetchGitHubReleaseVersions,
  sendState: sendUpdateState,
  log: (line) => console.error(line),
});

/** Only our own windows' top frames may talk to the hub. */
function isTrusted(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return BrowserWindow.fromWebContents(event.sender) !== null && event.senderFrame === event.sender.mainFrame;
}

function loadRenderer(window: BrowserWindow, query?: Record<string, string>): void {
  if (!app.isPackaged && config.rendererDevUrl !== undefined) {
    const url = new URL(config.rendererDevUrl);
    if (query !== undefined) {
      for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    }
    void window.loadURL(url.toString());
  } else if (query === undefined) {
    void window.loadFile(join(import.meta.dirname, "../renderer/index.html"));
  } else {
    void window.loadFile(join(import.meta.dirname, "../renderer/index.html"), { query });
  }
}

function createWindow(query?: Record<string, string>): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: "Ghosthands",
    backgroundColor: "#0f1115",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Agents get screenshots from this window, so it keeps decoding while minimised.
      backgroundThrottling: false,
    },
  });

  window.once("ready-to-show", () => window.show());
  window.on("enter-full-screen", () => {
    if (!window.isDestroyed()) window.webContents.send(IPC.stageFullscreenChanged, true);
  });
  window.on("leave-full-screen", () => {
    if (!window.isDestroyed()) window.webContents.send(IPC.stageFullscreenChanged, false);
  });

  // Links open in the user's browser, never inside the app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  loadRenderer(window, query);
  return window;
}

interface PopoutEntry {
  readonly window: BrowserWindow;
  readonly serial: string;
  readonly display: string;
}

const popoutWindows = new Map<string, PopoutEntry>();

function sendPopoutEvent(event: PopoutStageEvent): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.stagePopoutChanged, event);
  }
}

function popoutAspect(serial: string, display: string): number {
  const size = screens.size(serial, display);
  if (size !== undefined && size.width > 0 && size.height > 0) return size.width / size.height;
  return 1080 / 2400;
}

function updatePopoutAspect(serial: string, display: string, width: number, height: number): void {
  const entry = popoutWindows.get(screenKey(serial, display));
  if (entry === undefined || entry.window.isDestroyed()) return;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
  entry.window.setAspectRatio(width / height);
}

/** A small separate frameless window that only shows one device screen. The main window keeps the session alive. */
function createPopoutWindow(serial: string, display: string): BrowserWindow {
  const key = screenKey(serial, display);
  const existing = popoutWindows.get(key);
  if (existing !== undefined && !existing.window.isDestroyed()) {
    existing.window.focus();
    return existing.window;
  }
  const aspect = popoutAspect(serial, display);
  const landscape = aspect > 1;
  const height = Math.max(220, landscape ? Math.round(720 / aspect) : 800);
  const width = Math.max(220, landscape ? 720 : Math.round(800 * aspect));
  const window = new BrowserWindow({
    width,
    height,
    minWidth: 220,
    minHeight: 220,
    frame: false,
    maximizable: false,
    fullscreenable: false,
    title: `Ghosthands stage · ${serial}`,
    backgroundColor: "#0f1115",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  window.setAspectRatio(aspect);
  popoutWindows.set(key, { window, serial, display });
  window.once("ready-to-show", () => window.show());
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });
  window.on("closed", () => {
    const current = popoutWindows.get(key);
    if (current?.window === window) popoutWindows.delete(key);
    sendPopoutEvent({ serial, display, open: false });
  });
  sendPopoutEvent({ serial, display, open: true });
  loadRenderer(window, { popout: "1", serial, display });
  return window;
}

ipcMain.handle(IPC.listDevices, async (event): Promise<DeviceListResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  try {
    return { ok: true, devices: await listDevices(runAdb) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle(IPC.onboardingGet, (event): OnboardingProgress =>
  isTrusted(event)
    ? settingsStore.onboarding()
    : { ...DEFAULT_ONBOARDING_PROGRESS, setupSteps: [], tourSteps: [], seenModeTours: [] },
);

ipcMain.handle(IPC.onboardingSet, (event, raw: unknown): OnboardingProgress => {
  if (!isTrusted(event)) {
    return { ...DEFAULT_ONBOARDING_PROGRESS, setupSteps: [], tourSteps: [], seenModeTours: [] };
  }
  const parsed = onboardingProgressSchema.safeParse(raw);
  if (!parsed.success) return settingsStore.onboarding();
  try {
    return settingsStore.setOnboarding(parsed.data);
  } catch (error) {
    console.error("Could not save onboarding progress:", error);
    return settingsStore.onboarding();
  }
});

const adbDownloadSchema = z.boolean();
let installingPlatformTools = false;

function refreshAdbPath(): void {
  adbPath = resolveAdbPath(config, adbLookup);
  directRunAdb = createAdbRunner(adbPath);
  directSpawnAdb = createAdbSpawner(adbPath);
}

ipcMain.handle(IPC.adbSetup, (event): AdbSetupInfo => {
  if (!isTrusted(event)) return { supported: false, termsAccepted: false, installed: false, platform: "unknown" };
  return {
    supported: process.platform === "win32",
    termsAccepted: hasAcceptedTerms(dataDir),
    installed: existsSync(downloadedAdbPath(dataDir)),
    platform: process.platform,
  };
});

ipcMain.handle(IPC.adbDownload, async (event, rawAcceptTerms: unknown): Promise<AdbDownloadResult> => {
  const acceptTerms = adbDownloadSchema.safeParse(rawAcceptTerms);
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  if (!acceptTerms.success) return { ok: false, error: "Not allowed." };
  if (process.platform !== "win32") {
    return {
      ok: false,
      error: "Automatic download works on Windows 10 and Windows 11. On Linux, install Android platform tools yourself, or set ADB_PATH.",
    };
  }
  if (acceptTerms.data) {
    try {
      rememberTermsAcceptance(dataDir);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  } else if (!hasAcceptedTerms(dataDir)) {
    return { ok: false, error: "Google's terms haven't been accepted yet. Accept them to download platform-tools." };
  }
  if (installingPlatformTools) {
    return { ok: false, error: "A platform-tools download is already running. Wait for it to finish." };
  }
  installingPlatformTools = true;
  try {
    await installPlatformTools({ userDataDir: dataDir });
    refreshAdbPath();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    installingPlatformTools = false;
  }
});

function optionalRoom(raw: unknown): { readonly success: true; readonly data: string | undefined } | { readonly success: false } {
  return roomIdSchema.optional().safeParse(raw ?? undefined);
}

ipcMain.handle(IPC.startScreen, (event, rawSerial: unknown, rawDisplay: unknown) => {
  const serial = serialSchema.safeParse(rawSerial);
  const display = optionalRoom(rawDisplay);
  if (!isTrusted(event) || !serial.success || !display.success) return;
  if (!existsSync(serverPath)) {
    sendToWindows({
      serial: serial.data,
      display: display.data ?? "main",
      kind: "status",
      status: "error",
      message: "scrcpy-server is missing. Run pnpm fetch:scrcpy, then try again.",
    });
    return;
  }
  screens.start(serial.data, display.data);
});

ipcMain.handle(IPC.stopScreen, (event, rawSerial: unknown, rawDisplay: unknown) => {
  const serial = serialSchema.safeParse(rawSerial);
  const display = optionalRoom(rawDisplay);
  if (!isTrusted(event) || !serial.success || !display.success) return;
  screens.stop(serial.data, display.data);
});

ipcMain.handle(IPC.screenQuality, (event, raw: unknown) => {
  if (!isTrusted(event)) return;
  const parsed = screenQualitySchema.safeParse(raw);
  if (!parsed.success) return;
  screens.setQuality(parsed.data.serial, parsed.data.display, parsed.data.quality);
});

ipcMain.on(IPC.screenInput, (event, rawSerial: unknown, rawInput: unknown, rawDisplay: unknown) => {
  const serial = serialSchema.safeParse(rawSerial);
  const input = screenInputSchema.safeParse(rawInput);
  const display = optionalRoom(rawDisplay);
  if (!isTrusted(event) || !serial.success || !input.success || !display.success) return;
  hub.noteUserInput(serial.data);
  if (input.data.kind === "clipboard" && input.data.action === "paste") {
    // The PC clipboard is read here, in main, and only for the user's own paste.
    clipboard
      .readText()
      .then((text) => screens.paste(serial.data, text, display.data))
      .catch((error: unknown) => console.error("Could not read the PC clipboard:", error));
    return;
  }
  screens.input(serial.data, input.data, display.data);
});

ipcMain.handle(IPC.screenBroadcast, async (event, raw: unknown): Promise<BroadcastOutcome> => {
  if (!isTrusted(event)) return { results: [] };
  const parsed = broadcastRequestSchema.safeParse(raw);
  if (!parsed.success) return { results: [] };
  const targets = parsed.data.targets.map((target) => ({
    serial: target.serial,
    ...(target.display === undefined ? {} : { display: target.display }),
  }));
  return hub.broadcastInputAsUser(targets, parsed.data.input);
});

const healthCheckSchema = z.object({ serial: serialSchema.optional() }).strict();

ipcMain.handle(IPC.healthCheck, async (event, raw: unknown): Promise<DeviceHealth[]> => {
  if (!isTrusted(event)) return [];
  const parsed = healthCheckSchema.safeParse(raw ?? {});
  if (!parsed.success) return [];
  try {
    return await hub.healthForUser(parsed.data.serial);
  } catch (error) {
    console.error("Could not check device health:", error);
    return [];
  }
});

// ---- Control modes, highlights and pop-out stage ----

ipcMain.handle(IPC.controlState, (event): ControlState => (isTrusted(event) ? control.snapshot() : { devices: [] }));

ipcMain.handle(IPC.controlSet, (event, raw: unknown): ControlState => {
  if (!isTrusted(event)) return { devices: [] };
  const parsed = controlSetRequestSchema.safeParse(raw);
  if (!parsed.success) return control.snapshot();
  return control.setMode(parsed.data);
});

ipcMain.handle(IPC.stagePopout, (event, raw: unknown): PopoutStageResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = popoutStageSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    createPopoutWindow(parsed.data.serial, parsed.data.display ?? "main");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.stagePopoutAlwaysOnTop, (event, raw: unknown): PopoutStageResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = popoutAlwaysOnTopSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const entry = popoutWindows.get(screenKey(parsed.data.serial, parsed.data.display ?? "main"));
  if (entry === undefined || entry.window.isDestroyed()) {
    return { ok: false, error: "That screen is not open in its own window." };
  }
  entry.window.setAlwaysOnTop(parsed.data.alwaysOnTop);
  return { ok: true };
});

ipcMain.handle(IPC.stageFullscreen, (event, raw: unknown) => {
  if (!isTrusted(event)) return;
  const parsed = stageFullscreenSchema.safeParse(raw);
  if (!parsed.success) return;
  const window = BrowserWindow.fromWebContents(event.sender);
  if (window !== null) window.setFullScreen(parsed.data);
});

ipcMain.handle(IPC.orientationState, (event, rawSerial: unknown): DeviceOrientation => {
  if (!isTrusted(event)) return "auto";
  const serial = serialSchema.safeParse(rawSerial);
  if (!serial.success) return "auto";
  return hub.orientationFor(serial.data);
});

ipcMain.handle(IPC.orientationSet, async (event, raw: unknown): Promise<OrientationResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = orientationRequestSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    const result = await hub.setOrientationAsUser(parsed.data.serial, parsed.data.orientation);
    return { ok: true, orientation: result.orientation };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

// Games mode is the user's own input, sent as a batch of mapped touches per animation frame.
ipcMain.on(IPC.gamesInput, (event, rawSerial: unknown, rawTouches: unknown) => {
  const serial = serialSchema.safeParse(rawSerial);
  const touches = gameTouchBatchSchema.safeParse(rawTouches);
  if (!isTrusted(event) || !serial.success || !touches.success) return;
  hub.noteUserInput(serial.data);
  for (const touch of touches.data) {
    screens.input(serial.data, {
      kind: "touch",
      action: touch.action,
      x: touch.x,
      y: touch.y,
      pointerId: touch.pointerId,
    });
  }
});

void app.whenReady().then(() => {
  void forwards.cleanup(runAdb).catch((error: unknown) => console.error("Could not clean up adb forwards:", error));
  openTokens();
  scheduler.start();
  createWindow();
  updateService.start();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("will-quit", () => {
  updateService.stop();
  wifiReconnector.stop();
  scheduler.stop();
  camera.stopAll();
  screens.stopAll();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

// ---- Agents ----

function sendAgentsEvent(event: AgentsEvent): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.agentsEvent, event);
  }
}

ipcMain.handle(IPC.settingsGet, (event): AppSettings => (isTrusted(event) ? appSettings : DEFAULT_APP_SETTINGS));

ipcMain.handle(IPC.settingsSet, (event, raw: unknown): SettingsUpdateResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = appSettingsSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    appSettings = settingsStore.set(parsed.data);
    screens.setVideoOptions(appSettings.video);
    camera.setDeviceNames(appSettings.audio.cameraName, appSettings.audio.micName);
    return { ok: true, settings: appSettings };
  } catch (error) {
    return { ok: false, error: `Could not save settings: ${errorText(error)}` };
  }
});

ipcMain.handle(IPC.logsInfo, (event): ActionLogInfo | undefined => {
  if (!isTrusted(event)) return undefined;
  return actionLogInfo(actionLogFile);
});

ipcMain.handle(IPC.logsClear, (event): ActionLogClearResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  try {
    clearActionLog(actionLogFile);
    return { ok: true, info: actionLogInfo(actionLogFile) };
  } catch (error) {
    return { ok: false, error: `Could not clear the action log: ${errorText(error)}` };
  }
});

const tokenFile = join(dataDir, "token");
const namedTokenFile = join(dataDir, "named-tokens.json");
const permissionsFile = join(dataDir, "permissions.json");
const logDir = join(dataDir, "logs");
const actionLogFile = join(logDir, "actions.jsonl");

let tokens: TokenStore | undefined;
let namedTokensStore: NamedTokenStore | undefined;

function secureTokenCipher(): TokenCipher | undefined {
  return safeStorage.isEncryptionAvailable()
    ? {
        encrypt: (text) => safeStorage.encryptString(text),
        decrypt: (encrypted) => safeStorage.decryptString(encrypted),
      }
    : undefined;
}

function openNamedTokens(): NamedTokenStore {
  if (namedTokensStore !== undefined) return namedTokensStore;
  namedTokensStore = new NamedTokenStore(
    {
      read: () => (existsSync(namedTokenFile) ? readFileSync(namedTokenFile) : undefined),
      write: (data, mode) => {
        mkdirSync(dataDir, { recursive: true });
        writeFileSync(namedTokenFile, data, { mode });
      },
    },
    secureTokenCipher(),
  );
  return namedTokensStore;
}

/** Opens (and on first start creates) the shared token and named tokens after the app is ready. */
function openTokens(): TokenStore {
  if (tokens !== undefined) return tokens;
  openNamedTokens();
  tokens = new TokenStore(
    {
      read: () => (existsSync(tokenFile) ? readFileSync(tokenFile) : undefined),
      write: (data, mode) => {
        mkdirSync(dataDir, { recursive: true });
        writeFileSync(tokenFile, data, { mode });
      },
    },
    secureTokenCipher(),
  );
  return tokens;
}

function tokenStorage(): TokenStorage {
  return tokens?.storage ?? "plain";
}

const permissionStore = new PermissionStore({
  read: () => (existsSync(permissionsFile) ? readFileSync(permissionsFile, "utf8") : undefined),
  write: (text) => {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(permissionsFile, text, { encoding: "utf8", mode: 0o600 });
  },
});

const wifiStore = new WifiDeviceStore(nodeWifiDeviceFile(join(dataDir, "wifi-devices.json")));

let handleWifiConnected: (serial: string) => void = () => undefined;
let handleTokenCreated: () => void = () => undefined;
let handleTokenRevoked: (name: string) => void = () => undefined;

async function pickRescueFolder(): Promise<ChooseFolderResult> {
  const parent = BrowserWindow.getFocusedWindow();
  const options = {
    title: "Choose a folder for copied phone files",
    properties: ["openDirectory", "createDirectory"] as ("openDirectory" | "createDirectory")[],
  };
  const picked = parent === null ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(parent, options);
  const chosen = picked.filePaths[0];
  if (picked.canceled || chosen === undefined) {
    return { ok: false, error: "No folder was chosen.", cancelled: true };
  }
  return { ok: true, path: chosen };
}

const rescueService = new RescueService({
  runAdb,
  getAdbPath: () => adbPath,
  platform: process.platform,
  sdk: () => sdkToolsForCurrentPlatform(),
  speech: {
    info: speechDetection.info,
    speak: (text) => speakText(speechDetection, text),
  },
  chooseFolder: pickRescueFolder,
  onWifiConnected: (serial) => handleWifiConnected(serial),
  wifi: {
    list: () => wifiStore.list(),
    setEnabled: (address, enabled) => setWifiEnabledForAction(address, enabled),
    forget: (address) => forgetWifiForAction(address),
  },
  log: (line) => console.error(line),
});

const adminControl: AdminControl = {
  token: () => openTokens().token,
  regenerateToken: () => {
    openTokens().regenerate();
  },
  listNamedTokens: () => openNamedTokens().metadata(),
  createNamedToken: (name) => {
    try {
      const token = openNamedTokens().create(name);
      handleTokenCreated();
      return { ok: true, token };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  },
  revokeNamedToken: (id) => {
    const removed = openNamedTokens().revoke(id);
    if (removed !== undefined) handleTokenRevoked(removed.name);
  },
};

hub = new AgentHub({
  screens,
  runAdb,
  port: config.mcpPort,
  tokenStored: tokenStorage,
  send: sendAgentsEvent,
  appendLog: (line) => {
    try {
      mkdirSync(logDir, { recursive: true });
      appendFileSync(actionLogFile, `${line}\n`, "utf8");
    } catch (error) {
      console.error("Could not write the action log:", error);
    }
  },
  screenshotMaxSide: SCREENSHOT_MAX_SIDE,
  macros: macroStore,
  permissionStore,
  namedTokens: () => namedTokensStore?.metadata() ?? [],
  apkStat: (path) => {
    try {
      const stat = statSync(path);
      return { isFile: stat.isFile(), size: stat.size };
    } catch {
      return undefined;
    }
  },
  speak: (text) => speakText(speechDetection, text),
  camera: {
    state: () => camera.state(),
    info: () => camera.info(),
    start: (settings, startedBy) => camera.start(settings, startedBy),
    stop: () => camera.stop(),
  },
  rescue: rescueService,
  admin: adminControl,
  control,
});

handleTokenCreated = () => hub.notifyState();
handleTokenRevoked = (name) => hub.revokeNamedToken(name);

const wifiReconnector = new WifiReconnector({
  runAdb,
  store: wifiStore,
  onError: (address, message) => hub.noteDeviceError(address, message),
  onConnected: (address) => hub.clearDeviceError(address),
  log: (line) => console.error(line),
});

handleWifiConnected = (serial) => {
  wifiStore.remember(serial);
  hub.clearDeviceError(serial);
  wifiReconnector.retryNow(serial);
};

ipcMain.handle(IPC.wifiDevices, (event): WifiDevice[] => (isTrusted(event) ? wifiStore.list() : []));

ipcMain.handle(IPC.wifiDeviceEnabled, (event, raw: unknown): WifiDevice[] => {
  if (!isTrusted(event)) return [];
  const parsed = wifiDeviceEnabledSchema.safeParse(raw);
  if (!parsed.success) return [];
  const updated = wifiStore.setEnabled(parsed.data.address, parsed.data.enabled);
  if (updated === undefined) return wifiStore.list();
  if (updated.enabled) wifiReconnector.retryNow(updated.address);
  else wifiReconnector.cancel(updated.address);
  return wifiStore.list();
});

ipcMain.handle(IPC.wifiDeviceForget, (event, raw: unknown): WifiDevice[] => {
  if (!isTrusted(event)) return [];
  const parsed = wifiDeviceAddressRequestSchema.safeParse(raw);
  if (!parsed.success) return [];
  wifiStore.remove(parsed.data.address);
  wifiReconnector.cancel(parsed.data.address);
  return wifiStore.list();
});

function rememberWifiDevice(address: string): void {
  try {
    wifiStore.remember(address);
    hub.clearDeviceError(address);
    wifiReconnector.retryNow(address);
  } catch (error) {
    console.error("Could not remember the Wi-Fi device:", error);
  }
}

function setWifiEnabledForAction(address: string, enabled: boolean): WifiDevice[] {
  const updated = wifiStore.setEnabled(address, enabled);
  if (updated !== undefined) {
    if (updated.enabled) wifiReconnector.retryNow(updated.address);
    else wifiReconnector.cancel(updated.address);
  }
  return wifiStore.list();
}

function forgetWifiForAction(address: string): WifiDevice[] {
  wifiStore.remove(address);
  wifiReconnector.cancel(address);
  return wifiStore.list();
}

ipcMain.handle(IPC.connectAdbInfo, async (event): Promise<ConnectAdbInfo> => {
  if (!isTrusted(event)) return { adbPath: "", platform: "unknown", error: "Not allowed." };
  try {
    const version = (await runAdb(["version"], { timeoutMs: 4000 })).toString("utf8").trim();
    return {
      adbPath,
      platform: process.platform,
      ...(version === "" ? {} : { version }),
    };
  } catch (error) {
    return { adbPath, platform: process.platform, error: errorText(error) };
  }
});

ipcMain.handle(IPC.connectUsbDevices, async (event) => {
  if (!isTrusted(event)) return { ok: false as const, error: "Not allowed.", raw: "" };
  return detectUsbDevices({ platform: process.platform });
});

ipcMain.handle(IPC.connectMdnsServices, async (event) => {
  if (!isTrusted(event)) return { ok: false as const, error: "Not allowed.", raw: "" };
  return listMdnsServices(runAdb);
});

ipcMain.handle(IPC.connectQrPair, async (event, raw: unknown): Promise<QrPairResult> => {
  if (!isTrusted(event)) return { status: "error", error: "Not allowed." };
  const parsed = qrPairSchema.safeParse(raw);
  if (!parsed.success) return { status: "error", error: firstIssue(parsed.error) };
  try {
    return await pairWithQr(runAdb, parsed.data, { remember: rememberWifiDevice });
  } catch (error) {
    return { status: "error", error: errorText(error) };
  }
});

ipcMain.handle(IPC.connectSwitchWifi, async (event, raw: unknown): Promise<ConnectActionOutcome> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = connectSerialSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    return await switchWiredToWifi(runAdb, parsed.data.serial, { remember: rememberWifiDevice });
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.connectManual, async (event, raw: unknown): Promise<ConnectActionOutcome> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = manualConnectSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    return await connectWifiManual(runAdb, parsed.data.address, { remember: rememberWifiDevice });
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

const scheduler = new MacroScheduler({
  store: scheduleStore,
  isPaused: () => hub.isPaused(),
  now: () => new Date(),
  log: (line) => console.error(`[scheduler] ${line}`),
  run: async (schedule) => {
    const outcome = await hub.runMacroManyAsUser(
      schedule.serials.map((serial) => ({ serial })),
      schedule.macroId,
    );
    if (!outcome.ok) throw new Error(outcome.error);
    const failures = outcome.results
      .filter((item) => !item.ok)
      .map((item) => {
        const failed = item.result?.failedStep;
        const reason =
          item.error ??
          (failed === undefined ? "stopped early" : `step ${failed.index} (${failed.kind}): ${failed.error}`);
        return `${item.serial}: ${reason}`;
      });
    if (failures.length > 0) throw new Error(failures.join("; "));
  },
});

ipcMain.handle(IPC.agentsState, (event) => (isTrusted(event) ? hub.state() : undefined));

ipcMain.handle(IPC.agentsToken, (event) => (isTrusted(event) ? openTokens().token : undefined));

ipcMain.handle(IPC.regenerateToken, (event) => {
  if (isTrusted(event)) openTokens().regenerate();
});

ipcMain.handle(IPC.namedTokens, (event) => (isTrusted(event) ? openNamedTokens().list() : []));

ipcMain.handle(IPC.createNamedToken, (event, rawName: unknown) => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const name = tokenNameSchema.safeParse(rawName);
  if (!name.success) return { ok: false, error: firstIssue(name.error) };
  try {
    const token = openNamedTokens().create(name.data);
    hub.notifyState();
    return { ok: true, token };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.revokeNamedToken, (event, rawId: unknown) => {
  if (!isTrusted(event)) return;
  const id = namedTokenIdSchema.safeParse(rawId);
  if (!id.success) return;
  const removed = openNamedTokens().revoke(id.data);
  if (removed !== undefined) hub.revokeNamedToken(removed.name);
});

ipcMain.handle(IPC.revokePermission, (event, rawId: unknown) => {
  if (!isTrusted(event)) return;
  const id = promptIdSchema.safeParse(rawId);
  if (id.success) hub.revokePermission(id.data);
});

ipcMain.handle(IPC.setPaused, (event, paused: unknown) => {
  if (isTrusted(event) && typeof paused === "boolean") hub.setPaused(paused);
});

ipcMain.on(IPC.answerPermission, (event, rawId: unknown, rawAnswer: unknown) => {
  const id = promptIdSchema.safeParse(rawId);
  const answer = permissionAnswerSchema.safeParse(rawAnswer);
  if (isTrusted(event) && id.success && answer.success) hub.answerPermission(id.data, answer.data);
});

ipcMain.on(IPC.captureResult, (event, raw: unknown) => {
  const result = captureResultSchema.safeParse(raw);
  if (isTrusted(event) && result.success) hub.captureResult(result.data);
});

ipcMain.handle(IPC.copyText, async (event, raw: unknown) => {
  const text = copyTextSchema.safeParse(raw);
  if (isTrusted(event) && text.success) await clipboard.writeText(text.data);
});

function mcpConnection(): McpConnection {
  return {
    url: `http://127.0.0.1:${config.mcpPort}/mcp`,
    token: openTokens().token,
  };
}

ipcMain.handle(IPC.clientsList, (event): ClientInfo[] => {
  if (!isTrusted(event)) return [];
  return detectClients({
    platform: clientPlatform,
    env: clientEnv,
    fs: nodeConfigureFs,
    connection: mcpConnection(),
  });
});

ipcMain.handle(IPC.clientsConfigure, (event, rawIds: unknown): ClientResult[] => {
  if (!isTrusted(event)) return [];
  const ids = configureClientsSchema.safeParse(rawIds);
  if (!ids.success) return [];
  return configureClients(ids.data, {
    platform: clientPlatform,
    env: clientEnv,
    fs: nodeConfigureFs,
    connection: mcpConnection(),
  });
});

ipcMain.handle(IPC.clientsRemove, (event, rawIds: unknown): ClientResult[] => {
  if (!isTrusted(event)) return [];
  const ids = configureClientsSchema.safeParse(rawIds);
  if (!ids.success) return [];
  return removeClients(ids.data, {
    platform: clientPlatform,
    env: clientEnv,
    fs: nodeConfigureFs,
    connection: mcpConnection(),
  });
});

ipcMain.handle(IPC.clientsPreview, (event, raw: unknown): ClientConfigPreview => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = clientPreviewRequestSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return previewClient(parsed.data.id, parsed.data.action, {
    platform: clientPlatform,
    env: clientEnv,
    fs: nodeConfigureFs,
    connection: mcpConnection(),
  });
});

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (issue === undefined) return "Not allowed.";
  const path = issue.path.map(String).join(".");
  return path === "" ? issue.message : `${path}: ${issue.message}`;
}

ipcMain.handle(IPC.macrosList, (event): Macro[] => {
  if (!isTrusted(event)) return [];
  try {
    return hub.listMacros();
  } catch (error) {
    console.error("Could not list macros:", error);
    return [];
  }
});

ipcMain.handle(IPC.macrosCreate, (event, raw: unknown): MacroResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = createMacroSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    return { ok: true, macro: hub.saveMacro("user", parsed.data.name, parsed.data.steps) };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.macrosUpdate, (event, raw: unknown): MacroResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = updateMacroSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    const patch = {
      ...(parsed.data.name === undefined ? {} : { name: parsed.data.name }),
      ...(parsed.data.steps === undefined ? {} : { steps: parsed.data.steps }),
    };
    return { ok: true, macro: hub.updateMacro(parsed.data.id, patch) };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.macrosDelete, (event, raw: unknown): MacroDeleteResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const id = macroIdSchema.safeParse(raw);
  if (!id.success) return { ok: false, error: "That macro id is not valid." };
  try {
    return hub.deleteMacro(id.data)
      ? { ok: true }
      : { ok: false, error: "That macro is no longer saved. Refresh the list." };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.macrosRun, async (event, rawSerial: unknown, rawId: unknown, rawDisplay: unknown): Promise<MacroRunOutcome> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const raw = {
    serial: rawSerial,
    id: rawId,
    ...(rawDisplay === undefined || rawDisplay === null ? {} : { display: rawDisplay }),
  };
  const parsed = runMacroSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    const result = await hub.runMacroAsUser(parsed.data.serial, parsed.data.id, {}, parsed.data.display);
    return { ok: true, result };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(
  IPC.macrosRunMany,
  async (event, rawTargets: unknown, rawId: unknown): Promise<MacroBulkOutcome> => {
    if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
    const parsed = runMacroManySchema.safeParse({ targets: rawTargets, id: rawId });
    if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
    try {
      return await hub.runMacroManyAsUser(parsed.data.targets, parsed.data.id);
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  },
);

ipcMain.handle(IPC.roomsClose, (event, rawRoomId: unknown) => {
  if (!isTrusted(event)) return;
  const roomId = roomIdSchema.safeParse(rawRoomId);
  if (!roomId.success) return;
  hub.closeRoomAsUser(roomId.data);
});

ipcMain.handle(IPC.macrosTargetAt, async (event, rawSerial: unknown, rawPoint: unknown): Promise<MacroTarget | undefined> => {
  if (!isTrusted(event)) return undefined;
  const parsed = macroTargetAtSchema.safeParse({ serial: rawSerial, point: rawPoint });
  if (!parsed.success) return undefined;
  return hub.macroTargetAt(parsed.data.serial, parsed.data.point);
});

const macroFileFilters = [{ name: "Macro", extensions: ["json"] }];

ipcMain.handle(IPC.macrosImport, async (event): Promise<MacroResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parent = BrowserWindow.fromWebContents(event.sender);
  const options = { title: "Import macro", filters: macroFileFilters, properties: ["openFile" as const] };
  const picked = parent === null ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(parent, options);
  const file = picked.filePaths[0];
  if (picked.canceled || file === undefined) return { ok: false, error: "No file was chosen." };
  try {
    const text = readFileSync(file, "utf8");
    if (text.length > 1_000_000) {
      return { ok: false, error: "That file is too large. Macros are under 1 MB." };
    }
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return { ok: false, error: "That file is not JSON. Choose a macro JSON file exported from Ghosthands." };
    }
    return { ok: true, macro: hub.importMacro(raw) };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.macrosExport, async (event, rawId: unknown): Promise<MacroExportResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsedId = macroIdSchema.safeParse(rawId);
  if (!parsedId.success) return { ok: false, error: "That macro id is not valid." };
  let macro: Macro;
  try {
    macro = hub.exportMacro(parsedId.data);
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
  const baseName = macro.name.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || macro.id;
  const parent = BrowserWindow.fromWebContents(event.sender);
  const options = {
    title: "Export macro",
    defaultPath: `${baseName}.json`,
    filters: macroFileFilters,
  };
  const picked = parent === null ? await dialog.showSaveDialog(options) : await dialog.showSaveDialog(parent, options);
  if (picked.canceled || picked.filePath === "") {
    return { ok: false, error: "No file was chosen.", cancelled: true };
  }
  try {
    writeFileSync(picked.filePath, `${JSON.stringify(macro, null, 2)}\n`, "utf8");
    return { ok: true, path: picked.filePath };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.schedulesList, (event): Schedule[] => {
  if (!isTrusted(event)) return [];
  try {
    return scheduleStore.list();
  } catch (error) {
    console.error("Could not list schedules:", error);
    return [];
  }
});

ipcMain.handle(IPC.schedulesCreate, (event, raw: unknown): ScheduleResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = scheduleInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  if (!hub.listMacros().some((macro) => macro.id === parsed.data.macroId)) {
    return { ok: false, error: "No macro with that id. Refresh the macro list and choose one." };
  }
  try {
    const schedule = scheduleStore.create(parsed.data);
    scheduler.refresh();
    return { ok: true, schedule };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.schedulesUpdate, (event, raw: unknown): ScheduleResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = scheduleUpdateSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    const schedule = scheduleStore.setEnabled(parsed.data.id, parsed.data.enabled);
    scheduler.refresh();
    return { ok: true, schedule };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.schedulesDelete, (event, rawId: unknown): ScheduleDeleteResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const id = scheduleIdSchema.safeParse(rawId);
  if (!id.success) return { ok: false, error: "That schedule id is not valid." };
  try {
    const removed = scheduleStore.delete(id.data);
    scheduler.refresh();
    return removed
      ? { ok: true }
      : { ok: false, error: "That schedule is no longer saved. Refresh the list." };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

const UNAVAILABLE_INFO: CameraModeInfo = {
  virtualCamera: { available: false, backend: "unsupported", reason: "Not allowed." },
  virtualMic: { available: false, backend: "unsupported", reason: "Not allowed." },
};
const STOPPED_CAMERA_STATE: CameraModeState = { running: false, mic: false, phoneSpeaker: false };

ipcMain.handle(IPC.cameraInfo, async (event): Promise<CameraModeInfo> => {
  if (!isTrusted(event)) return UNAVAILABLE_INFO;
  try {
    return await camera.info();
  } catch (error) {
    const reason = errorText(error);
    return {
      virtualCamera: { available: false, backend: "unsupported", reason },
      virtualMic: { available: false, backend: "unsupported", reason },
    };
  }
});

ipcMain.handle(IPC.cameraState, (event): CameraModeState => (isTrusted(event) ? camera.state() : STOPPED_CAMERA_STATE));

ipcMain.handle(IPC.cameraList, async (event, rawSerial: unknown) => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const serial = serialSchema.safeParse(rawSerial);
  if (!serial.success) return { ok: false, error: "That device serial is not valid." };
  return camera.listCameras(serial.data);
});

ipcMain.handle(IPC.cameraStart, async (event, rawSettings: unknown) => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const settings = cameraSettingsSchema.safeParse(rawSettings);
  if (!settings.success) return { ok: false, error: firstIssue(settings.error) };
  if (!existsSync(serverPath)) {
    return { ok: false, error: "scrcpy-server is missing. Run pnpm fetch:scrcpy, then try again." };
  }
  try {
    await camera.start(settings.data);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.cameraStop, (event) => {
  if (isTrusted(event)) camera.stop();
});

const noInputSchema = z.undefined();

ipcMain.handle(IPC.cameraRegister, async (event, raw: unknown): Promise<CameraActionResult> => {
  if (!isTrusted(event) || !noInputSchema.safeParse(raw).success) return { ok: false, error: "Not allowed." };
  return registerWindowsCameraHelper({
    platform: process.platform,
    helperPath: cameraHelperPath,
    exists: (path) => existsSync(path),
  });
});

// ---- Updates ----

ipcMain.handle(IPC.updatesState, (event, raw: unknown): UpdateState => {
  if (!isTrusted(event) || !noInputSchema.safeParse(raw).success) return updateService.snapshot();
  return updateService.snapshot();
});

ipcMain.handle(IPC.updatesSettings, (event, raw: unknown): UpdateState => {
  if (!isTrusted(event)) return updateService.snapshot();
  const parsed = updateSettingsSchema.safeParse(raw);
  if (!parsed.success) return updateService.snapshot();
  return updateService.setSettings(parsed.data);
});

ipcMain.handle(IPC.updatesCheck, async (event, raw: unknown): Promise<UpdateState> => {
  if (!isTrusted(event) || !noInputSchema.safeParse(raw).success) return updateService.snapshot();
  try {
    return await updateService.checkNow();
  } catch (error) {
    console.error("[updates] check failed:", error instanceof Error ? error.name : "unknown error");
    return updateService.snapshot();
  }
});

ipcMain.handle(IPC.updatesRestart, (event, raw: unknown): UpdateActionResult => {
  if (!isTrusted(event) || !noInputSchema.safeParse(raw).success) return { ok: false, error: "Not allowed." };
  return updateService.restartToUpdate();
});

// ---- Games ----

const gameProfileFilters = [{ name: "Game profile", extensions: ["json"] }];

ipcMain.handle(IPC.gamesProfiles, (event): GameProfile[] => {
  if (!isTrusted(event)) return [];
  try {
    return gameStore.list();
  } catch (error) {
    console.error("Could not list game profiles:", error);
    return [];
  }
});

ipcMain.handle(IPC.gamesSaveProfile, (event, raw: unknown): GameProfileResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = gameProfileSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    return { ok: true, profile: gameStore.save(parsed.data) };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.gamesDeleteProfile, (event, rawPackage: unknown): GameProfileDeleteResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = gamePackageSchema.safeParse(rawPackage);
  if (!parsed.success) return { ok: false, error: "That is not a valid Android package name." };
  try {
    return gameStore.delete(parsed.data)
      ? { ok: true }
      : { ok: false, error: "That game profile is no longer saved. Refresh the list." };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.gamesImportProfile, async (event): Promise<GameProfileResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parent = BrowserWindow.fromWebContents(event.sender);
  const picked =
    parent === null
      ? await dialog.showOpenDialog({
          title: "Import game profile",
          filters: gameProfileFilters,
          properties: ["openFile"],
        })
      : await dialog.showOpenDialog(parent, {
          title: "Import game profile",
          filters: gameProfileFilters,
          properties: ["openFile"],
        });
  const file = picked.filePaths[0];
  if (picked.canceled || file === undefined) {
    return { ok: false, error: "No file was chosen.", cancelled: true };
  }
  try {
    const text = readFileSync(file, "utf8");
    if (text.length > 1_000_000) {
      return { ok: false, error: "That file is too large. Game profiles are under 1 MB." };
    }
    const profile = parseGameProfileJson(text);
    return { ok: true, profile: gameStore.save(profile) };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.gamesExportProfile, async (event, rawPackage: unknown): Promise<GameProfileExportResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = gamePackageSchema.safeParse(rawPackage);
  if (!parsed.success) return { ok: false, error: "That is not a valid Android package name." };
  let profile: GameProfile | undefined;
  try {
    profile = gameStore.get(parsed.data);
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
  if (profile === undefined) {
    return { ok: false, error: `There is no saved game profile for ${parsed.data}. Save it first.` };
  }
  const parent = BrowserWindow.fromWebContents(event.sender);
  const picked =
    parent === null
      ? await dialog.showSaveDialog({
          title: "Export game profile",
          defaultPath: `${profile.package}.json`,
          filters: gameProfileFilters,
        })
      : await dialog.showSaveDialog(parent, {
          title: "Export game profile",
          defaultPath: `${profile.package}.json`,
          filters: gameProfileFilters,
        });
  if (picked.canceled || picked.filePath === "") {
    return { ok: false, error: "No file was chosen.", cancelled: true };
  }
  try {
    writeFileSync(picked.filePath, serializeGameProfile(profile), "utf8");
    return { ok: true, path: picked.filePath };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.gamesForegroundApp, async (event, rawSerial: unknown): Promise<GameForegroundResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const serial = serialSchema.safeParse(rawSerial);
  if (!serial.success) return { ok: false, error: firstIssue(serial.error) };
  try {
    const output = await runAdb(["-s", serial.data, "shell", "dumpsys", "window"], { timeoutMs: 4000 });
    return { ok: true, package: parseForegroundApp(output.toString("utf8"))?.app };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

// ---- Rescue a phone with a dead screen ----

function sdkToolsForCurrentPlatform(): {
  readonly root: string | undefined;
  readonly tools: ReturnType<typeof resolveSdkTools>;
  readonly images: ReturnType<typeof readInstalledImages>;
} {
  const root = resolveSdkRoot(config, { platform: process.platform, homeDir: homedir(), exists: existsSync });
  const tools = root === undefined ? {} : resolveSdkTools(root, process.platform, existsSync);
  const images = root === undefined ? [] : readInstalledImages(root);
  return { root, tools, images };
}

ipcMain.handle(IPC.wifiPair, async (event, raw: unknown): Promise<RescueActionResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = wifiPairSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return rescueService.wifiPair(parsed.data);
});

ipcMain.handle(IPC.fastbootIdentify, async (event, raw: unknown): Promise<FastbootIdentifyResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = fastbootIdentifySchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return rescueService.fastbootIdentify(parsed.data.serial);
});

ipcMain.handle(IPC.fastbootReboot, async (event, raw: unknown): Promise<FastbootRebootResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = fastbootRebootSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return rescueService.fastbootReboot(parsed.data.serial);
});

ipcMain.handle(IPC.emulatorInfo, (event, raw: unknown): EmulatorInfo => {
  const parsed = emulatorCreateSchema.safeParse(raw);
  if (!isTrusted(event) || !parsed.success) {
    return buildEmulatorInfo(undefined, {}, [], undefined);
  }
  return rescueService.emulatorInfo(parsed.data.product);
});

ipcMain.handle(IPC.emulatorCreate, async (event, raw: unknown): Promise<EmulatorCreateResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = emulatorCreateSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return rescueService.emulatorCreate(parsed.data.product);
});

ipcMain.handle(IPC.rescueFolders, async (event, raw: unknown): Promise<SdcardListResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = rescueSerialSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return rescueService.listFolders(parsed.data.serial);
});

ipcMain.handle(IPC.rescueChooseFolder, async (event): Promise<ChooseFolderResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  return rescueService.chooseFolder();
});

ipcMain.handle(IPC.rescuePullFolder, async (event, raw: unknown): Promise<PullFolderResult> => {
  const parsed = pullFolderSchema.safeParse(raw);
  if (!isTrusted(event)) return { ok: false, folder: "", error: "Not allowed." };
  if (!parsed.success) return { ok: false, folder: "", error: firstIssue(parsed.error) };
  return rescueService.pullFolder(parsed.data.serial, parsed.data.folder);
});

ipcMain.handle(IPC.rescueSpeechInfo, (event): SpeechInfo => {
  if (!isTrusted(event)) return { available: false, backend: "none", reason: "Not allowed." };
  return rescueService.speechInfo();
});

ipcMain.handle(IPC.rescueSpeak, async (event, raw: unknown): Promise<RescueActionResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = speakSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return rescueService.speak(parsed.data.text);
});

void app.whenReady().then(async () => {
  globalShortcut.register(PAUSE_SHORTCUT, () => hub.setPaused(!hub.isPaused()));
  openTokens();
  wifiReconnector.start();
  try {
    await startMcpHttp({
      port: config.mcpPort,
      hub,
      checkToken: (token) => {
        if (openTokens().matches(token)) return { kind: "shared" };
        const named = openNamedTokens().resolve(token);
        return named === undefined
          ? undefined
          : { kind: "named", id: named.id, name: named.name, slot: named.slot };
      },
      buildServer: (session) => buildMcpServer(session, hub),
      openSession: (session, clientName) => {
        hub.openSession(session, clientName);
      },
      closeSession: (session) => hub.closeSession(session),
      log: (line) => console.error(line),
    });
    hub.setListening(true);
  } catch (error) {
    const reason = (error as { code?: string }).code === "EADDRINUSE" ? `port ${config.mcpPort} is in use` : String(error);
    hub.setListening(false, `The MCP server couldn't start: ${reason}. Set GHOSTHANDS_MCP_PORT to another port.`);
  }
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  rescueService.stop();
});
