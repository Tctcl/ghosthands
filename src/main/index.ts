import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { appendFile } from "node:fs/promises";
import { homedir, release } from "node:os";
import { USAGE_TICK_MS } from "./usage/service.js";
import { registerUsageIpc } from "./usage/ipc.js";
import { currentInstallType, previousSessionCrashed } from "./diagnostics/main.js";
import { installTypeFrom, languageOf, osFamily } from "./usage/mapping.js";
import type { UsageEnvironment } from "./usage/recorder.js";
import { USAGE_ENDPOINT } from "../shared/usage/index.js";
import { basename, join } from "node:path";
import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, nativeImage, safeStorage, screen as electronScreen, shell, utilityProcess, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from "electron";
import electronUpdater from "electron-updater";
const { autoUpdater } = electronUpdater;
import { z } from "zod";
import type { AgentsEvent } from "../shared/agents.js";
import type { AcpAgentInfo, AcpEvent, AcpPromptResult, AcpStartResult } from "../shared/acp.js";
import {
  acpPermissionResponseSchema,
  acpPromptRequestSchema,
  acpSessionIdSchema,
  acpStartRequestSchema,
} from "../shared/acp.js";
import {
  IPC,
  type ActionLogClearResult,
  type ActionLogInfo,
  type AdbDownloadResult,
  type AdbSetupInfo,
  type BrowserSessionForgetResult,
  type BrowserSessionsResult,
  type OwnBrowserForgetResult,
  type OpenExtensionFolderResult,
  type ClientConfigPreview,
  type DeviceListResult,
  type DevicePinResult,
  type DisplaysResult,
  type OrientationResult,
  type PopoutStageEvent,
  type PopoutStageResult,
  type SettingsUpdateResult,
  type StartVirtualDisplayResult,
  type UnlockActionResult,
} from "../shared/api.js";
import { browserInputSchema, isOwnBrowser, sessionNameSchema, type ExtensionFolder, type OwnBrowsersCode, type OwnBrowsersState } from "../shared/browsers.js";
import { controlSetRequestSchema, type ControlState } from "../shared/control.js";
import {
  audioPlatformFor,
  buildAudioSetupPlan,
  type AudioSetupPlan,
  type AudioStateEvent,
  type AudioStatus,
  type PhoneAudioRoute,
  type PhoneMicActionResult,
  type PhoneSpeakerActionResult,
} from "../shared/audio.js";
import type { DeviceOrientation } from "../shared/orientation.js";
import type { DeviceHealth } from "../shared/health.js";
import type { WifiDevice } from "../shared/wifi.js";
import type {
  CameraActionResult,
  CameraChangeResult,
  CameraEvent,
  CameraLensesResult,
  CameraModeInfo,
  CameraModeState,
  CameraPhotoResult,
  CameraRecordStartResult,
  CameraRecordStopResult,
} from "../shared/camera.js";
import { photoRequestSchema, proChangeSchema } from "../shared/pro-camera.js";
import type { DualCameraEvent } from "../shared/dual-camera.js";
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
  type MacroRunProgress,
  type MacroStartResult,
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
import {
  SWITCH_HOMEBREW_FIX_ID,
  SWITCH_ONLINE_BAN_WARNING,
  type SwitchActionResult,
  type SwitchCapabilities,
  type SwitchChooseFilesResult,
  type SwitchChooseFolderResult,
  type SwitchFileListResult,
  type SwitchInputAction,
  type SwitchNetworkInstallResult,
  type SwitchScreenshotResult,
  type SwitchSdInstallResult,
  type SwitchTransferResult,
  type SwitchUpdateCheck,
} from "../shared/switch.js";
import type { DoctorCheck, DoctorFixOutcome, DoctorTarget } from "../shared/devices.js";
import { isReady, displayName } from "../shared/devices.js";
import type { DeviceFileListResult, FilePreviewResult, FileTransferResult, LocalListResult } from "../shared/files.js";
import { detectAcpAgents, nodeAcpDetectRuntime } from "./acp/detect.js";
import { AcpManager } from "./acp/host.js";
import { spawnAcpProcess } from "./acp/process.js";
import type { AcpStdioBridge } from "./acp/session.js";
import { bringMainWindowForward } from "./single-instance.js";
import { resolveTrayIconPath } from "./presence/model.js";
import { PresenceService } from "./presence/service.js";
import { isAppPageUrl, isSafeExternalUrl, type AppPageOptions } from "./window-guard.js";
import type { AdapterFileResult, AdapterSummary, MapSummary } from "../shared/adapters/state.js";
import type { RecognitionState } from "../shared/recognition.js";
// electron-vite builds the worker and gives its path.
// oxlint-disable-next-line import/default
import textWorkerPath from "./recognition/worker?modulePath";
import { LockedRoom } from "./helpers/locked-room.js";
import { helperChoiceSchema, helperChoiceScope, type HelperChoice, type HelperChoiceResult, type WrittenHelper } from "../shared/written-helpers.js";
import type { KnowledgeFile, KnowledgeResult } from "../shared/knowledge.js";
import { listDevices } from "./adb.js";
import { loadConfig, readPathEnv, readUsageEndpointOverride, readAppImageEnv, applyEarlySettings } from "./config.js";
import { parseSettings } from "./settings-store.js";
import { earlyVariableReason, type EarlyControlsStatus, type RestartAppResult } from "../shared/early.js";
import { buildEmulatorInfo } from "./emulator.js";
import { listMdnsServices } from "./connect/mdns.js";
import { pairWithQr } from "./connect/pair-qr.js";
import { connectManual as connectWifiManual, switchWiredToWifi } from "./connect/switch-wifi.js";
import { detectUsbDevices } from "./connect/usb.js";
import { logAdaptive, logError } from "./diagnostics/app-log.js";
import {
  attachWindowDiagnostics,
  initializeEarlyDiagnostics,
  noteDevices,
  registerDiagnostics,
  traceCameraEvent,
  traceDualCameraEvent,
  traceScreenEvent,
} from "./diagnostics/main.js";
import { resolveWindowsCameraHelperPath } from "./camera/windows-helper.js";
import { registerWindowsCameraHelper } from "./camera/register.js";
import { readPhoneAudioRoute } from "./audio/route.js";
import { resolvePhoneAudioDexPath, resolveWindowsAudioHelperPath } from "./audio/platform.js";
import { DEFAULT_ONBOARDING_PROGRESS, onboardingProgressSchema, type OnboardingProgress } from "../shared/onboarding.js";
import type { SecretCipher } from "./device-pins.js";
import { registerLooksIpc } from "./looks/ipc.js";
import {
  agentNicknameRequestSchema,
  agentPauseRequestSchema,
  agentPhonesRequestSchema,
  removeAgentPermissionRequestSchema,
} from "./agents/agent-controls.js";
import { agentPolicyRequestSchema } from "./agents/levels.js";
import type { TokenCipher } from "./agents/store.js";
import type { ClientEnv, ClientPlatform, McpConnection } from "./clients/clients.js";
import { actionLogInfo, clearActionLog } from "./action-log.js";
import { DEFAULT_APP_SETTINGS, appSettingsSchema, type AppSettings } from "../shared/settings.js";
import {
  EVIDENCE_NOT_KEPT_MESSAGE,
  evidenceIdSchema,
  type EvidencePictureResult,
  type EvidenceSaveResult,
} from "../shared/evidence.js";
import type { NamedTokenResult } from "../shared/agents.js";
import type { ClientId } from "./clients/clients.js";
import { agentLauncher } from "./bridge/options.js";
import { LIVE_FLAG, LiveView } from "./live-view.js";
import { QuestionWindow } from "./question-window.js";
import {
  configureClients,
  detectClients,
  nodeConfigureFs,
  previewClient,
  removeClients,
  type ClientInfo,
  type ClientResult,
} from "./clients/configure.js";
import type { AppNames } from "../shared/app-names.js";
import { WindowViewers } from "./media/window.js";
import {
  combinedFrameSchema,
  mediaSourceIdSchema,
  parseMediaSource,
  pictureResultSchema,
  type CombinedStartResult,
  type MediaEvent,
  type ObsAddressResult,
} from "../shared/media.js";
import { givePhoneRequestSchema } from "./agents/given-phones.js";
import { readOnlyRequestSchema } from "./agents/read-only.js";
import { createCore } from "./core/create.js";
import { installPlatformTools } from "./platform-tools/install.js";
import { downloadedAdbPath } from "./platform-tools/paths.js";
import { hasAcceptedTerms, rememberTermsAcceptance } from "./platform-tools/terms.js";
import {
  recordingChunkSchema,
  recordingIdSchema,
  recordingStartSchema,
  type RecordingResult,
  type RecordingStartResult,
} from "../shared/recordings.js";
import { Recordings } from "./recordings.js";
import { RunStore, nodeFlowRunFiles } from "./flows/run-store.js";
import { registerFlowRunsIpc } from "./flows/run-ipc.js";
import { parseForegroundApp } from "./screen-state.js";
import { fetchGitHubReleaseVersions } from "./updates/github.js";
import { detectPackageManager } from "./updates/package-manager.js";
import { UpdateService } from "./updates/service.js";
import { UpdateSettingsStore, nodeUpdateSettingsFile } from "./updates/settings-store.js";
import {
  broadcastRequestSchema,
  cameraSettingsSchema,
  captureResultSchema,
  signatureResultSchema,
  clientPreviewRequestSchema,
  configureClientsSchema,
  copyTextSchema,
  createMacroSchema,
  devicePinClearRequestSchema,
  devicePinSetRequestSchema,
  emulatorCreateSchema,
  fastbootIdentifySchema,
  fastbootRebootSchema,
  macroTargetAtSchema,
  macroRunIdSchema,
  macroStartSchema,
  namedTokenIdSchema,
  orientationRequestSchema,
  permissionAnswerSchema,
  popoutAlwaysOnTopSchema,
  popoutStageSchema,
  promptIdSchema,
  questionReplySchema,
  pullFolderSchema,
  rescueSerialSchema,
  roomIdSchema,
  runMacroManySchema,
  runMacroSchema,
  screenInputSchema,
  screenQualitySchema,
  screenStartOptionsSchema,
  serialSchema,
  speakSchema,
  stageFullscreenSchema,
  startVirtualDisplayRequestSchema,
  tokenNameSchema,
  unlockRequestSchema,
  updateMacroSchema,
  wifiDeviceAddressRequestSchema,
  wifiDeviceEnabledSchema,
  wifiPairSchema,
  qrPairSchema,
  manualConnectSchema,
  connectSerialSchema,
  switchBackupSavesSchema,
  switchChooseFilesSchema,
  switchChooseFolderSchema,
  switchCopyFromSchema,
  switchCopyToSchema,
  switchHbmenuFixSchema,
  switchInputActionSchema,
  switchInstallHomebrewSchema,
  switchListFilesSchema,
  filesListLocalSchema,
  filesListAndroidSchema,
  filesPullAndroidSchema,
  filesPushAndroidSchema,
  filesPreviewLocalSchema,
  filesPreviewAndroidSchema,
  switchNetworkInstallSchema,
  switchOpenHbmenuSchema,
  switchProbeSchema,
  switchPullAlbumSchema,
  switchReleaseCheckSchema,
  switchRestoreSavesSchema,
  switchScreenshotSchema,
  switchSdInstallSchema,
  doctorListInputSchema,
  doctorCheckInputSchema,
  doctorFixInputSchema,
  dualCameraStartSchema,
} from "./validate.js";

/** Pauses and resumes every agent, from anywhere. */
const PAUSE_SHORTCUT = "CommandOrControl+Alt+P";

// The same id as in electron-builder.yml, which the installer gives the shortcuts. Windows takes the name and
// logo of notifications from it, and keeps the window and a pinned shortcut together in the taskbar.
if (app.isPackaged) app.setAppUserModelId("top.ghosthands.app");
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
}

// Only the first instance opens stores, writes files or starts windows.
if (hasSingleInstanceLock) {
const loadedConfig = loadConfig();
const dataDir = app.getPath("userData");
const savedSettingsFile = join(dataDir, "settings.json");
const savedAppSettings = parseSettings(
  existsSync(savedSettingsFile) ? readFileSync(savedSettingsFile, "utf8") : undefined,
).app;
// Early browser and desktop control count from the saved switch or the variable, with "0" keeping them off.
const config = applyEarlySettings(loadedConfig, savedAppSettings);
const desktopSupported = process.platform === "win32";
const earlyControlsStatus: EarlyControlsStatus = {
  desktopSupported,
  browser: {
    running: config.browser.enabled,
    fixed: config.earlyEnv.browser !== undefined,
    reason: earlyVariableReason("GHOSTHANDS_BROWSER", config.earlyEnv.browser),
  },
  desktop: {
    running: config.desktop,
    fixed: desktopSupported && config.earlyEnv.desktop !== undefined,
    reason: desktopSupported ? earlyVariableReason("GHOSTHANDS_DESKTOP", config.earlyEnv.desktop) : undefined,
  },
};
initializeEarlyDiagnostics(dataDir);
const pinCipher: SecretCipher = {
  encrypt: (text) => {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error("Secure storage is unavailable.");
    }
    return safeStorage.encryptString(text);
  },
  decrypt: (data) => {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error("Secure storage is unavailable.");
    }
    return safeStorage.decryptString(data);
  },
};
function usageEnvironment(): UsageEnvironment {
  return {
    appVersion: app.getVersion(),
    os: osFamily(process.platform, release()),
    language: languageOf(app.getLocale()),
    installType: installTypeFrom(currentInstallType()),
  };
}

/** Set when an installer waits for the app to close, so quitting must not wait for the network. */
let restartingToUpdate = false;

const clientPlatform: ClientPlatform =
  process.platform === "win32" || process.platform === "darwin" ? process.platform : "linux";
const clientEnv: ClientEnv = {
  homeDir: homedir(),
  appData: config.appData,
  localAppData: config.localAppData,
};

/** A file that ships beside the app, or lies in resources/ when it runs from the repo. */
function resourcePath(name: string): string {
  return app.isPackaged ? join(process.resourcesPath, name) : join(app.getAppPath(), "resources", name);
}
/** The built extension in resources/ when packaged, or extension/dist/ in the repo. */
function extensionFolder(kind: ExtensionFolder): string {
  return app.isPackaged
    ? join(process.resourcesPath, "browser-extension", kind)
    : join(app.getAppPath(), "extension", "dist", kind);
}
const serverPath = resourcePath("scrcpy-server");
const agentToolsFile = join(dataDir, "agent-tools.json");
const cameraFolder = join(app.getPath("videos"), "Ghosthands", "Camera");

function resizeJpegPreview(jpeg: Uint8Array, maxSide: number): { jpeg: Uint8Array; width: number; height: number } {
  const image = nativeImage.createFromBuffer(Buffer.from(jpeg));
  const size = image.getSize();
  if (size.width <= 0 || size.height <= 0) return { jpeg, width: 0, height: 0 };
  const scale = Math.min(1, maxSide / Math.max(size.width, size.height));
  const resized =
    scale < 1
      ? image.resize({
          width: Math.max(1, Math.round(size.width * scale)),
          height: Math.max(1, Math.round(size.height * scale)),
          quality: "good",
        })
      : image;
  const finalSize = resized.getSize();
  return { jpeg: new Uint8Array(resized.toJPEG(85)), width: finalSize.width, height: finalSize.height };
}

/** Browsers and programs are shown in the app and in the small live window. */
function sendToMainAndLive(channel: string, event: unknown): void {
  for (const window of [mainWindow, liveWindow]) {
    if (window !== undefined && !window.isDestroyed()) window.webContents.send(channel, event);
  }
}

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

function sendMediaEvent(event: MediaEvent): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.mediaEvent, event);
  }
}

function sendCameraEvent(event: CameraEvent): void {
  // Badges stay on while any phone's camera is.
  presence?.handleCameraEvent(event.kind === "state" ? { ...event, state: camera.state() } : event);
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.cameraEvent, event);
  }
}

function sendDualCameraEvent(event: DualCameraEvent): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.dualCameraEvent, event);
  }
}

function sendAudioState(event: AudioStateEvent): void {
  presence?.handleAudioState(event);
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.audioEvent, event);
  }
}

function sendAgentsEvent(event: AgentsEvent): void {
  presence?.handleAgentsEvent(event);
  liveView?.handle(event);
  questionWindow.handle(event);
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.agentsEvent, event);
  }
}

function sendMacroProgress(progress: MacroRunProgress): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.macrosProgress, progress);
  }
}

function sendUpdateState(state: UpdateState): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.updatesEvent, state);
  }
}

const updateService = new UpdateService({
  currentVersion: app.getVersion(),
  packaged: app.isPackaged,
  settingsStore: new UpdateSettingsStore(nodeUpdateSettingsFile(join(dataDir, "update-settings.json")), app.getVersion()),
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
      restartingToUpdate = true;
      autoUpdater.quitAndInstall();
    },
  },
  fetchVersions: fetchGitHubReleaseVersions,
  sendState: sendUpdateState,
  log: (line) => logAdaptive("updates", line),
});

const rendererIndexPath = join(import.meta.dirname, "../renderer/index.html");
const appPageOptions: AppPageOptions = {
  isPackaged: app.isPackaged,
  rendererDevUrl: config.rendererDevUrl,
  rendererIndexPath,
};

/** Only our app's own page is allowed to load in a window or talk to the hub. */
function isAppPage(rawUrl: string): boolean {
  return isAppPageUrl(rawUrl, appPageOptions);
}

/** Only our own windows' top frames showing the app's page may talk to the hub. */
function isTrusted(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  if (BrowserWindow.fromWebContents(event.sender) === null) return false;
  return (
    event.senderFrame !== null &&
    event.senderFrame === event.sender.mainFrame &&
    isAppPage(event.senderFrame.url)
  );
}

function loadRenderer(window: BrowserWindow, query?: Record<string, string>): void {
  if (!app.isPackaged && config.rendererDevUrl !== undefined) {
    const url = new URL(config.rendererDevUrl);
    if (query !== undefined) {
      for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    }
    void window.loadURL(url.toString());
  } else if (query === undefined) {
    void window.loadFile(rendererIndexPath);
  } else {
    void window.loadFile(rendererIndexPath, { query });
  }
}

/** Keeps every window on the app's own page; links still open in the user's browser. */
function guardWindowNavigation(window: BrowserWindow): void {
  window.webContents.on("will-navigate", (event) => {
    if (!isAppPage(event.url)) event.preventDefault();
  });
  window.webContents.on("will-redirect", (event) => {
    if (!isAppPage(event.url)) event.preventDefault();
  });
}

/**
 * The brand icon for windows when the app runs from the repo, where the program itself is Electron
 * and shows its logo. Installed builds carry the icon in the program and do not ship build/.
 */
const windowIconFile = join(app.getAppPath(), "build", process.platform === "win32" ? "icon.ico" : "icon.png");
const windowIcon = existsSync(windowIconFile) ? { icon: windowIconFile } : {};
const trayIconPath = resolveTrayIconPath({
  packaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  appPath: app.getAppPath(),
});

let mainWindow: BrowserWindow | undefined;
let presence: PresenceService | undefined;

/** Set while an agent runs the app without its full window (LIVE_FLAG). */
let askWindow: BrowserWindow | undefined;
const questionWindow = new QuestionWindow({
  outside: ({ serial, session, desktopApp }) =>
    desktopApp !== undefined ||
    (session !== undefined && isOwnBrowser(session)) ||
    browsers?.list().some((browser) => browser.id === serial && browser.own !== undefined) === true ||
    desktops?.list().some(({ id }) => id === serial) === true,
  // The live view stays on top by itself and asks there.
  appInFront: () => mainWindow?.isFocused() === true || liveView?.isShown() === true,
  show: createAskWindow,
  hide: () => askWindow?.destroy(),
});
let liveWindow: BrowserWindow | undefined;
let liveView: LiveView | undefined;
let flowRunPruneTimer: ReturnType<typeof setInterval> | undefined;
let quitting = false;
app.on("before-quit", () => {
  quitting = true;
});
/** Windows that listen for agents' events, by web contents id. */
const listeningWindows = new Set<number>();

const cameraHelperPath = resolveWindowsCameraHelperPath({
  packaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  appPath: app.getAppPath(),
});
const windowsAudioHelperPath = resolveWindowsAudioHelperPath({
  packaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  appPath: app.getAppPath(),
});
const phoneAudioDexPath = resolvePhoneAudioDexPath({
  packaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  appPath: app.getAppPath(),
});

/** Agents, phones and everything else that works without a window. */
const core = createCore({
  config,
  dataDir,
  paths: {
    scrcpyServer: serverPath,
    screenReaderDex: resourcePath("screen-reader.dex"),
    dualCameraDex: resourcePath("dual-camera.dex"),
    phoneAudioDex: phoneAudioDexPath,
    windowsAudioHelper: windowsAudioHelperPath,
    cameraHelper: cameraHelperPath,
    desktopHelper: app.isPackaged
      ? join(process.resourcesPath, "desktop-helper", "ghosthands-desktop-helper.exe")
      : join(app.getAppPath(), "native", "desktop-helper", "target", "release", "ghosthands-desktop-helper.exe"),
    agentTools: agentToolsFile,
    downloads: app.getPath("downloads"),
    temp: app.getPath("temp"),
  },
  pinCipher,
  tokenCipher: secureTokenCipher,
  helperRoom: new LockedRoom(),
  cameraFolder,
  resizeJpeg: resizeJpegPreview,
  saveRun: (recording) => {
    const saved = flowRunStore.save(recording);
    if (!saved.ok) console.warn(`[flow runs] ${saved.error}`);
  },
  liveFollows: () => liveView?.follows() === true,
  startTextReader: (folder) => utilityProcess.fork(textWorkerPath, [folder], { serviceName: "Ghosthands text reader", stdio: "ignore" }),
  usage: {
    endpoint: readUsageEndpointOverride(app.isPackaged) ?? USAGE_ENDPOINT,
    environment: usageEnvironment,
    crashedLastTime: previousSessionCrashed(),
  },
  choose: { folder: pickRescueFolder, switchFolder: pickSwitchFolder, switchFiles: pickSwitchInstallFiles },
  trace: { screen: traceScreenEvent, camera: traceCameraEvent, dualCamera: traceDualCameraEvent },
  pane: {
    screen: (event) => {
      if (event.kind === "config") updatePopoutAspect(event.serial, event.display, event.width, event.height);
      sendToWindows(event);
    },
    control: sendControlState,
    media: sendMediaEvent,
    askPicture: (event) => {
      if (mainWindow === undefined || mainWindow.isDestroyed()) return false;
      mainWindow.webContents.send(IPC.mediaEvent, event);
      return true;
    },
    camera: sendCameraEvent,
    dualCamera: sendDualCameraEvent,
    audio: sendAudioState,
    agents: sendAgentsEvent,
    macroProgress: sendMacroProgress,
    ownBrowsers: (state) => {
      if (mainWindow !== undefined && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC.ownBrowsersEvent, state);
    },
    browsers: (event) => sendToMainAndLive(IPC.browsersEvent, event),
    apps: (event) => sendToMainAndLive(IPC.appsEvent, event),
    clipboard: { read: () => clipboard.readText(), write: (text) => clipboard.writeText(text) },
    copyText: (text) => {
      clipboard.writeText(text).catch((error: unknown) => logError("window", "Could not write the PC clipboard:", error));
    },
  },
});
const {
  actionLogFile, appNames, browsers, camera, cameraPictures, combinedCamera, control, desktops, detectAudioPlan, dualCamera, evidenceStore,
  filesService, gameStore, helperStore, hub, identityResolver, knowledgeDir, knowledgeStore, lastingPhoneId, looksStore,
  macroRuns, mediaRelay, obsHttp, openNamedTokens, openObsKeys, openTokens, phoneAudioControl, phoneMicService, phoneSpeakerService,
  devicePinStore, recognition, rememberWifiDevice, rescueService, runAdb, scheduler, scheduleStore, screens, settingsStore,
  switchService, usage, wifiReconnector, wifiStore,
} = core;
const mediaViewers = new WindowViewers(mediaRelay);
registerUsageIpc({ ipcMain, isTrusted, service: usage });
registerLooksIpc({ store: looksStore, resolver: identityResolver, runAdb, isTrusted });

function showMainWindow(): void {
  if (!bringMainWindowForward(mainWindow)) createWindow();
}

/** The small window for watching an agent. It is made at the start and stays hidden until something happens. */
function createLiveWindow(): void {
  const area = electronScreen.getPrimaryDisplay().workArea;
  const width = 320;
  const height = Math.min(720, area.height - 32);
  const window = new BrowserWindow({
    ...windowIcon,
    width,
    height,
    x: area.x + area.width - width - 16,
    y: area.y + area.height - height - 16,
    minWidth: 260,
    minHeight: 360,
    frame: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    title: "Ghosthands live view",
    backgroundColor: "#0f1115",
    show: false,
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  liveWindow = window;
  attachWindowDiagnostics(window);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  guardWindowNavigation(window);
  window.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    liveView?.closedByUser();
  });
  window.on("closed", () => {
    if (liveWindow === window) liveWindow = undefined;
  });
  liveView = new LiveView({
    // Never takes the keyboard from what the user is doing.
    show: () => window.showInactive(),
    hide: () => window.hide(),
    destroy: () => window.destroy(),
    showMain: showMainWindow,
    setPaused: (paused) => hub.setPaused(paused),
    mediaInUse: () => camera.state().running || phoneMicService.state().running,
    quit: () => app.quit(),
    staysInTray: () => core.settings().keepInTray,
    now: Date.now,
  });
  const ticks = setInterval(() => liveView?.tick(), 5000);
  window.on("closed", () => clearInterval(ticks));
  loadRenderer(window, { live: "1" });
}

/** The question of an agent that works outside Ghosthands, in the corner of the screen the user is on. */
function createAskWindow(): void {
  const { workArea: area } = electronScreen.getDisplayNearestPoint(electronScreen.getCursorScreenPoint());
  const width = Math.min(460, area.width - 32);
  const height = Math.min(400, area.height - 32);
  const window = new BrowserWindow({
    ...windowIcon,
    width,
    height,
    x: area.x + area.width - width - 16,
    y: area.y + 16,
    frame: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: "Ghosthands question",
    backgroundColor: "#0f1115",
    show: false,
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      enablePreferredSizeMode: true,
    },
  });
  askWindow = window;
  attachWindowDiagnostics(window);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  guardWindowNavigation(window);
  // As tall as the question, so every answer is in sight. Never takes the keyboard, so typing can't answer it.
  window.webContents.on("preferred-size-changed", (_event, size) => {
    if (size.height < 100 || window.isDestroyed()) return;
    window.setBounds({ ...window.getBounds(), height: Math.min(size.height, area.height - 32) });
    if (!window.isVisible()) window.showInactive();
  });
  window.on("closed", () => {
    if (askWindow === window) askWindow = undefined;
  });
  loadRenderer(window, { ask: "1" });
}

/** An agent that started the app calls right away, so both windows have to listen first. */
async function windowsListening(): Promise<void> {
  for (let i = 0; i < 100 && listeningWindows.size < 2; i++) await new Promise((resolve) => setTimeout(resolve, 100));
}

function createWindow(query?: Record<string, string>): BrowserWindow {
  const window = new BrowserWindow({
    ...windowIcon,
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
  mainWindow = window;
  presence?.refreshWindow();

  window.once("ready-to-show", () => {
    if (liveWindow === undefined) window.show();
  });
  window.on("close", (event) => {
    if (quitting || !core.settings().keepInTray || presence?.hasTray() !== true) return;
    // Agents go on without the window. From here the small live window shows what they do.
    event.preventDefault();
    if (liveWindow === undefined) createLiveWindow();
    window.hide();
  });
  window.on("show", () => liveView?.mainShown());
  window.on("focus", () => questionWindow.refresh());
  window.on("blur", () => questionWindow.refresh());
  window.on("closed", () => {
    if (mainWindow === window) mainWindow = undefined;
  });
  attachWindowDiagnostics(window);
  window.on("enter-full-screen", () => {
    if (!window.isDestroyed()) window.webContents.send(IPC.stageFullscreenChanged, true);
  });
  window.on("leave-full-screen", () => {
    if (!window.isDestroyed()) window.webContents.send(IPC.stageFullscreenChanged, false);
  });

  // Links open in the user's browser, never inside the app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });
  guardWindowNavigation(window);
  window.webContents.on("did-finish-load", () => {
    presence?.refreshWindow();
    sendMediaEvent({ kind: "obs", sources: mediaRelay.obsSources() });
  });

  // Recording "the whole window" gets this window's own page and nothing else on the PC.
  window.webContents.session.setDisplayMediaRequestHandler((request, callback) => {
    if (request.frame !== null && request.frame === mainWindow?.webContents.mainFrame) callback({ video: request.frame });
    else callback({});
  });

  loadRenderer(window, query);
  return window;
}

app.on("second-instance", (_event, argv) => {
  // Another agent wanted to start the app, which is running already.
  if (argv.includes(LIVE_FLAG)) return;
  if (bringMainWindowForward(mainWindow)) return;
  if (app.isReady()) createWindow();
});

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
    ...windowIcon,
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
  attachWindowDiagnostics(window);
  window.once("ready-to-show", () => window.show());
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });
  guardWindowNavigation(window);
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
    const devices = await listDevices(runAdb);
    camera.retainLenses(devices.filter(isReady).map((device) => device.serial));
    noteDevices(devices);
    usage.noteDevices(devices);
    return { ok: true, devices };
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
    logError("settings", "Could not save onboarding progress:", error);
    return settingsStore.onboarding();
  }
});

const adbDownloadSchema = z.boolean();
let installingPlatformTools = false;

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
    core.refreshAdbPath();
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

const screenWindows = new Set<number>();

/** Closes the screens only this window showed once it reloads, crashes or closes. They'd run on unseen. */
function followScreenWindow(contents: WebContents): void {
  const { id } = contents;
  if (screenWindows.has(id)) return;
  screenWindows.add(id);
  const forget = (): void => {
    for (const { serial, display } of screens.shown.forget(id)) screens.stop(serial, display);
    browsers?.forgetWindow(id);
    desktops?.forgetWindow(id);
  };
  contents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) forget();
  });
  contents.on("render-process-gone", forget);
  contents.once("destroyed", () => {
    forget();
    screenWindows.delete(id);
  });
}

const browserIdSchema = z.string().regex(/^browser-[1-9]$/);

ipcMain.handle(IPC.browsersList, (event) => (isTrusted(event) ? (browsers?.list() ?? []) : []));

ipcMain.handle(IPC.browserSessions, (event): BrowserSessionsResult => {
  if (!isTrusted(event) || browsers === undefined) return { enabled: false, sessions: [] };
  return { enabled: true, sessions: browsers.savedSessions() };
});

ipcMain.handle(IPC.browserSessionForget, async (event, rawName: unknown): Promise<BrowserSessionForgetResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const name = sessionNameSchema.safeParse(rawName);
  if (!name.success) return { ok: false, error: firstIssue(name.error) };
  if (browsers === undefined) return { ok: false, error: "Saved browser sessions aren't available." };
  try {
    await browsers.forgetSession(name.data);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

const ownBrowserIdSchema = z.string().uuid();
const extensionFolderSchema = z.enum(["chrome", "firefox"]);

ipcMain.handle(IPC.ownBrowsersState, (event): OwnBrowsersState =>
  isTrusted(event) ? core.ownBrowsers.state() : { enabled: false, port: config.mcpPort, browsers: [] },
);

ipcMain.handle(IPC.ownBrowsersCode, (event): OwnBrowsersCode | undefined =>
  isTrusted(event) ? core.ownBrowsers.code() : undefined,
);

ipcMain.handle(IPC.ownBrowsersEndCode, (event) => {
  if (isTrusted(event)) core.ownBrowsers.endCode();
});

ipcMain.handle(IPC.ownBrowsersForget, (event, rawId: unknown): OwnBrowserForgetResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const id = ownBrowserIdSchema.safeParse(rawId);
  if (!id.success) return { ok: false, error: firstIssue(id.error) };
  if (!core.ownBrowsers.state().enabled) return { ok: false, error: "Your own browsers aren't available." };
  try {
    core.ownBrowsers.forget(id.data);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.ownBrowsersOpenFolder, async (event, raw: unknown): Promise<OpenExtensionFolderResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = extensionFolderSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Not allowed." };
  const folder = extensionFolder(parsed.data);
  if (!existsSync(folder)) {
    return { ok: false, error: "The extension's folder is missing. Build the app again, then try again." };
  }
  try {
    const failure = await shell.openPath(folder);
    if (failure !== "") return { ok: false, error: `Could not open the extension's folder: ${failure}` };
    return { ok: true };
  } catch (error) {
    logError("settings", "Could not open the extension's folder:", error);
    return { ok: false, error: `Could not open the extension's folder: ${errorText(error)}` };
  }
});

ipcMain.handle(IPC.browserWatch, (event, rawId: unknown, shows: unknown) => {
  const id = browserIdSchema.safeParse(rawId);
  if (!isTrusted(event) || !id.success || typeof shows !== "boolean") return;
  followScreenWindow(event.sender);
  browsers?.watch(event.sender.id, id.data, shows);
});

ipcMain.handle(IPC.browserClose, async (event, rawId: unknown) => {
  const id = browserIdSchema.safeParse(rawId);
  if (isTrusted(event) && id.success) await browsers?.end(id.data);
});

const appIdSchema = z.string().regex(/^app-\d{1,5}$/);

ipcMain.handle(IPC.appsList, (event) => (isTrusted(event) ? (desktops?.list() ?? []) : []));

ipcMain.handle(IPC.appWatch, (event, rawId: unknown, shows: unknown) => {
  const id = appIdSchema.safeParse(rawId);
  if (!isTrusted(event) || !id.success || typeof shows !== "boolean") return;
  followScreenWindow(event.sender);
  desktops?.watch(event.sender.id, id.data, shows);
});

ipcMain.handle(IPC.appClose, async (event, rawId: unknown) => {
  const id = appIdSchema.safeParse(rawId);
  if (isTrusted(event) && id.success) await desktops?.end(id.data);
});

ipcMain.on(IPC.browserInput, (event, rawId: unknown, rawInput: unknown) => {
  const id = browserIdSchema.safeParse(rawId);
  const input = browserInputSchema.safeParse(rawInput);
  if (isTrusted(event) && id.success && input.success) browsers?.input(id.data, input.data);
});

ipcMain.handle(IPC.browserKeep, (event, rawId: unknown, kept: unknown) => {
  const id = browserIdSchema.safeParse(rawId);
  if (isTrusted(event) && id.success && typeof kept === "boolean") browsers?.keep(id.data, kept);
});

ipcMain.handle(IPC.startScreen, (event, rawSerial: unknown, rawDisplay: unknown, rawOptions?: unknown) => {
  const serial = serialSchema.safeParse(rawSerial);
  const display = optionalRoom(rawDisplay);
  const options = screenStartOptionsSchema.safeParse(rawOptions ?? {});
  if (!isTrusted(event) || !serial.success || !display.success || !options.success) return;
  if (!existsSync(serverPath)) {
    logError("screen", "The screen could not start: scrcpy-server is missing.");
    sendToWindows({
      serial: serial.data,
      display: display.data ?? "main",
      kind: "status",
      status: "error",
      message: "scrcpy-server is missing. Run pnpm fetch:scrcpy, then try again.",
    });
    return;
  }
  const startOptions = options.data;
  followScreenWindow(event.sender);
  screens.shown.show(event.sender.id, serial.data, display.data);
  screens.start(serial.data, display.data, {
    ...(startOptions.keepScreenOff === undefined ? {} : { keepScreenOff: startOptions.keepScreenOff }),
    ...(startOptions.app === undefined ? {} : { app: startOptions.app }),
    ...(startOptions.androidDisplayId === undefined ? {} : { androidDisplayId: startOptions.androidDisplayId }),
    ...(startOptions.virtualDisplay === undefined ? {} : { virtualDisplay: startOptions.virtualDisplay }),
  });
});

ipcMain.handle(IPC.displaysList, async (event, rawSerial: unknown): Promise<DisplaysResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const serial = serialSchema.optional().safeParse(rawSerial ?? undefined);
  if (!serial.success) return { ok: false, error: firstIssue(serial.error) };
  try {
    const data = await hub.listDisplaysForUser(serial.data);
    return { ok: true, device: data.device, displays: data.displays, screens: data.screens };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.screenStartVirtual, async (event, raw: unknown): Promise<StartVirtualDisplayResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = startVirtualDisplayRequestSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  if (!existsSync(serverPath)) {
    logError("screen", "The virtual display could not start: scrcpy-server is missing.");
    return { ok: false, error: "scrcpy-server is missing. Run pnpm fetch:scrcpy, then try again." };
  }
  try {
    const data = parsed.data;
    const result = await hub.startVirtualDisplayAsUser(data.serial, {
      ...(data.width === undefined ? {} : { width: data.width }),
      ...(data.height === undefined ? {} : { height: data.height }),
      ...(data.dpi === undefined ? {} : { dpi: data.dpi }),
      ...(data.app === undefined ? {} : { app: data.app }),
      ...(data.keepScreenOff === undefined ? {} : { keepScreenOff: data.keepScreenOff }),
    });
    return { ok: true, screen: result.screen };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.deviceUnlock, async (event, raw: unknown): Promise<UnlockActionResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = unlockRequestSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    const outcome = await hub.unlockAsUser(parsed.data.serial);
    return { ok: true, unlocked: outcome.unlocked, message: outcome.message };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.devicePins, (event): string[] => (isTrusted(event) ? devicePinStore.serials() : []));

ipcMain.handle(IPC.devicePinSet, (event, raw: unknown): DevicePinResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = devicePinSetRequestSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    devicePinStore.set(parsed.data.serial, parsed.data.pin);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.devicePinClear, (event, raw: unknown): DevicePinResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = devicePinClearRequestSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    devicePinStore.clear(parsed.data.serial);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.stopScreen, (event, rawSerial: unknown, rawDisplay: unknown) => {
  const serial = serialSchema.safeParse(rawSerial);
  const display = optionalRoom(rawDisplay);
  if (!isTrusted(event) || !serial.success || !display.success) return;
  screens.shown.hide(event.sender.id, serial.data, display.data);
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
  if (input.data.kind === "touch" && input.data.action === "down") usage.peopleTap();
  if (input.data.kind === "clipboard" && input.data.action === "paste") {
    // The PC clipboard is read here, in main, and only for the user's own paste.
    clipboard
      .readText()
      .then((text) => {
        hub.recordUserScreenInput(serial.data, { kind: "text", text }, display.data);
        return screens.paste(serial.data, text, display.data);
      })
      .catch((error: unknown) => logError("window", "Could not read the PC clipboard:", error));
    return;
  }
  hub.recordUserScreenInput(serial.data, input.data, display.data);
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
    logError("adb", "Could not check device health:", error);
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

ipcMain.handle(IPC.orientationState, async (event, rawSerial: unknown): Promise<DeviceOrientation> => {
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
  core.start();
  flowRunStore.prune(core.settings().flowRuns.keepDays, Date.now());
  flowRunPruneTimer = setInterval(() => {
    flowRunStore.prune(core.settings().flowRuns.keepDays, Date.now());
  }, 24 * 60 * 60 * 1000);
  flowRunPruneTimer.unref();
  if (process.argv.includes(LIVE_FLAG)) createLiveWindow();
  createWindow();
  presence?.start(hub.state());
  updateService.start();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("will-quit", () => {
  if (flowRunPruneTimer !== undefined) clearInterval(flowRunPruneTimer);
  presence?.dispose();
  updateService.stop();
  core.stop();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

// ---- Agents ----

function sendAcpEvent(event: AcpEvent): void {
  presence?.handleAcpEvent(event);
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.acpEvent, event);
  }
}

ipcMain.handle(IPC.settingsGet, (event): AppSettings => (isTrusted(event) ? core.settings() : DEFAULT_APP_SETTINGS));

ipcMain.handle(IPC.settingsSet, (event, raw: unknown): SettingsUpdateResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = appSettingsSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    const previous = core.settings();
    const settings = core.applySettings(parsed.data);
    if (settings.flowRuns.keepDays !== previous.flowRuns.keepDays) {
      flowRunStore.prune(settings.flowRuns.keepDays, Date.now());
    }
    return { ok: true, settings };
  } catch (error) {
    return { ok: false, error: `Could not save settings: ${errorText(error)}` };
  }
});

ipcMain.handle(IPC.earlyControlsState, (event): EarlyControlsStatus => {
  if (!isTrusted(event)) {
    return {
      desktopSupported: false,
      browser: { running: false, fixed: false, reason: undefined },
      desktop: { running: false, fixed: false, reason: undefined },
    };
  }
  return earlyControlsStatus;
});

ipcMain.handle(IPC.restartApp, (event): RestartAppResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  logAdaptive("settings", "Restarting Ghosthands from Settings.");
  app.relaunch();
  app.quit();
  return { ok: true };
});

ipcMain.handle(IPC.evidencePicture, (event, raw: unknown): EvidencePictureResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = evidenceIdSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Not allowed." };
  const picture = evidenceStore.get(parsed.data);
  if (picture === undefined) return { ok: false, error: EVIDENCE_NOT_KEPT_MESSAGE };
  return { ok: true, jpeg: picture.jpeg };
});

ipcMain.handle(IPC.evidenceSave, async (event, raw: unknown): Promise<EvidenceSaveResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = evidenceIdSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Not allowed." };
  const picture = evidenceStore.get(parsed.data);
  if (picture === undefined) return { ok: false, error: EVIDENCE_NOT_KEPT_MESSAGE };
  const safeAgent = picture.agentName.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "agent";
  const stamp = picture.time.replace(/[:.]/g, "-").replace(/[^A-Za-z0-9_-]+/g, "");
  const options = {
    title: "Save the picture",
    defaultPath: `ghosthands-${safeAgent}-${stamp}.jpg`,
    filters: [{ name: "JPEG image", extensions: ["jpg", "jpeg"] }],
  };
  const parent = BrowserWindow.getFocusedWindow();
  try {
    const picked = parent === null ? await dialog.showSaveDialog(options) : await dialog.showSaveDialog(parent, options);
    const path = picked.filePath;
    if (picked.canceled || path === undefined || path === "") {
      return { ok: false, error: "No file was chosen.", cancelled: true };
    }
    writeFileSync(path, picture.jpeg);
    return { ok: true, path };
  } catch (error) {
    return { ok: false, error: `Could not save the picture: ${errorText(error)}` };
  }
});

ipcMain.handle(IPC.evidenceClear, (event): void => {
  if (!isTrusted(event)) return;
  evidenceStore.clear();
});

const recordings = new Recordings(join(app.getPath("videos"), "Ghosthands"), {
  exists: existsSync,
  createFolder: (path) => void mkdirSync(path, { recursive: true }),
  create: (path) => writeFileSync(path, "", { flag: "wx" }),
  append: (path, data) => appendFile(path, data),
});

ipcMain.handle(IPC.recordingStart, (event, raw: unknown): RecordingStartResult => {
  const request = recordingStartSchema.safeParse(raw);
  if (!isTrusted(event) || !request.success) return { ok: false, error: "Not allowed." };
  try {
    return { ok: true, id: recordings.start(request.data) };
  } catch (error) {
    logError("app", "Could not create the recording's files:", error);
    return { ok: false, error: "Ghosthands can't write to your Videos folder. Check that it exists and has space, then try again." };
  }
});

ipcMain.handle(IPC.recordingChunk, async (event, raw: unknown): Promise<RecordingResult> => {
  const chunk = recordingChunkSchema.safeParse(raw);
  if (!isTrusted(event) || !chunk.success) return { ok: false, error: "Not allowed." };
  try {
    await recordings.append(chunk.data.id, chunk.data.layer, chunk.data.data);
    return { ok: true };
  } catch (error) {
    logError("app", "Could not write a piece of the recording:", error);
    return { ok: false, error: "Part of the video could not be saved. Check that the disk has space." };
  }
});

ipcMain.handle(IPC.recordingStop, async (event, raw: unknown): Promise<RecordingResult> => {
  const id = recordingIdSchema.safeParse(raw);
  if (!isTrusted(event) || !id.success) return { ok: false, error: "Not allowed." };
  await recordings.stop(id.data);
  return { ok: true };
});

ipcMain.handle(IPC.recordingShow, async (event): Promise<void> => {
  const folder = recordings.newestFolder();
  if (isTrusted(event) && folder !== undefined) await shell.openPath(folder);
});

const flowRunStore = new RunStore({
  localFolder: join(app.getPath("userData"), "flow-runs"),
  examplesFolder: resourcePath("flow-examples"),
  files: nodeFlowRunFiles(),
});
registerFlowRunsIpc({ ipcMain, isTrusted, store: flowRunStore });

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

function secureTokenCipher(): TokenCipher | undefined {
  return safeStorage.isEncryptionAvailable()
    ? {
        encrypt: (text) => safeStorage.encryptString(text),
        decrypt: (encrypted) => safeStorage.decryptString(encrypted),
      }
    : undefined;
}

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

async function pickSwitchFolder(): Promise<SwitchChooseFolderResult> {
  const parent = BrowserWindow.getFocusedWindow();
  const options = {
    title: "Choose a folder for Switch files",
    properties: ["openDirectory", "createDirectory"] as ("openDirectory" | "createDirectory")[],
  };
  const picked = parent === null ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(parent, options);
  const chosen = picked.filePaths[0];
  if (picked.canceled || chosen === undefined) {
    return { ok: false, error: "No folder was chosen.", cancelled: true };
  }
  return { ok: true, path: chosen };
}

async function pickSwitchInstallFiles(): Promise<SwitchChooseFilesResult> {
  const parent = BrowserWindow.getFocusedWindow();
  const options = {
    title: "Choose files to install on the Switch",
    properties: ["openFile", "multiSelections"] as ("openFile" | "multiSelections")[],
    filters: [
      { name: "Switch titles", extensions: ["nsp", "nsz", "xci", "xcz"] },
      { name: "All files", extensions: ["*"] },
    ],
  };
  const picked = parent === null ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(parent, options);
  if (picked.canceled || picked.filePaths.length === 0) {
    return { ok: false, error: "No files were chosen.", cancelled: true };
  }
  try {
    const files = picked.filePaths.map((path) => {
      const stats = statSync(path);
      return { name: basename(path), path, size: stats.size };
    });
    return { ok: true, files };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
}

presence = new PresenceService({
  trayIconPath,
  getMainWindow: () => mainWindow,
  setPaused: (paused) => hub.setPaused(paused),
  createWindow: () => {
    createWindow();
  },
  quit: () => app.quit(),
  log: (line) => logAdaptive("window", line),
});

/** An AppImage unpacks to a new place each time, so nothing outside can start a part of it. */
const launcher =
  readAppImageEnv() !== undefined
    ? undefined
    : agentLauncher({
        program: process.execPath,
        script: join(import.meta.dirname, "bridge.js"),
        toolsFile: agentToolsFile,
        launch: [
          ...(app.isPackaged ? [] : [app.getAppPath()]),
          ...(app.commandLine.hasSwitch("user-data-dir") ? [`--user-data-dir=${dataDir}`] : []),
        ],
      });

const acpDetectRuntime = nodeAcpDetectRuntime(process.platform, readPathEnv());
const acpStdioBridge: AcpStdioBridge | undefined =
  launcher === undefined
    ? undefined
    : { command: launcher.command, args: launcher.args, env: Object.entries(launcher.env).map(([name, value]) => ({ name, value })) };
const acp = new AcpManager({
  detect: () => detectAcpAgents(acpDetectRuntime),
  spawn: spawnAcpProcess,
  createToken: (name) => {
    // The same agent as outside the app, so it keeps its phone and permissions.
    const own = openNamedTokens().forClient(name === "gemini" ? "gemini-cli" : name);
    if (own !== undefined) return own;
    const token = openNamedTokens().create(name);
    hub.notifyState();
    return token;
  },
  revokeToken: (tokenId) => {
    if (openNamedTokens().isForClient(tokenId)) return;
    const removed = openNamedTokens().revoke(tokenId);
    if (removed !== undefined) hub.revokeNamedToken(removed.name);
  },
  mcpPort: config.mcpPort,
  ...(acpStdioBridge === undefined ? {} : { stdioBridge: acpStdioBridge }),
  cwd: () => app.getPath("home"),
  resolveDeviceName: async (serial) => {
    try {
      const devices = await listDevices(runAdb);
      const device = devices.find((item) => item.serial === serial);
      return device === undefined ? undefined : displayName(device);
    } catch {
      return undefined;
    }
  },
  send: sendAcpEvent,
});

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

ipcMain.handle(IPC.connectAdbInfo, async (event): Promise<ConnectAdbInfo> => {
  if (!isTrusted(event)) return { adbPath: "", platform: "unknown", error: "Not allowed." };
  try {
    const version = (await runAdb(["version"], { timeoutMs: 4000 })).toString("utf8").trim();
    return {
      adbPath: core.adbPath(),
      platform: process.platform,
      ...(version === "" ? {} : { version }),
    };
  } catch (error) {
    return { adbPath: core.adbPath(), platform: process.platform, error: errorText(error) };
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

function emptySwitchCapabilities(): SwitchCapabilities {
  return { ip: "", probe: {}, actions: [], warning: SWITCH_ONLINE_BAN_WARNING };
}

function failedSwitchUpdateCheck(error: string): SwitchUpdateCheck {
  return {
    checkedAt: new Date().toISOString(),
    installed: {},
    updates: { atmosphere: "unknown", hekate: "unknown" },
    errors: [error],
    warning: SWITCH_ONLINE_BAN_WARNING,
  };
}

function switchInputActionFrom(data: z.infer<typeof switchInputActionSchema>): SwitchInputAction {
  switch (data.kind) {
    case "tap":
    case "touch":
      return { kind: data.kind, x: data.x, y: data.y };
    case "button_press":
    case "button_release":
      return { kind: data.kind, button: data.button };
    case "stick":
      return {
        kind: "stick",
        ...(data.stick === undefined ? {} : { stick: data.stick }),
        x: data.x,
        y: data.y,
      };
  }
}

ipcMain.handle(IPC.switchProbe, async (event, raw: unknown): Promise<SwitchCapabilities> => {
  if (!isTrusted(event)) return emptySwitchCapabilities();
  const parsed = switchProbeSchema.safeParse(raw);
  if (!parsed.success) return emptySwitchCapabilities();
  try {
    return await switchService.probe(parsed.data.ip);
  } catch (error) {
    logError("switch", "Could not probe the Switch:", error);
    return emptySwitchCapabilities();
  }
});

ipcMain.handle(IPC.switchScreenshot, async (event, raw: unknown): Promise<SwitchScreenshotResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = switchScreenshotSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return switchService.screenshot(parsed.data.ip);
});

ipcMain.handle(IPC.switchInput, async (event, raw: unknown) => {
  if (!isTrusted(event)) return { ok: false as const, error: "Not allowed." };
  const parsed = switchInputActionSchema.safeParse(raw);
  if (!parsed.success) return { ok: false as const, error: firstIssue(parsed.error) };
  return switchService.input(parsed.data.ip, switchInputActionFrom(parsed.data));
});

ipcMain.handle(IPC.switchReleaseCheck, async (event, raw: unknown): Promise<SwitchUpdateCheck> => {
  if (!isTrusted(event)) return failedSwitchUpdateCheck("Not allowed.");
  const parsed = switchReleaseCheckSchema.safeParse(raw ?? {});
  if (!parsed.success) return failedSwitchUpdateCheck(firstIssue(parsed.error));
  try {
    return await switchService.releaseCheck(parsed.data.ip);
  } catch (error) {
    return failedSwitchUpdateCheck(errorText(error));
  }
});

ipcMain.handle(IPC.switchChooseFolder, async (event, raw: unknown): Promise<SwitchChooseFolderResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = switchChooseFolderSchema.safeParse(raw ?? {});
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    return await switchService.chooseFolder();
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.switchSdInstall, async (event, raw: unknown): Promise<SwitchSdInstallResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = switchSdInstallSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return switchService.installSd(parsed.data.project);
});

ipcMain.handle(IPC.switchListFiles, async (event, raw: unknown): Promise<SwitchFileListResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = switchListFilesSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return switchService.listFiles(parsed.data.ip, parsed.data.path);
});

ipcMain.handle(IPC.switchCopyFrom, async (event, raw: unknown): Promise<SwitchTransferResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = switchCopyFromSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return switchService.copyFromSwitch(parsed.data.ip, parsed.data.remote_path, parsed.data.local_path);
});

ipcMain.handle(IPC.filesChooseRoot, async (event): Promise<ChooseFolderResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  return filesService.chooseRoot();
});

ipcMain.handle(IPC.filesListLocal, (event, raw: unknown): LocalListResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = filesListLocalSchema.safeParse(raw ?? {});
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return filesService.listLocal(parsed.data.path);
});

ipcMain.handle(IPC.filesListAndroid, async (event, raw: unknown): Promise<DeviceFileListResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = filesListAndroidSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return filesService.listAndroid(parsed.data.serial, parsed.data.path);
});

ipcMain.handle(IPC.filesPullAndroid, async (event, raw: unknown): Promise<FileTransferResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = filesPullAndroidSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const result = await filesService.pullAndroid(parsed.data.serial, parsed.data.remote_path, parsed.data.local_dir);
  usage.filesCopied(result.ok, parsed.data.serial);
  return result;
});

ipcMain.handle(IPC.filesPushAndroid, async (event, raw: unknown): Promise<FileTransferResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = filesPushAndroidSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const result = await filesService.pushAndroid(parsed.data.serial, parsed.data.local_path, parsed.data.remote_dir);
  usage.filesCopied(result.ok, parsed.data.serial);
  return result;
});

ipcMain.handle(IPC.filesPreviewLocal, (event, raw: unknown): FilePreviewResult => {
  if (!isTrusted(event)) return { kind: "error", error: "Not allowed." };
  const parsed = filesPreviewLocalSchema.safeParse(raw);
  if (!parsed.success) return { kind: "error", error: firstIssue(parsed.error) };
  return filesService.readLocalPreview(parsed.data.path);
});

ipcMain.handle(IPC.filesPreviewAndroid, async (event, raw: unknown): Promise<FilePreviewResult> => {
  if (!isTrusted(event)) return { kind: "error", error: "Not allowed." };
  const parsed = filesPreviewAndroidSchema.safeParse(raw);
  if (!parsed.success) return { kind: "error", error: firstIssue(parsed.error) };
  return filesService.readAndroidPreview(parsed.data.serial, parsed.data.path);
});

ipcMain.handle(IPC.switchCopyTo, async (event, raw: unknown): Promise<SwitchTransferResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = switchCopyToSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return switchService.copyToSwitch(parsed.data.ip, parsed.data.local_path, parsed.data.remote_path);
});

ipcMain.handle(IPC.switchBackupSaves, async (event, raw: unknown): Promise<SwitchTransferResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = switchBackupSavesSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return switchService.backupSaves(parsed.data.ip, parsed.data.remote_folder, parsed.data.local_folder);
});

ipcMain.handle(IPC.switchRestoreSaves, async (event, raw: unknown): Promise<SwitchTransferResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = switchRestoreSavesSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return switchService.restoreSaves(parsed.data.ip, parsed.data.local_folder, parsed.data.remote_folder);
});

ipcMain.handle(IPC.switchInstallHomebrew, async (event, raw: unknown): Promise<SwitchTransferResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = switchInstallHomebrewSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return switchService.installHomebrew(parsed.data.ip, parsed.data.local_path);
});

ipcMain.handle(IPC.switchPullAlbum, async (event, raw: unknown): Promise<SwitchTransferResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = switchPullAlbumSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return switchService.pullAlbum(parsed.data.ip, parsed.data.local_folder);
});

ipcMain.handle(IPC.switchChooseInstallFiles, async (event, raw: unknown): Promise<SwitchChooseFilesResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = switchChooseFilesSchema.safeParse(raw ?? {});
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return switchService.chooseInstallFiles();
});

ipcMain.handle(IPC.switchNetworkInstall, async (event, raw: unknown): Promise<SwitchNetworkInstallResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = switchNetworkInstallSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return switchService.networkInstall(parsed.data.ip, parsed.data.local_paths);
});

ipcMain.handle(IPC.switchHbmenuFix, async (event, raw: unknown): Promise<DoctorFixOutcome> => {
  if (!isTrusted(event)) return { ok: false, message: "Not allowed." };
  const parsed = switchHbmenuFixSchema.safeParse(raw ?? {});
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  try {
    return await switchService.doctorFix(parsed.data.ip ?? "", SWITCH_HOMEBREW_FIX_ID);
  } catch (error) {
    return { ok: false, message: errorText(error) };
  }
});

ipcMain.handle(IPC.switchOpenHbmenu, async (event, raw: unknown): Promise<SwitchActionResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = switchOpenHbmenuSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return switchService.openHomebrewMenu(parsed.data.ip);
});

function doctorTargetFrom(data: {
  readonly kind: "android" | "switch";
  readonly serial?: string | undefined;
  readonly ip?: string | undefined;
}): DoctorTarget {
  return {
    kind: data.kind,
    id: data.kind === "switch" ? (data.ip ?? "") : (data.serial ?? ""),
  };
}

function doctorErrorCheck(explanation: string): DoctorCheck {
  return { id: "doctor", title: "Device doctor", status: "fail", explanation };
}

ipcMain.handle(IPC.doctorList, async (event, raw: unknown): Promise<{ checks: readonly DoctorCheck[] }> => {
  if (!isTrusted(event)) return { checks: [doctorErrorCheck("Not allowed.")] };
  const parsed = doctorListInputSchema.safeParse(raw);
  if (!parsed.success) return { checks: [doctorErrorCheck(firstIssue(parsed.error))] };
  try {
    return await hub.doctorList({ id: "user", nickname: "you", slot: 1 }, doctorTargetFrom(parsed.data));
  } catch (error) {
    return { checks: [doctorErrorCheck(errorText(error))] };
  }
});

ipcMain.handle(IPC.doctorCheck, async (event, raw: unknown): Promise<{ check: DoctorCheck }> => {
  if (!isTrusted(event)) return { check: doctorErrorCheck("Not allowed.") };
  const parsed = doctorCheckInputSchema.safeParse(raw);
  if (!parsed.success) return { check: doctorErrorCheck(firstIssue(parsed.error)) };
  try {
    return await hub.doctorCheck({ id: "user", nickname: "you", slot: 1 }, doctorTargetFrom(parsed.data), parsed.data.check_id);
  } catch (error) {
    return { check: doctorErrorCheck(errorText(error)) };
  }
});

ipcMain.handle(IPC.doctorFix, async (event, raw: unknown): Promise<DoctorFixOutcome> => {
  if (!isTrusted(event)) return { ok: false, message: "Not allowed." };
  const parsed = doctorFixInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  try {
    return await hub.doctorFix({ id: "user", nickname: "you", slot: 1 }, doctorTargetFrom(parsed.data), parsed.data.fix_id);
  } catch (error) {
    return { ok: false, message: errorText(error) };
  }
});

ipcMain.handle(IPC.agentsState, (event) => {
  if (!isTrusted(event)) return undefined;
  listeningWindows.add(event.sender.id);
  return hub.state();
});

ipcMain.handle(IPC.waitingQuestions, (event) => (isTrusted(event) ? questionWindow.waiting() : []));

ipcMain.handle(IPC.closeLiveView, (event) => {
  if (isTrusted(event)) liveView?.closedByUser();
});

ipcMain.handle(IPC.openFullApp, (event) => {
  if (isTrusted(event)) showMainWindow();
});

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
  if (removed === undefined) return;
  hub.takePhones(removed.name);
  hub.revokeNamedToken(removed.name);
});

ipcMain.handle(IPC.regenerateNamedToken, (event, rawId: unknown): NamedTokenResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const id = namedTokenIdSchema.safeParse(rawId);
  const token = id.success ? openNamedTokens().regenerate(id.data) : undefined;
  if (token === undefined) return { ok: false, error: "That agent was removed already. Add it again." };
  hub.revokeNamedToken(token.name);
  return { ok: true, token };
});

ipcMain.handle(IPC.revokePermission, (event, rawId: unknown) => {
  if (!isTrusted(event)) return;
  const id = promptIdSchema.safeParse(rawId);
  if (id.success) hub.revokePermission(id.data);
});

ipcMain.handle(IPC.setPaused, (event, paused: unknown) => {
  if (isTrusted(event) && typeof paused === "boolean") hub.setPaused(paused);
});

ipcMain.handle(IPC.agentPause, (event, raw: unknown) => {
  if (!isTrusted(event)) return;
  const parsed = agentPauseRequestSchema.safeParse(raw);
  if (parsed.success) hub.setAgentPaused(parsed.data.nickname, parsed.data.paused);
});

ipcMain.handle(IPC.agentPhones, (event, raw: unknown) => {
  if (!isTrusted(event)) return;
  const parsed = agentPhonesRequestSchema.safeParse(raw);
  if (parsed.success) hub.setAgentPhones(parsed.data.nickname, parsed.data.phones);
});

ipcMain.handle(IPC.agentPolicy, (event, raw: unknown) => {
  if (!isTrusted(event)) return;
  const parsed = agentPolicyRequestSchema.safeParse(raw);
  if (parsed.success) hub.setAgentPolicy(parsed.data.name, parsed.data);
});

ipcMain.handle(IPC.helpersInYolo, (event, raw: unknown) => {
  if (!isTrusted(event)) return;
  const parsed = z.object({ on: z.boolean() }).strict().safeParse(raw);
  if (parsed.success) hub.setHelpersInYolo(parsed.data.on);
});

ipcMain.handle(IPC.phoneReadOnly, (event, raw: unknown) => {
  if (!isTrusted(event)) return;
  const parsed = readOnlyRequestSchema.safeParse(raw);
  if (parsed.success) hub.setPhoneReadOnly(parsed.data.serial, parsed.data.readOnly);
});

ipcMain.handle(IPC.phoneGive, (event, raw: unknown) => {
  if (!isTrusted(event)) return;
  const parsed = givePhoneRequestSchema.safeParse(raw);
  if (parsed.success) hub.givePhone(parsed.data.serial, parsed.data.agent);
});

ipcMain.handle(IPC.agentPermissionRemove, (event, raw: unknown) => {
  if (!isTrusted(event)) return;
  const parsed = removeAgentPermissionRequestSchema.safeParse(raw);
  if (!parsed.success) return;
  const { agentName, serial, capability, scope, id } = parsed.data;
  hub.removeAgentPermission({
    agentName,
    serial,
    capability,
    scope,
    ...(id === undefined ? {} : { id }),
  });
});

ipcMain.handle(IPC.agentDisconnect, (event, raw: unknown) => {
  if (!isTrusted(event)) return;
  const parsed = agentNicknameRequestSchema.safeParse(raw);
  if (parsed.success) hub.disconnectAgent(parsed.data.nickname);
});

ipcMain.on(IPC.answerPermission, (event, rawId: unknown, rawAnswer: unknown) => {
  const id = promptIdSchema.safeParse(rawId);
  const answer = permissionAnswerSchema.safeParse(rawAnswer);
  if (isTrusted(event) && id.success && answer.success) {
    hub.answerPermission(id.data, answer.data);
    presence?.closeRequest(id.data);
  }
});

ipcMain.on(IPC.answerQuestion, (event, rawId: unknown, rawReply: unknown) => {
  const id = promptIdSchema.safeParse(rawId);
  const reply = questionReplySchema.safeParse(rawReply);
  if (isTrusted(event) && id.success && reply.success) hub.answerQuestion(id.data, reply.data);
});

ipcMain.on(IPC.captureResult, (event, raw: unknown) => {
  const result = captureResultSchema.safeParse(raw);
  if (isTrusted(event) && result.success) hub.captureResult(result.data);
});

ipcMain.on(IPC.signatureResult, (event, raw: unknown) => {
  const result = signatureResultSchema.safeParse(raw);
  if (isTrusted(event) && result.success) hub.signatureResult(result.data);
});

ipcMain.handle(IPC.acpDetect, (event): AcpAgentInfo[] => (isTrusted(event) ? acp.detect() : []));

ipcMain.handle(IPC.acpStart, async (event, raw: unknown): Promise<AcpStartResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = acpStartRequestSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return acp.start(parsed.data.agentId);
});

ipcMain.handle(IPC.acpPrompt, async (event, raw: unknown): Promise<AcpPromptResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = acpPromptRequestSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return acp.prompt(parsed.data.sessionId, parsed.data.text);
});

ipcMain.handle(IPC.acpCancel, (event, raw: unknown) => {
  if (!isTrusted(event)) return;
  const parsed = acpSessionIdSchema.safeParse(raw);
  if (parsed.success) acp.cancel(parsed.data);
});

ipcMain.handle(IPC.acpStop, (event, raw: unknown) => {
  if (!isTrusted(event)) return;
  const parsed = acpSessionIdSchema.safeParse(raw);
  if (parsed.success) acp.stop(parsed.data);
});

ipcMain.handle(IPC.acpPermission, (event, raw: unknown) => {
  if (!isTrusted(event)) return;
  const parsed = acpPermissionResponseSchema.safeParse(raw);
  if (parsed.success) acp.respondPermission(parsed.data.requestId, parsed.data.optionId);
});

ipcMain.handle(IPC.copyText, async (event, raw: unknown) => {
  const text = copyTextSchema.safeParse(raw);
  if (isTrusted(event) && text.success) await clipboard.writeText(text.data);
});

/** Each app gets a token of its own when Ghosthands is added to it. Until then a preview shows a stand-in. */
function mcpConnection(id: ClientId): McpConnection {
  return {
    url: `http://127.0.0.1:${config.mcpPort}/mcp`,
    token: openNamedTokens().forClient(id)?.token ?? "gh_a-new-token-just-for-this-app",
    launcher,
  };
}

ipcMain.handle(IPC.clientsList, (event): ClientInfo[] => {
  if (!isTrusted(event)) return [];
  return detectClients({
    platform: clientPlatform,
    env: clientEnv,
    fs: nodeConfigureFs,
    connection: mcpConnection,
  });
});

ipcMain.handle(IPC.clientsConfigure, (event, rawIds: unknown): ClientResult[] => {
  if (!isTrusted(event)) return [];
  const ids = configureClientsSchema.safeParse(rawIds);
  if (!ids.success) return [];
  for (const id of ids.data) openNamedTokens().ensureForClient(id);
  hub.notifyState();
  return configureClients(ids.data, {
    platform: clientPlatform,
    env: clientEnv,
    fs: nodeConfigureFs,
    connection: mcpConnection,
  });
});

ipcMain.handle(IPC.clientsRemove, (event, rawIds: unknown): ClientResult[] => {
  if (!isTrusted(event)) return [];
  const ids = configureClientsSchema.safeParse(rawIds);
  if (!ids.success) return [];
  const results = removeClients(ids.data, {
    platform: clientPlatform,
    env: clientEnv,
    fs: nodeConfigureFs,
    connection: mcpConnection,
  });
  for (const result of results) {
    const token = result.ok ? openNamedTokens().forClient(result.id) : undefined;
    if (token === undefined) continue;
    openNamedTokens().revoke(token.id);
    hub.takePhones(token.name);
    hub.revokeNamedToken(token.name);
  }
  return results;
});

ipcMain.handle(IPC.clientsPreview, (event, raw: unknown): ClientConfigPreview => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = clientPreviewRequestSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return previewClient(parsed.data.id, parsed.data.action, {
    platform: clientPlatform,
    env: clientEnv,
    fs: nodeConfigureFs,
    connection: mcpConnection,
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
    logError("macros", "Could not list macros:", error);
    return [];
  }
});

ipcMain.handle(IPC.macrosCreate, (event, raw: unknown): MacroResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = createMacroSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    return {
      ok: true,
      macro: hub.saveMacro("user", parsed.data.name, parsed.data.steps, {
        ...(parsed.data.about === undefined ? {} : { about: parsed.data.about }),
        ...(parsed.data.devices === undefined ? {} : { devices: parsed.data.devices }),
      }),
    };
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
      ...(parsed.data.about === undefined ? {} : { about: parsed.data.about }),
      ...(parsed.data.devices === undefined ? {} : { devices: parsed.data.devices }),
      ...(parsed.data.steps === undefined ? {} : { steps: parsed.data.steps }),
    };
    return { ok: true, macro: hub.updateMacro(parsed.data.id, patch, "user") };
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
    usage.macroRun(true);
    return { ok: true, result };
  } catch (error) {
    usage.macroRun(false);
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

ipcMain.handle(IPC.macrosStart, async (event, raw: unknown): Promise<MacroStartResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = macroStartSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    const result = await macroRuns.start(parsed.data, { kind: "user", name: "user", riskAllowed: false }, "user");
    usage.macroRun(result.ok);
    return result;
  } catch (error) {
    usage.macroRun(false);
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.macrosStop, (event, rawRunId: unknown): void => {
  if (!isTrusted(event)) return;
  const parsed = macroRunIdSchema.safeParse(rawRunId);
  if (!parsed.success) return;
  macroRuns.stop(parsed.data);
});

ipcMain.handle(IPC.macrosRuns, (event): MacroRunProgress[] => {
  if (!isTrusted(event)) return [];
  return [...macroRuns.list()];
});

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
    return { ok: true, macro: hub.importMacro(raw, { file: true }) };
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

// Macro recording and remembered steps: the state and list stay in memory only.
const macroDeviceNameSchema = z.string().min(1).max(300);
const emptyMacroDraft = { devices: [], steps: [], choices: [], notes: [] } as const;
core.macroStore.onChange(() => {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.macrosChanged);
  }
});
core.macroTrail.onChange((state) => {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.macrosRecording, state);
  }
});
ipcMain.handle(IPC.macrosRecord, (event): void => {
  if (isTrusted(event)) core.macroTrail.startRecording();
});
ipcMain.handle(IPC.macrosRecordStop, async (event) => {
  if (!isTrusted(event)) return { recording: false };
  await hub.settleUserInput();
  return core.macroTrail.stopRecording();
});
ipcMain.handle(IPC.macrosRecordDiscard, (event): void => {
  if (isTrusted(event)) core.macroTrail.discardRecording();
});
ipcMain.handle(IPC.macrosLastSteps, (event, rawDevice: unknown) => {
  if (!isTrusted(event)) return emptyMacroDraft;
  const device = macroDeviceNameSchema.safeParse(rawDevice);
  if (!device.success) return emptyMacroDraft;
  return core.macroTrail.lastMacroSteps(device.data);
});

ipcMain.handle(IPC.schedulesList, (event): Schedule[] => {
  if (!isTrusted(event)) return [];
  try {
    return scheduleStore.list();
  } catch (error) {
    logError("macros", "Could not list schedules:", error);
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
const DENIED_AUDIO_PLAN: AudioSetupPlan = buildAudioSetupPlan({
  platform: audioPlatformFor(process.platform),
  scanOk: false,
  scanError: "Not allowed.",
  options: {
    windowsAudioHelper: false,
    phoneAudioDex: false,
    tools: { pactl: false, pwDump: false, pwCat: false, pacat: false, parec: false },
  },
});
const UNKNOWN_AUDIO_ROUTE: PhoneAudioRoute = {
  kind: "unknown",
  playing: false,
  bluetoothActive: false,
  label: "Audio route unknown",
};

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

ipcMain.handle(IPC.cameraState, (event, rawSerial: unknown): CameraModeState => {
  const serial = serialSchema.optional().safeParse(rawSerial);
  return isTrusted(event) && serial.success ? camera.state(serial.data) : STOPPED_CAMERA_STATE;
});

ipcMain.handle(IPC.cameraList, async (event, rawSerial: unknown) => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const serial = serialSchema.safeParse(rawSerial);
  if (!serial.success) return { ok: false, error: "That device serial is not valid." };
  return camera.listCameras(serial.data);
});

ipcMain.handle(IPC.cameraLenses, async (event, rawSerial: unknown): Promise<CameraLensesResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const serial = serialSchema.safeParse(rawSerial);
  if (!serial.success) return { ok: false, error: "That device serial is not valid." };
  try {
    return { ok: true, lenses: await camera.lenses(serial.data) };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.cameraChange, async (event, raw: unknown): Promise<CameraChangeResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const request = z.object({ serial: serialSchema, change: proChangeSchema }).strict().safeParse(raw);
  if (!request.success) return { ok: false, error: firstIssue(request.error) };
  try {
    const settings = await camera.change(request.data.serial, request.data.change);
    const state = camera.state(request.data.serial);
    const measured = state.pro !== undefined && state.pro !== false ? state.pro.measured : undefined;
    return { ok: true, settings, ...(measured === undefined ? {} : { measured }) };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.cameraPhoto, async (event, raw: unknown): Promise<CameraPhotoResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const request = z.object({ serial: serialSchema, request: photoRequestSchema }).strict().safeParse(raw);
  if (!request.success) return { ok: false, error: firstIssue(request.error) };
  try {
    const outcome = await camera.photo(request.data.serial, request.data.request);
    return {
      ok: true,
      files: outcome.files,
      taken: outcome.taken,
      settings: outcome.settings,
      ...(outcome.preview === undefined
        ? {}
        : { preview: `data:image/jpeg;base64,${Buffer.from(outcome.preview.jpeg).toString("base64")}` }),
    };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.cameraRecordStart, async (event, rawSerial: unknown): Promise<CameraRecordStartResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const serial = serialSchema.safeParse(rawSerial);
  if (!serial.success) return { ok: false, error: "That device serial is not valid." };
  try {
    const started = await camera.recordStart(serial.data);
    return { ok: true, ...(started.folder === undefined ? {} : { folder: started.folder }) };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.cameraRecordStop, async (event, rawSerial: unknown): Promise<CameraRecordStopResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const serial = serialSchema.safeParse(rawSerial);
  if (!serial.success) return { ok: false, error: "That device serial is not valid." };
  try {
    const stopped = await camera.recordStop(serial.data);
    return { ok: true, files: stopped.files };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.cameraOpenFolder, async (event): Promise<void> => {
  if (!isTrusted(event)) return;
  mkdirSync(cameraFolder, { recursive: true });
  await shell.openPath(cameraFolder);
});

ipcMain.handle(IPC.cameraStart, async (event, rawSettings: unknown) => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const settings = cameraSettingsSchema.safeParse(rawSettings);
  if (!settings.success) return { ok: false, error: firstIssue(settings.error) };
  if (dualCamera.isRunningOn(settings.data.serial)) {
    return { ok: false, error: "Stop both camera previews before starting one camera." };
  }
  if (!existsSync(serverPath)) {
    return { ok: false, error: "scrcpy-server is missing. Run pnpm fetch:scrcpy, then try again." };
  }
  try {
    await camera.start(settings.data);
    return { ok: true };
  } catch (error) {
    logError("camera", "Camera failed to start:", error);
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.cameraStop, (event, rawSerial: unknown) => {
  const serial = serialSchema.optional().safeParse(rawSerial);
  if (isTrusted(event) && serial.success) camera.stop(serial.data);
});

ipcMain.handle(IPC.cameraWebcam, async (event, raw: unknown): Promise<CameraActionResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const request = z.object({ serial: serialSchema, on: z.boolean() }).strict().safeParse(raw);
  if (!request.success) return { ok: false, error: firstIssue(request.error) };
  try {
    await camera.setWebcam(request.data.serial, request.data.on);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

const mediaWindows = new Set<number>();
/** The window that composes the combined camera. */
let combinedOwner: number | undefined;

/** Drops what a window watched or composed once it reloads or closes. */
function followMediaWindow(contents: WebContents): void {
  const { id } = contents;
  if (mediaWindows.has(id)) return;
  mediaWindows.add(id);
  const forget = (): void => {
    mediaViewers.forget(id);
    if (combinedOwner === id) combinedCamera.stop();
  };
  contents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) forget();
  });
  contents.once("destroyed", () => {
    forget();
    mediaWindows.delete(id);
  });
}

ipcMain.handle(IPC.mediaWatch, (event, raw: unknown) => {
  const source = mediaSourceIdSchema.safeParse(raw);
  if (!isTrusted(event) || !source.success) return;
  const contents = event.sender;
  followMediaWindow(contents);
  mediaViewers.watch(
    { id: contents.id, isDestroyed: () => contents.isDestroyed(), send: (item) => contents.send(IPC.mediaEvent, item) },
    source.data,
  );
});

ipcMain.handle(IPC.mediaUnwatch, (event, raw: unknown) => {
  const source = mediaSourceIdSchema.safeParse(raw);
  if (isTrusted(event) && source.success) mediaViewers.unwatch(event.sender.id, source.data);
});

ipcMain.handle(IPC.obsAddress, (event, raw: unknown): ObsAddressResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const id = mediaSourceIdSchema.safeParse(raw);
  const source = id.success ? parseMediaSource(id.data) : undefined;
  if (!id.success || source === undefined) return { ok: false, error: "That video source is not valid." };
  if (!hub.state().listening) return { ok: false, error: "The local server is not running. See Settings, Agents and permissions." };
  const keys = openObsKeys(true);
  if (keys === undefined) return { ok: false, error: "Could not create the address. Try again." };
  const path =
    source.kind === "combined"
      ? id.data
      : `${source.kind}/${encodeURIComponent(lastingPhoneId(source.phone))}/${encodeURIComponent(source.part)}`;
  return { ok: true, url: `http://127.0.0.1:${config.mcpPort}/obs/${keys.token}/${path}` };
});

ipcMain.handle(IPC.obsRenew, (event) => {
  if (!isTrusted(event)) return;
  openObsKeys(true)?.regenerate();
  obsHttp.closeAll();
});

ipcMain.handle(IPC.combinedStart, async (event, webcam: unknown): Promise<CombinedStartResult> => {
  if (!isTrusted(event) || typeof webcam !== "boolean") return { ok: false, webcam: false, message: "Not allowed." };
  followMediaWindow(event.sender);
  combinedOwner = event.sender.id;
  return combinedCamera.start(webcam);
});

ipcMain.on(IPC.combinedFrame, (event, raw: unknown) => {
  const frame = combinedFrameSchema.safeParse(raw);
  if (isTrusted(event) && frame.success) combinedCamera.frame(frame.data);
});

ipcMain.handle(IPC.combinedStop, (event) => {
  if (isTrusted(event)) combinedCamera.stop();
});

ipcMain.on(IPC.mediaPicture, (event, raw: unknown) => {
  const result = pictureResultSchema.safeParse(raw);
  if (isTrusted(event) && result.success) cameraPictures.answer(result.data);
});

const noInputSchema = z.undefined();

ipcMain.handle(IPC.dualCameraStart, async (event, rawSerial: unknown): Promise<CameraActionResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const serial = dualCameraStartSchema.safeParse({ serial: rawSerial });
  if (!serial.success) return { ok: false, error: "That device serial is not valid." };
  if (camera.state(serial.data.serial).running) {
    return { ok: false, error: "Stop the current camera preview before opening both cameras." };
  }
  try {
    await dualCamera.start(serial.data.serial);
    return { ok: true };
  } catch (error) {
    logError("camera", "Dual camera failed to start:", error);
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.dualCameraStop, (event, rawSerial: unknown) => {
  const serial = serialSchema.safeParse(rawSerial);
  if (isTrusted(event) && serial.success) dualCamera.stop(serial.data);
});

ipcMain.handle(IPC.cameraRegister, async (event, raw: unknown): Promise<CameraActionResult> => {
  if (!isTrusted(event) || !noInputSchema.safeParse(raw).success) return { ok: false, error: "Not allowed." };
  return registerWindowsCameraHelper({
    platform: process.platform,
    helperPath: cameraHelperPath,
    exists: (path) => existsSync(path),
  });
});

// ---- Phone audio ----

ipcMain.handle(IPC.audioSetupPlan, async (event, raw: unknown): Promise<AudioSetupPlan> => {
  if (!isTrusted(event) || !noInputSchema.safeParse(raw).success) return DENIED_AUDIO_PLAN;
  try {
    return await detectAudioPlan();
  } catch (error) {
    return buildAudioSetupPlan({
      platform: audioPlatformFor(process.platform),
      scanOk: false,
      scanError: errorText(error),
      options: {
        windowsAudioHelper: existsSync(windowsAudioHelperPath),
        phoneAudioDex: existsSync(phoneAudioDexPath),
        tools: { pactl: false, pwDump: false, pwCat: false, pacat: false, parec: false },
      },
    });
  }
});

ipcMain.handle(IPC.audioStatus, async (event, rawSerial: unknown): Promise<AudioStatus> => {
  if (!isTrusted(event)) {
    return { plan: DENIED_AUDIO_PLAN, phoneMic: phoneMicService.state(), phoneSpeaker: phoneSpeakerService.state() };
  }
  let serial: string | undefined;
  if (rawSerial !== undefined && rawSerial !== null) {
    const parsed = serialSchema.safeParse(rawSerial);
    if (!parsed.success) {
      return { plan: DENIED_AUDIO_PLAN, phoneMic: phoneMicService.state(), phoneSpeaker: phoneSpeakerService.state() };
    }
    serial = parsed.data;
  }
  const plan = await detectAudioPlan().catch(() => DENIED_AUDIO_PLAN);
  let route: PhoneAudioRoute | undefined;
  if (serial !== undefined) {
    try {
      route = await readPhoneAudioRoute({ runAdb, serial });
    } catch {
      route = undefined;
    }
  }
  return {
    plan,
    phoneMic: phoneMicService.state(),
    phoneSpeaker: phoneSpeakerService.state(),
    ...(route === undefined ? {} : { route }),
  };
});

ipcMain.handle(IPC.audioState, (event, raw: unknown): AudioStateEvent => {
  if (!isTrusted(event) || !noInputSchema.safeParse(raw).success) {
    return { phoneMic: phoneMicService.state(), phoneSpeaker: phoneSpeakerService.state() };
  }
  return { phoneMic: phoneMicService.state(), phoneSpeaker: phoneSpeakerService.state() };
});

ipcMain.handle(IPC.audioRoute, async (event, rawSerial: unknown): Promise<PhoneAudioRoute> => {
  if (!isTrusted(event)) return UNKNOWN_AUDIO_ROUTE;
  const parsed = serialSchema.safeParse(rawSerial);
  if (!parsed.success) return UNKNOWN_AUDIO_ROUTE;
  try {
    return await readPhoneAudioRoute({ runAdb, serial: parsed.data });
  } catch {
    return UNKNOWN_AUDIO_ROUTE;
  }
});

ipcMain.handle(IPC.phoneMicStart, async (event, rawSerial: unknown): Promise<PhoneMicActionResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = serialSchema.safeParse(rawSerial);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    return { ok: true, phoneMic: await phoneAudioControl.startPhoneMic(parsed.data) };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.phoneMicStop, async (event, raw: unknown): Promise<PhoneMicActionResult> => {
  if (!isTrusted(event) || !noInputSchema.safeParse(raw).success) return { ok: false, error: "Not allowed." };
  try {
    return { ok: true, phoneMic: await phoneMicService.stop() };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.phoneSpeakerStart, async (event, rawSerial: unknown): Promise<PhoneSpeakerActionResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = serialSchema.safeParse(rawSerial);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    return { ok: true, phoneSpeaker: await phoneAudioControl.startPhoneSpeaker(parsed.data) };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.phoneSpeakerStop, async (event, raw: unknown): Promise<PhoneSpeakerActionResult> => {
  if (!isTrusted(event) || !noInputSchema.safeParse(raw).success) return { ok: false, error: "Not allowed." };
  try {
    return { ok: true, phoneSpeaker: await phoneSpeakerService.stop() };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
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
    const state = await updateService.checkNow();
    usage.updateResult(state.phase === "error" ? "failed" : state.phase === "up-to-date" ? "up-to-date" : "unknown");
    return state;
  } catch (error) {
    usage.updateResult("failed");
    logError("updates", "Update check failed:", error instanceof Error ? error.message : "unknown error");
    return updateService.snapshot();
  }
});

ipcMain.handle(IPC.updatesRestart, (event, raw: unknown): UpdateActionResult => {
  if (!isTrusted(event) || !noInputSchema.safeParse(raw).success) return { ok: false, error: "Not allowed." };
  return updateService.restartToUpdate();
});

// ---- Helpers written by agents ----

ipcMain.handle(IPC.helpersList, (event): readonly WrittenHelper[] => (isTrusted(event) ? helperStore.list() : []));

for (const [channel, choose] of [
  [IPC.helpersAllow, (choice) => helperStore.allow(choice)],
  [IPC.helpersRemove, (choice) => helperStore.remove(choice)],
] as const satisfies readonly (readonly [string, (choice: HelperChoice) => void])[]) {
  ipcMain.handle(channel, (event, raw: unknown): HelperChoiceResult => {
    const choice = helperChoiceSchema.safeParse(raw);
    if (!isTrusted(event) || !choice.success) return { ok: false, error: "Not allowed." };
    try {
      choose(choice.data);
      const scope = helperChoiceScope(choice.data);
      if (scope !== undefined) hub.helpersChanged(scope);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  });
}

// ---- Knowledge ----

ipcMain.handle(IPC.knowledgeList, (event): readonly KnowledgeFile[] => (isTrusted(event) ? knowledgeStore.refresh() : []));

ipcMain.handle(IPC.knowledgeSave, (event, file: unknown, content: unknown): KnowledgeResult => {
  if (!isTrusted(event) || typeof file !== "string" || typeof content !== "string") return { ok: false, error: "Not allowed." };
  try {
    knowledgeStore.save(file, content);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.knowledgeDelete, (event, file: unknown): KnowledgeResult => {
  if (!isTrusted(event) || typeof file !== "string") return { ok: false, error: "Not allowed." };
  try {
    return knowledgeStore.delete(file) ? { ok: true } : { ok: false, error: "That page is already gone." };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.knowledgeFolder, async (event): Promise<void> => {
  if (!isTrusted(event)) return;
  mkdirSync(knowledgeDir, { recursive: true });
  await shell.openPath(knowledgeDir);
});

// ---- App adapters ----

const adapterFilters = [{ name: "App adapter", extensions: ["json"] }];
const MAX_ADAPTER_TEXT = 4_000_000;

ipcMain.handle(IPC.appNames, (event, raw: unknown): AppNames => {
  if (!isTrusted(event)) return {};
  const packages = z.array(gamePackageSchema).max(500).safeParse(raw);
  if (packages.success && packages.data.length > 0) {
    void listDevices(runAdb).then(
      (devices) => appNames.want(packages.data, devices.filter(isReady).map((device) => device.serial)),
      () => undefined,
    );
  }
  return appNames.names();
});

ipcMain.handle(IPC.adaptersList, (event): readonly AdapterSummary[] => (isTrusted(event) ? hub.listAdapters() : []));

ipcMain.handle(IPC.adaptersMaps, (event): readonly MapSummary[] => (isTrusted(event) ? hub.listMaps() : []));

ipcMain.handle(IPC.recognitionList, (event): readonly RecognitionState[] => (isTrusted(event) ? recognition.states() : []));

const recognitionPartSchema = z.enum(["text", "speech"]);

for (const [channel, work] of [
  [IPC.recognitionGet, (part: "text" | "speech") => recognition.get(part)],
  [IPC.recognitionRemove, (part: "text" | "speech") => recognition.remove(part)],
] as const) {
  ipcMain.handle(channel, async (event, raw: unknown): Promise<AdapterFileResult> => {
    const parsed = recognitionPartSchema.safeParse(raw);
    if (!isTrusted(event) || !parsed.success) return { ok: false, error: "Not allowed." };
    try {
      await work(parsed.data);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  });
}

ipcMain.handle(IPC.adaptersForgetMap, (event, raw: unknown): AdapterFileResult => {
  const parsed = gamePackageSchema.safeParse(raw);
  if (!isTrusted(event) || !parsed.success) return { ok: false, error: "Not allowed." };
  try {
    return hub.forgetMap(parsed.data) ? { ok: true } : { ok: false, error: "That map is already gone." };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.adaptersText, (event, raw: unknown): string | undefined => {
  const parsed = gamePackageSchema.safeParse(raw);
  return isTrusted(event) && parsed.success ? hub.adapterText(parsed.data, false) : undefined;
});

ipcMain.handle(IPC.adaptersSave, (event, raw: unknown): AdapterFileResult => {
  if (!isTrusted(event) || typeof raw !== "string" || raw.length > MAX_ADAPTER_TEXT) return { ok: false, error: "Not allowed." };
  try {
    hub.saveAdapterText(raw);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.adaptersDelete, (event, raw: unknown): AdapterFileResult => {
  const parsed = gamePackageSchema.safeParse(raw);
  if (!isTrusted(event) || !parsed.success) return { ok: false, error: "Not allowed." };
  try {
    return hub.deleteAdapter(parsed.data) ? { ok: true } : { ok: false, error: "That adapter is no longer saved." };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.adaptersImport, async (event): Promise<AdapterFileResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parent = BrowserWindow.fromWebContents(event.sender);
  const options = { title: "Import app adapter", filters: adapterFilters, properties: ["openFile" as const] };
  const picked = parent === null ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(parent, options);
  const file = picked.filePaths[0];
  if (picked.canceled || file === undefined) return { ok: false, error: "No file was chosen.", cancelled: true };
  try {
    if (statSync(file).size > MAX_ADAPTER_TEXT) return { ok: false, error: "That file is too large. App adapters are under 4 MB." };
    hub.saveAdapterText(readFileSync(file, "utf8"));
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.adaptersExport, async (event, raw: unknown): Promise<AdapterFileResult> => {
  const parsed = gamePackageSchema.safeParse(raw);
  if (!isTrusted(event) || !parsed.success) return { ok: false, error: "Not allowed." };
  const text = hub.adapterText(parsed.data, true);
  if (text === undefined) return { ok: false, error: "That adapter is no longer saved." };
  const parent = BrowserWindow.fromWebContents(event.sender);
  const options = { title: "Export app adapter", defaultPath: `${parsed.data}.json`, filters: adapterFilters };
  const picked = parent === null ? await dialog.showSaveDialog(options) : await dialog.showSaveDialog(parent, options);
  if (picked.canceled || picked.filePath === "") return { ok: false, error: "No file was chosen.", cancelled: true };
  try {
    writeFileSync(picked.filePath, text, "utf8");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.on(IPC.adaptersStopRules, (event, rawSerial: unknown, rawDisplay: unknown) => {
  const serial = serialSchema.safeParse(rawSerial);
  const display = roomIdSchema.safeParse(rawDisplay);
  if (isTrusted(event) && serial.success && display.success) hub.stopRules(serial.data, display.data);
});

// ---- Games ----

const gameProfileFilters = [{ name: "Game profile", extensions: ["json"] }];

ipcMain.handle(IPC.gamesProfiles, (event): GameProfile[] => {
  if (!isTrusted(event)) return [];
  try {
    return gameStore.list();
  } catch (error) {
    logError("games", "Could not list game profiles:", error);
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

registerDiagnostics({
  dataDir,
  isTrusted,
  getAdbPath: core.adbPath,
  adbSource: core.adbSourceLabel,
  runAdb,
  getHub: () => hub,
  getScreens: () => screens,
  getCamera: () => camera,
  getDualCamera: () => dualCamera,
  getPhoneMic: () => phoneMicService,
  getPhoneSpeaker: () => phoneSpeakerService,
  pauseAllAgents: () => {
    hub.setPaused(true);
  },
});

// Usage sharing: start, send every minute as the setting says, and send the last part on a clean quit.
let usageQuitDone = false;
app.on("will-quit", (event) => {
  if (usageQuitDone || !usage.hasLastReport) return;
  event.preventDefault();
  void usage.quit(!restartingToUpdate).finally(() => {
    usageQuitDone = true;
    app.quit();
  });
});
void app.whenReady().then(async () => {
  void usage.start();
  setInterval(() => {
    void usage.tick();
  }, USAGE_TICK_MS);
  globalShortcut.register(PAUSE_SHORTCUT, () => hub.setPaused(!hub.isPaused()));
  await core.listen(liveWindow === undefined ? undefined : windowsListening());
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  acp.stopAll();
});
}
