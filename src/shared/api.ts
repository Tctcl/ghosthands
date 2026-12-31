import type { AppsEvent, OpenApp } from "./desktops.js";
import type { BrowserInput, BrowsersEvent, ExtensionFolder, OpenBrowser, OwnBrowsersCode, OwnBrowsersState, SavedSession } from "./browsers.js";
import type { RecognitionPart, RecognitionState } from "./recognition.js";
import type { HelperChoice, HelperChoiceResult, WrittenHelper } from "./written-helpers.js";
import type { KnowledgeFile, KnowledgeResult } from "./knowledge.js";
import type { AdapterFileResult, AdapterSummary, MapSummary } from "./adapters/state.js";
import type {
  AgentsEvent,
  AgentsState,
  CaptureResult,
  NamedToken,
  NamedTokenResult,
  PermissionAnswer,
  PermissionPrompt,
  RemoveAgentPermissionRequest,
} from "./agents.js";
import type {
  AcpAgentInfo,
  AcpEvent,
  AcpPermissionResponse,
  AcpPromptRequest,
  AcpPromptResult,
  AcpStartRequest,
  AcpStartResult,
} from "./acp.js";
import type {
  AudioSetupPlan,
  AudioStateEvent,
  AudioStatus,
  PhoneAudioRoute,
  PhoneMicActionResult,
  PhoneSpeakerActionResult,
} from "./audio.js";
import type {
  CameraActionResult,
  CameraChangeResult,
  CameraEvent,
  CameraLensesResult,
  CameraListResult,
  CameraModeInfo,
  CameraModeState,
  CameraPhotoResult,
  CameraRecordStartResult,
  CameraRecordStopResult,
  CameraSettings,
} from "./camera.js";
import type { PhotoRequest, ProChange } from "./pro-camera.js";
import type { DualCameraEvent } from "./dual-camera.js";
import type { CombinedFrame, CombinedStartResult, MediaEvent, ObsAddressResult, PictureResult } from "./media.js";
import type { Device, DoctorCheck, DoctorFixOutcome, DoctorTarget } from "./devices.js";
import type { PhysicalDisplay } from "./displays.js";
import type { QuestionReply } from "./questions.js";
import type { ScreenInfo } from "./screen.js";
import type { ConnectActionOutcome, ConnectAdbInfo, ManualConnectInput, MdnsServicesResult, QrPairInput, QrPairResult, UsbDetectResult } from "./connect.js";
import type { ControlSetRequest, ControlState } from "./control.js";
import type { AgentPolicy } from "./levels.js";
import type { DeviceHealth } from "./health.js";
import type {
  GameForegroundResult,
  GameProfile,
  GameProfileDeleteResult,
  GameProfileExportResult,
  GameProfileResult,
  GameTouch,
} from "./games.js";
import type {
  BulkMacroTarget,
  Macro,
  MacroBulkOutcome,
  MacroDeleteResult,
  MacroDeviceSlot,
  MacroExportResult,
  MacroResult,
  MacroRunOutcome,
  MacroStep,
  MacroTarget,
  MacroWindowApi,
  NormalizedPoint,
} from "./macros.js";
import type {
  Schedule,
  ScheduleDeleteResult,
  ScheduleInput,
  ScheduleResult,
  ScheduleUpdateInput,
} from "./schedules.js";
import type {
  ChooseFolderResult,
  EmulatorCreateInput,
  EmulatorCreateResult,
  EmulatorInfo,
  FastbootIdentifyResult,
  FastbootRebootResult,
  PullFolderResult,
  RescueActionResult,
  SdcardListResult,
  SpeechInfo,
  WifiPairInput,
} from "./rescue.js";
import type { DeviceFileListResult, FilePreviewResult, FileTransferResult, LocalListResult } from "./files.js";
import type {
  BroadcastInput,
  BroadcastOutcome,
  BroadcastTarget,
  ScreenEvent,
  ScreenInput,
  ScreenQuality,
} from "./screen.js";
import type { DeviceOrientation } from "./orientation.js";
import type { DeviceLook, LooksResult } from "./looks.js";
import type { WifiDevice } from "./wifi.js";
import type { AppSettings } from "./settings.js";
import type { EarlyControlsStatus, RestartAppResult } from "./early.js";
import type { RecordingLayer, RecordingResult, RecordingStart, RecordingStartResult } from "./recordings.js";
import type {
  FlowRunListResult,
  FlowRunPictureResult,
  FlowRunReadResult,
  FlowRunRemoveResult,
} from "./flows/runs.js";
import type { EvidencePictureResult, EvidenceSaveResult } from "./evidence.js";
import type { OnboardingProgress } from "./onboarding.js";
import type { AppNames } from "./app-names.js";
import type {
  UsageDeleteResult,
  UsageSettings,
  UsageSharingState,
  UsageUiEvent,
} from "./usage/index.js";
import type { UpdateActionResult, UpdateSettings, UpdateState } from "./updates.js";
import type {
  DiagnosticsEvent,
  DiagnosticsStartup,
  OpenLogFolderResult,
  ProblemReportCopyResult,
  ProblemReportOpenResult,
  ProblemReportRequest,
  ProblemReportResult,
  ProblemReportSaveResult,
  RendererErrorReport,
} from "./diagnostics.js";
import type {
  SwitchActionResult,
  SwitchCapabilities,
  SwitchChooseFilesResult,
  SwitchChooseFolderResult,
  SwitchFileListResult,
  SwitchInputAction,
  SwitchNetworkInstallResult,
  SwitchProject,
  SwitchScreenshotResult,
  SwitchSdInstallResult,
  SwitchTransferResult,
  SwitchUpdateCheck,
} from "./switch.js";

/** Result of asking the main process for devices. adb problems come back as data, not as thrown errors. */
export type DeviceListResult =
  | { readonly ok: true; readonly devices: readonly Device[] }
  | { readonly ok: false; readonly error: string };

/** Whether Ghosthands can download platform-tools itself, and whether Google's terms were accepted. */
export interface AdbSetupInfo {
  readonly supported: boolean;
  readonly termsAccepted: boolean;
  readonly installed: boolean;
  /** The PC platform, such as win32 or linux, for connection diagnostics. */
  readonly platform: string;
}

/** What happened when Ghosthands tried to download platform-tools. */
export type AdbDownloadResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string };

/** An MCP client Ghosthands can detect and configure. */
export interface ClientInfo {
  readonly id: string;
  readonly name: string;
  readonly detected: boolean;
  readonly supported: boolean;
  readonly reason?: string;
  /** Where the client reads its user-level MCP config file. */
  readonly configPath: string;
  /** True when the config file has a Ghosthands entry. */
  readonly configured: boolean;
  /** True when the Ghosthands entry matches the current endpoint and token. */
  readonly upToDate: boolean;
}

/** What happened when Ghosthands edited one client's config. */
export interface ConfigureClientResult {
  readonly id: string;
  readonly ok: boolean;
  readonly message: string;
}

export type ClientConfigAction = "setup" | "remove";

/** A preview of the exact config file change before it is written. */
export type ClientConfigPreview =
  | {
      readonly ok: true;
      readonly id: string;
      readonly action: ClientConfigAction;
      readonly configPath: string;
      readonly exists: boolean;
      readonly before: string | undefined;
      readonly after: string | undefined;
      readonly backupPath: string | undefined;
      readonly changed: boolean;
    }
  | { readonly ok: false; readonly error: string };

/** Where the action log file lives and how big it is. */
export interface ActionLogInfo {
  readonly path: string;
  readonly exists: boolean;
  readonly sizeBytes: number;
}

export type ActionLogClearResult =
  | { readonly ok: true; readonly info: ActionLogInfo }
  | { readonly ok: false; readonly error: string };

export type SettingsUpdateResult =
  | { readonly ok: true; readonly settings: AppSettings }
  | { readonly ok: false; readonly error: string };

/** What the preload script exposes to the renderer as `window.ghosthands`. */
export interface CreateMacroInput {
  readonly name: string;
  readonly steps: readonly MacroStep[];
  readonly about?: string | undefined;
  /** One phone when missing. */
  readonly devices?: readonly MacroDeviceSlot[] | undefined;
}

export interface UpdateMacroInput {
  readonly id: string;
  readonly name?: string;
  readonly steps?: readonly MacroStep[];
  readonly about?: string | undefined;
  readonly devices?: readonly MacroDeviceSlot[] | undefined;
}

export interface PopoutStageRequest {
  readonly serial: string;
  readonly display?: string;
}

export type PopoutStageResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

/** Saved browser sessions that keep their sign-ins for agents. */
export interface BrowserSessionsResult {
  readonly enabled: boolean;
  readonly sessions: readonly SavedSession[];
}

export type BrowserSessionForgetResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

export type OwnBrowserForgetResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

export type OpenExtensionFolderResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

export interface PopoutAlwaysOnTopRequest {
  readonly serial: string;
  readonly display?: string;
  readonly alwaysOnTop: boolean;
}

/** Sent when a screen is opened in or closed from its own window, so the main stage can make room. */
export interface PopoutStageEvent {
  readonly serial: string;
  readonly display: string;
  readonly open: boolean;
}

export interface SetOrientationRequest {
  readonly serial: string;
  readonly orientation: DeviceOrientation;
}

export type OrientationResult =
  | { readonly ok: true; readonly orientation: DeviceOrientation }
  | { readonly ok: false; readonly error: string };

/** Extra options when the window opens a screen session. */
export interface StartScreenOptions {
  readonly keepScreenOff?: boolean;
  readonly app?: string;
  readonly androidDisplayId?: number;
  readonly virtualDisplay?: { readonly width: number; readonly height: number; readonly dpi: number };
}

export type DisplaysResult =
  | {
      readonly ok: true;
      readonly device: Device;
      readonly displays: readonly PhysicalDisplay[];
      readonly screens: readonly ScreenInfo[];
    }
  | { readonly ok: false; readonly error: string };

export interface StartVirtualDisplayRequest {
  readonly serial?: string;
  readonly width?: number;
  readonly height?: number;
  readonly dpi?: number;
  readonly app?: string;
  readonly keepScreenOff?: boolean;
}

export type StartVirtualDisplayResult =
  | { readonly ok: true; readonly screen: ScreenInfo }
  | { readonly ok: false; readonly error: string };

export type UnlockActionResult =
  | { readonly ok: true; readonly unlocked: boolean; readonly message: string }
  | { readonly ok: false; readonly error: string };

export interface DevicePinSetRequest {
  readonly serial: string;
  readonly pin: string;
}

export type DevicePinResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

/** Typed bridge for in-app agents over ACP. Prompts and agent messages stay in memory, never disk logs. */
export interface AcpApi {
  /** Lists the known ACP agents and whether each is installed. */
  detect(): Promise<AcpAgentInfo[]>;
  /** Starts a detected agent and creates its session with a Ghosthands MCP server. */
  start(request: AcpStartRequest): Promise<AcpStartResult>;
  /** Sends one request to a running session; resolves when that turn ends. */
  prompt(request: AcpPromptRequest): Promise<AcpPromptResult>;
  /** Sends session/cancel for the current turn and cancels pending permission prompts. */
  cancel(sessionId: string): Promise<void>;
  /** Sends session/cancel and kills the agent process. */
  stop(sessionId: string): Promise<void>;
  /** Answers a session/request_permission prompt. Omit optionId to cancel it. */
  respondPermission(response: AcpPermissionResponse): Promise<void>;
  /** Subscribes to session snapshots, message chunks and permission prompts; returns the unsubscribe function. */
  onUpdate(listener: (event: AcpEvent) => void): () => void;
}

export interface GhosthandsApi extends MacroWindowApi {
  /** In-app agents over the Agent Client Protocol (ACP). */
  acp: AcpApi;
  listDevices(): Promise<DeviceListResult>;
  /** Checks whether the one-click adb download is available and whether Google's terms were accepted. */
  adbSetupInfo(): Promise<AdbSetupInfo>;
  /** Downloads Google's platform-tools into the app's data folder. acceptTerms records acceptance of Google's terms. */
  downloadAdb(acceptTerms: boolean): Promise<AdbDownloadResult>;
  /** Starts streaming a device screen. The default display is the phone's main screen. */
  startScreen(serial: string, display?: string, options?: StartScreenOptions): Promise<void>;
  stopScreen(serial: string, display?: string): Promise<void>;
  /** Lists physical displays and open screens for one device, or the only ready device. */
  listDisplays(serial?: string): Promise<DisplaysResult>;
  /** Starts a virtual display as an extra screen of the device. */
  startVirtualDisplay(request: StartVirtualDisplayRequest): Promise<StartVirtualDisplayResult>;
  /** Unlocks a device with the PIN the user saved for it; the PIN is never returned. */
  unlockDevice(serial: string): Promise<UnlockActionResult>;
  /** Serials of devices that have a saved PIN. PIN values are never returned over IPC. */
  savedDevicePins(): Promise<string[]>;
  /** Encrypts and saves a device PIN with safeStorage. */
  saveDevicePin(request: DevicePinSetRequest): Promise<DevicePinResult>;
  /** Removes a saved device PIN. */
  clearDevicePin(serial: string): Promise<DevicePinResult>;
  /** Asks scrcpy for a lower max_size and max_fps while the screen is shown as a grid tile. */
  setScreenQuality(serial: string, display: string, quality: ScreenQuality): Promise<void>;
  sendInput(serial: string, input: ScreenInput, display?: string): void;
  /** Sends the Grid's user input to every selected screen, each through its own lock and log. */
  broadcastInput(targets: readonly BroadcastTarget[], input: BroadcastInput): Promise<BroadcastOutcome>;
  /** Subscribes to screen events of every device and room; returns the unsubscribe function. */
  onScreenEvent(listener: (event: ScreenEvent) => void): () => void;
  /** Closes a room and stops its session; the user's own close button. */
  closeRoom(roomId: string): Promise<void>;

  /** Reads onboarding progress from the app's settings storage. */
  getOnboarding(): Promise<OnboardingProgress>;
  /** Saves onboarding progress after validation in main. */
  setOnboarding(progress: OnboardingProgress): Promise<OnboardingProgress>;

  /** Reads connection, screen and battery health for every device, or one serial. */
  checkHealth(serial?: string): Promise<DeviceHealth[]>;

  /** Per-device control modes (You only, Shared, Agents) from the hub. */
  controlState(): Promise<ControlState>;
  /** Sets one device's control mode and returns the fresh state. */
  setControl(request: ControlSetRequest): Promise<ControlState>;
  /** Subscribes to control state changes; returns the unsubscribe function. */
  onControlState(listener: (state: ControlState) => void): () => void;
  /** Opens the selected screen in its own small window. */
  popOutStage(request: PopoutStageRequest): Promise<PopoutStageResult>;
  /** Turns always-on-top on or off for one pop-out window. */
  setPopoutAlwaysOnTop(request: PopoutAlwaysOnTopRequest): Promise<PopoutStageResult>;
  /** Subscribes to pop-out open and close events; returns the unsubscribe function. */
  onPopoutStageChanged(listener: (event: PopoutStageEvent) => void): () => void;
  /** Puts the window into or out of fullscreen for the stage. */
  setStageFullscreen(fullscreen: boolean): Promise<void>;
  /** Subscribes to the window's fullscreen state; returns the unsubscribe function. */
  onStageFullscreenChanged(listener: (fullscreen: boolean) => void): () => void;

  /** Reads the orientation a device is set to. */
  orientationState(serial: string): Promise<DeviceOrientation>;
  /** Sends Android's rotation settings to the device through adb. */
  setOrientation(request: SetOrientationRequest): Promise<OrientationResult>;

  /** Lists remembered Wi-Fi devices and whether each reconnects automatically. */
  listWifiDevices(): Promise<WifiDevice[]>;
  /** Turns automatic reconnection for one remembered Wi-Fi device on or off. */
  setWifiDeviceEnabled(address: string, enabled: boolean): Promise<WifiDevice[]>;
  /** Forgets a remembered Wi-Fi device. */
  forgetWifiDevice(address: string): Promise<WifiDevice[]>;

  /** adb path and version for the Connect wizard's Advanced disclosure. */
  connectAdbInfo(): Promise<ConnectAdbInfo>;
  /** Finds phone-like USB devices before adb authorization. */
  connectUsbDevices(): Promise<UsbDetectResult>;
  /** Runs `adb mdns services` for the Connect wizard's wireless tab. */
  connectMdnsServices(): Promise<MdnsServicesResult>;
  /** Completes QR wireless debugging pairing and connects when the phone appears. */
  connectQrPair(input: QrPairInput): Promise<QrPairResult>;
  /** Switches an authorized USB phone to Wi-Fi with adb tcpip 5555 and connects. */
  connectSwitchWifi(serial: string): Promise<ConnectActionOutcome>;
  /** Connects to a manual ip:port address and remembers it. */
  connectManual(input: ManualConnectInput): Promise<ConnectActionOutcome>;

  agentsState(): Promise<AgentsState>;
  /** The single shared MCP token. Only the app's own window gets it. */
  agentsToken(): Promise<string | undefined>;
  regenerateToken(): Promise<void>;
  /** Named script tokens with their secrets, for Show and Copy in Settings. */
  namedTokens(): Promise<NamedToken[]>;
  createNamedToken(name: string): Promise<NamedTokenResult>;
  revokeNamedToken(id: string): Promise<void>;
  /** Replaces the secret of a named token. Its name, colour and phone stay. */
  regenerateNamedToken(id: string): Promise<NamedTokenResult>;
  /** Removes a remembered "always allow for this device" permission. */
  revokePermission(id: string): Promise<void>;
  setPaused(paused: boolean): Promise<void>;
  /** Pauses or resumes one agent by nickname. */
  setAgentPaused(nickname: string, paused: boolean): Promise<void>;
  /** Limits one agent to chosen phone serials, or null for all phones. */
  setAgentPhones(nickname: string, phones: readonly string[] | null): Promise<void>;
  /** Sets how much the agents of a named token may do without a question, or those of the shared token with null. */
  setAgentPolicy(name: string | null, policy: AgentPolicy): Promise<void>;
  /** Whether agents in YOLO may use helpers they wrote without the user allowing each version. */
  setHelpersInYolo(on: boolean): Promise<void>;
  /** Locks a phone so agents and scripts can look but not touch, or lifts that lock. */
  setPhoneReadOnly(serial: string, readOnly: boolean): Promise<void>;
  /** From the live view: pauses every agent and hides the view. */
  closeLiveView(): Promise<void>;
  /** The open questions about tabs in the user's own browser and apps, for the window that shows them there. */
  waitingQuestions(): Promise<readonly PermissionPrompt[]>;
  /** From the live view: opens the full window. */
  openFullApp(): Promise<void>;
  /** Gives a phone to one named agent, or takes it back with null. */
  givePhone(serial: string, agent: string | null): Promise<void>;
  /** Removes one session, denied or always permission answer for an agent. */
  removeAgentPermission(request: RemoveAgentPermissionRequest): Promise<void>;
  /** Ends one agent's session and forgets its session permissions. It can connect again. */
  disconnectAgent(nickname: string): Promise<void>;
  answerPermission(id: string, answer: PermissionAnswer): void;
  /** Answers or declines an open ask_user question. */
  answerQuestion(id: string, reply: QuestionReply): void;
  sendCapture(result: CaptureResult): void;
  sendSignature(result: CaptureResult): void;
  /** Copies text (the MCP URL or token) to the PC clipboard. */
  copyText(text: string): Promise<void>;
  /** Lists the MCP clients Ghosthands knows and whether each is installed. */
  listClients(): Promise<ClientInfo[]>;
  /** Adds Ghosthands to the chosen MCP clients' config files. */
  configureClients(ids: readonly string[]): Promise<ConfigureClientResult[]>;
  /** Removes Ghosthands from the chosen MCP clients' config files, keeping a backup first. */
  removeClients(ids: readonly string[]): Promise<ConfigureClientResult[]>;
  /** Shows the exact config change for one client before writing anything. */
  previewClient(id: string, action: ClientConfigAction): Promise<ClientConfigPreview>;
  onAgentsEvent(listener: (event: AgentsEvent) => void): () => void;

  /** The browsers agents have open. */
  browsersList(): Promise<OpenBrowser[]>;
  /** Tells that this window shows a browser, or doesn't any more. Agents can only use one that is shown. */
  browserWatch(id: string, shows: boolean): Promise<void>;
  /** Closes a browser and deletes everything in it. */
  browserClose(id: string): Promise<void>;
  /** The apps on this computer that agents use. */
  appsList(): Promise<OpenApp[]>;
  /** Tells that this window shows an app's panel, or doesn't any more. Pictures only come while it does. */
  appWatch(id: string, shows: boolean): Promise<void>;
  /** Ends an agent's use of an app. The app stays open. */
  appClose(id: string): Promise<void>;
  onAppsEvent(listener: (event: AppsEvent) => void): () => void;
  /** Saved browser sessions and whether saved sessions are available on this PC. */
  browserSessions(): Promise<BrowserSessionsResult>;
  /** Deletes a saved browser session with everything that is signed in there. Only the user does this. */
  browserSessionForget(name: string): Promise<BrowserSessionForgetResult>;
  /** The user's own browsers paired with Ghosthands, and whether they are available. */
  ownBrowsersState(): Promise<OwnBrowsersState>;
  /** Shows a new pairing code for two minutes. Undefined when own browsers are not enabled. */
  ownBrowsersCode(): Promise<OwnBrowsersCode | undefined>;
  /** Ends the pairing code now. */
  ownBrowsersEndCode(): Promise<void>;
  /** Removes a paired browser. Its extension can't connect until it is paired again. */
  ownBrowsersForget(id: string): Promise<OwnBrowserForgetResult>;
  /** Opens the folder with the built extension for Chrome/Edge or Firefox. */
  ownBrowsersOpenFolder(folder: ExtensionFolder): Promise<OpenExtensionFolderResult>;
  /** Subscribes to the user's own browser changes; returns the unsubscribe function. */
  onOwnBrowsersEvent(listener: (state: OwnBrowsersState) => void): () => void;
  /** The user's own mouse and keyboard in the panel of a browser. Its agent waits meanwhile. */
  browserInput(id: string, input: BrowserInput): void;
  /** Keeps a browser until the user hands it back, or hands it back. */
  browserKeep(id: string, kept: boolean): Promise<void>;
  onBrowsersEvent(listener: (event: BrowsersEvent) => void): () => void;

  /** Saved video and audio defaults. */
  settingsGet(): Promise<AppSettings>;
  /** Validates and saves video and audio defaults. */
  settingsSet(settings: AppSettings): Promise<SettingsUpdateResult>;
  /** What browser and desktop control are running with, and whether an environment variable fixes them. */
  earlyControlsState(): Promise<EarlyControlsStatus>;
  /** Restarts Ghosthands after the user saves an early browser or desktop switch. */
  restartApp(): Promise<RestartAppResult>;
  /** One kept screenshot picture by its activity entry id, or that it is no longer kept. */
  evidencePicture(id: string): Promise<EvidencePictureResult>;
  /** Saves one kept screenshot picture to a file the user chooses in the system dialog. */
  saveEvidencePicture(id: string): Promise<EvidenceSaveResult>;
  /** Drops every kept screenshot picture from memory. */
  clearEvidencePictures(): Promise<void>;
  /** Creates the files of a new recording in the user's Videos folder. */
  recordingStart(request: RecordingStart): Promise<RecordingStartResult>;
  /** Adds the next piece of video to one of its files. */
  recordingChunk(chunk: { readonly id: string; readonly layer: RecordingLayer; readonly data: Uint8Array }): Promise<RecordingResult>;
  /** Waits until everything is written. */
  recordingStop(id: string): Promise<RecordingResult>;
  /** Opens the folder of the last recording. */
  recordingShow(): Promise<void>;
  /** Recorded flow runs on this PC, plus the read-only examples. */
  flowRuns: {
    list(): Promise<FlowRunListResult>;
    read(id: string): Promise<FlowRunReadResult>;
    picture(id: string, name: string): Promise<FlowRunPictureResult>;
    remove(id: string): Promise<FlowRunRemoveResult>;
  };
  /** Remembered device looks by hardware id, mapped to connection serials. */
  looks: {
    list(): Promise<LooksResult>;
    set(look: DeviceLook): Promise<LooksResult>;
    forget(hardwareId: string): Promise<LooksResult>;
  };
  /** Action log location and size. */
  logsInfo(): Promise<ActionLogInfo | undefined>;
  /** Deletes the action log file. */
  clearActionLog(): Promise<ActionLogClearResult>;

  /** Reports one renderer error for the app log. Main validates, size-limits and rate-limits it. */
  reportRendererError(report: RendererErrorReport): void;
  /** Reads whether the last session ended unexpectedly and whether to show the crash notice. */
  diagnosticsStartup(): Promise<DiagnosticsStartup>;
  /** Subscribes to main-process diagnostic notices; returns the unsubscribe function. */
  onDiagnosticsEvent(listener: (event: DiagnosticsEvent) => void): () => void;
  /** Builds the exact redacted problem report text in main. */
  buildProblemReport(request: ProblemReportRequest): Promise<ProblemReportResult>;
  /** Copies the full report to the clipboard and opens the prefilled GitHub bug form. */
  openProblemOnGitHub(request: ProblemReportRequest): Promise<ProblemReportOpenResult>;
  /** Saves the report text to a file chosen in the native save dialog. */
  saveProblemReport(request: ProblemReportRequest): Promise<ProblemReportSaveResult>;
  /** Copies the report text to the clipboard. */
  copyProblemReport(request: ProblemReportRequest): Promise<ProblemReportCopyResult>;
  /** Opens the app's log folder in the system file manager. */
  openLogFolder(): Promise<OpenLogFolderResult>;

  listMacros(): Promise<Macro[]>;
  createMacro(input: CreateMacroInput): Promise<MacroResult>;
  updateMacro(input: UpdateMacroInput): Promise<MacroResult>;
  deleteMacro(id: string): Promise<MacroDeleteResult>;
  runMacro(serial: string, macroId: string, display?: string): Promise<MacroRunOutcome>;
  /** Runs one macro on several screens in parallel through the hub; each screen has its own result. */
  runMacroMany(targets: readonly BulkMacroTarget[], macroId: string): Promise<MacroBulkOutcome>;
  /** The UI element under a recorded point on the user's screen, for the recorder. */
  macroTargetAt(serial: string, point: NormalizedPoint): Promise<MacroTarget | undefined>;
  /** Opens a JSON macro file chosen by the user, validates it and saves it. */
  importMacro(): Promise<MacroResult>;
  /** Writes a saved macro to a JSON file chosen by the user. */
  exportMacro(id: string): Promise<MacroExportResult>;

  /** Saved schedules that run macros while the app is open. */
  listSchedules(): Promise<Schedule[]>;
  createSchedule(input: ScheduleInput): Promise<ScheduleResult>;
  /** Enables or disables a schedule. */
  updateSchedule(input: ScheduleUpdateInput): Promise<ScheduleResult>;
  deleteSchedule(id: string): Promise<ScheduleDeleteResult>;

  /** Whether the virtual camera and virtual microphone backends are available. */
  cameraInfo(): Promise<CameraModeInfo>;
  /** One phone's camera session, or without a serial the one in use as webcam, else any running one. */
  cameraState(serial?: string): Promise<CameraModeState>;
  /** Asks the phone which cameras it has. */
  listCameras(serial: string): Promise<CameraListResult>;
  /** Lists the lenses of a phone through the pro camera program. */
  cameraLenses(serial: string): Promise<CameraLensesResult>;
  /** Changes pro camera settings on a running camera. */
  cameraChange(serial: string, change: ProChange): Promise<CameraChangeResult>;
  /** Takes full size photos and returns their paths and a preview data URL. */
  cameraPhoto(serial: string, request: PhotoRequest): Promise<CameraPhotoResult>;
  /** Starts recording the running camera's video. */
  cameraRecordStart(serial: string): Promise<CameraRecordStartResult>;
  /** Stops recording the camera and returns the saved files. */
  cameraRecordStop(serial: string): Promise<CameraRecordStopResult>;
  /** Opens the folder with camera photos and videos. */
  openCameraFolder(): Promise<void>;
  /** Starts the phone camera stream, preview and optional audio in camera mode. Only the user can call this. */
  startCamera(settings: CameraSettings): Promise<CameraActionResult>;
  /** Stops one phone's camera, or all of them without a serial. */
  stopCamera(serial?: string): Promise<void>;
  /** Makes a running camera the webcam other programs see, or stops that. Its preview goes on. */
  setWebcam(serial: string, on: boolean): Promise<CameraActionResult>;
  /** Adds the virtual camera for the current Windows account. */
  registerCamera(): Promise<CameraActionResult>;
  /** Subscribes to camera state, status, config and video frames; returns the unsubscribe function. */
  onCameraEvent(listener: (event: CameraEvent) => void): () => void;
  /** Starts and stops front and back camera previews at the same time. */
  dualCameraStart(serial: string): Promise<CameraActionResult>;
  dualCameraStop(serial: string): Promise<void>;
  /** Sends a running screen's or camera's video to this window, starting with a key frame. */
  watchMedia(source: string): Promise<void>;
  unwatchMedia(source: string): Promise<void>;
  onMediaEvent(listener: (event: MediaEvent) => void): () => void;
  /** The address of a source for an OBS browser source. Anyone on this PC with it can watch while it runs. */
  obsAddress(source: string): Promise<ObsAddressResult>;
  /** Makes every copied OBS address stop working. */
  renewObsAddresses(): Promise<void>;
  /** Starts handing out the combined camera's picture, as the webcam too when asked. */
  startCombined(webcam: boolean): Promise<CombinedStartResult>;
  sendCombinedFrame(frame: CombinedFrame): void;
  stopCombined(): Promise<void>;
  sendPicture(result: PictureResult): void;
  /** Subscribes to the separate front and back video streams. */
  onDualCameraEvent(listener: (event: DualCameraEvent) => void): () => void;

  /** Reports audio endpoints, VB-Cable or PipeWire tools, defaults and what Ghosthands would add. Changes nothing. */
  audioSetupPlan(): Promise<AudioSetupPlan>;
  /** Reports the audio setup plan, Phone mic and Phone speaker state, and the phone's audio route. */
  audioStatus(serial?: string): Promise<AudioStatus>;
  /** Reports Phone mic and Phone speaker state without scanning PC audio devices. */
  audioState(): Promise<AudioStateEvent>;
  /** Reports where the phone is playing audio, such as a Bluetooth headset. */
  audioRoute(serial?: string): Promise<PhoneAudioRoute>;
  /** Routes the phone microphone to CABLE Input or the Ghosthands phone mic source. */
  startPhoneMic(serial: string): Promise<PhoneMicActionResult>;
  /** Stops Phone mic and removes the Linux PipeWire null sink and source. */
  stopPhoneMic(): Promise<PhoneMicActionResult>;
  /** Plays this PC's audio on the phone speaker or a connected Bluetooth headset. */
  startPhoneSpeaker(serial: string): Promise<PhoneSpeakerActionResult>;
  /** Stops PC audio on the phone. */
  stopPhoneSpeaker(): Promise<PhoneSpeakerActionResult>;
  /** Subscribes to Phone mic and Phone speaker state changes; returns the unsubscribe function. */
  onAudioState(listener: (event: AudioStateEvent) => void): () => void;

  /** What the user shares, when, and how many runs can still be deleted. */
  usageState(): Promise<UsageSharingState>;
  setUsageSettings(settings: UsageSettings): Promise<UsageSharingState>;
  /** The exact report that would be sent now, as readable JSON. */
  usagePreview(): Promise<string>;
  /** Deletes every run this PC shared from the server. */
  deleteSharedUsage(): Promise<UsageDeleteResult>;
  /** Tells the main process about a page or button. It keeps only what the user chose to share. */
  recordUsage(event: UsageUiEvent): void;
  /** Current update state, settings and progress. */
  updateState(): Promise<UpdateState>;
  /** Saves automatic checks and the update channel. */
  updateSettings(settings: UpdateSettings): Promise<UpdateState>;
  /** Checks for updates now, even when automatic checks are off. */
  checkForUpdates(): Promise<UpdateState>;
  /** Restarts Ghosthands to install a downloaded update, on the user's click only. */
  restartToUpdate(): Promise<UpdateActionResult>;
  /** Subscribes to update state changes; returns the unsubscribe function. */
  onUpdateState(listener: (state: UpdateState) => void): () => void;

  /** What agents and the user know about apps and phones, one Markdown page each. */
  listKnowledge(): Promise<readonly KnowledgeFile[]>;
  /** Helpers agents wrote: allowed ones and ones that wait. */
  listWrittenHelpers(): Promise<readonly WrittenHelper[]>;
  /** Lets exactly the version with this hash run. */
  allowHelper(choice: HelperChoice): Promise<HelperChoiceResult>;
  removeHelper(choice: HelperChoice): Promise<HelperChoiceResult>;
  saveKnowledge(file: string, text: string): Promise<KnowledgeResult>;
  deleteKnowledge(file: string): Promise<KnowledgeResult>;
  openKnowledgeFolder(): Promise<void>;
  /** What apps are called. Asks connected phones when one of these packages has no name yet. */
  appNames(packages?: readonly string[]): Promise<AppNames>;
  listAdapters(): Promise<readonly AdapterSummary[]>;
  listMaps(): Promise<readonly MapSummary[]>;
  forgetMap(packageName: string): Promise<AdapterFileResult>;
  /** What reads text and speech on this PC, and whether it is downloaded. */
  recognitionStates(): Promise<readonly RecognitionState[]>;
  getRecognition(part: RecognitionPart): Promise<AdapterFileResult>;
  removeRecognition(part: RecognitionPart): Promise<AdapterFileResult>;
  /** An adapter as JSON to edit, without what it learned. */
  adapterText(packageName: string): Promise<string | undefined>;
  saveAdapter(text: string): Promise<AdapterFileResult>;
  deleteAdapter(packageName: string): Promise<AdapterFileResult>;
  importAdapter(): Promise<AdapterFileResult>;
  exportAdapter(packageName: string): Promise<AdapterFileResult>;
  /** Ends the adapter rules running on one screen. */
  stopRules(serial: string, display: string): void;
  listGameProfiles(): Promise<GameProfile[]>;
  saveGameProfile(profile: GameProfile): Promise<GameProfileResult>;
  deleteGameProfile(packageName: string): Promise<GameProfileDeleteResult>;
  /** Opens a JSON profile file chosen by the user, validates it and saves it. */
  importGameProfile(): Promise<GameProfileResult>;
  /** Writes a saved profile to a JSON file chosen by the user. */
  exportGameProfile(packageName: string): Promise<GameProfileExportResult>;
  /** Sends a batch of mapped touch events for one frame of Games mode input. */
  sendGameInput(serial: string, touches: readonly GameTouch[]): void;
  /** Reads the foreground app package on a device, for picking its game profile. */
  gameForegroundApp(serial: string): Promise<GameForegroundResult>;

  /** Pairs with a phone over Wi-Fi using its pairing port and code, then connects on the connect port. */
  pairWifi(input: WifiPairInput): Promise<RescueActionResult>;
  /** Reads a phone in fastboot through `fastboot devices` and `fastboot getvar all`. */
  fastbootIdentify(serial?: string): Promise<FastbootIdentifyResult>;
  /** Reboots a phone out of fastboot with `fastboot reboot`. */
  fastbootReboot(serial: string): Promise<FastbootRebootResult>;
  /** Lists the Android SDK, emulator and installed system images for an emulator twin. */
  emulatorInfo(product?: string): Promise<EmulatorInfo>;
  /** Creates an AVD from the matching image and Pixel profile, then starts it. */
  emulatorCreate(input: EmulatorCreateInput): Promise<EmulatorCreateResult>;
  /** Lists folders on /sdcard that can be copied to the PC. Never changes the phone. */
  rescueListFolders(serial: string): Promise<SdcardListResult>;
  /** Lets the user choose the PC folder that pulls go into. */
  rescueChooseFolder(): Promise<ChooseFolderResult>;
  /** Pulls one folder from /sdcard into the chosen PC folder. Never deletes anything on the phone. */
  rescuePullFolder(serial: string, folder: string): Promise<PullFolderResult>;
  /** Detects optional PC text-to-speech for voice steps. */
  speechInfo(): Promise<SpeechInfo>;
  /** Speaks text on the PC for a voice step, or returns why it cannot. */
  speak(text: string): Promise<RescueActionResult>;

  /** Checks a Switch on the local network and lists the actions its modules enable. */
  switchProbe(ip: string): Promise<SwitchCapabilities>;
  /** Takes a JPEG screenshot of the Switch with sys-botbase pixelPeek. */
  switchScreenshot(ip: string): Promise<SwitchScreenshotResult>;
  /** Sends one sys-botbase input to the Switch. */
  switchInput(ip: string, action: SwitchInputAction): Promise<SwitchActionResult>;
  /** Checks the latest Atmosphere and Hekate GitHub releases and compares versions. */
  switchReleaseCheck(ip?: string): Promise<SwitchUpdateCheck>;
  /** Lets the user choose the PC folder used for Switch SD files, copies and backups. */
  switchChooseFolder(): Promise<SwitchChooseFolderResult>;
  /** Installs Atmosphere or Hekate into the chosen SD card folder. */
  switchSdInstall(project: SwitchProject): Promise<SwitchSdInstallResult>;
  /** Lists a folder on the Switch over FTP. */
  switchListFiles(ip: string, path: string): Promise<SwitchFileListResult>;
  /** Copies one file from the Switch into the chosen PC folder. */
  switchCopyFromSwitch(ip: string, remotePath: string, localPath: string): Promise<SwitchTransferResult>;
  /** Copies one file from the chosen PC folder to the Switch. */
  switchCopyToSwitch(ip: string, localPath: string, remotePath: string): Promise<SwitchTransferResult>;
  /** Copies the Switch save folder into the chosen PC folder. */
  switchBackupSaves(ip: string, remoteFolder?: string, localFolder?: string): Promise<SwitchTransferResult>;
  /** Copies a save backup from the chosen PC folder back to the Switch. */
  switchRestoreSaves(ip: string, localFolder?: string, remoteFolder?: string): Promise<SwitchTransferResult>;
  /** Copies a homebrew .nro from the chosen PC folder into /switch/. */
  switchInstallHomebrew(ip: string, localPath: string): Promise<SwitchTransferResult>;
  /** Copies /Nintendo/Album from the Switch into the chosen PC folder. */
  switchPullAlbum(ip: string, localFolder?: string): Promise<SwitchTransferResult>;
  /** Lets the user pick the game files to serve to the Switch installer. */
  switchChooseInstallFiles(): Promise<SwitchChooseFilesResult>;
  /** Serves the picked files over LAN HTTP and sends the URL list to Awoo/TinWoo on port 2000. */
  switchNetworkInstall(ip: string, localPaths?: readonly string[]): Promise<SwitchNetworkInstallResult>;
  /** Fixes hbmenu.nro and the title takeover key in the chosen SD folder. */
  switchHbmenuFix(ip?: string): Promise<DoctorFixOutcome>;
  /** Holds R and launches the last game through sys-botbase to open the homebrew menu. */
  switchOpenHbmenu(ip: string): Promise<SwitchActionResult>;
  /** Lists device doctor checks for an Android phone or a Switch. */
  doctorList(target: DoctorTarget): Promise<{ readonly checks: readonly DoctorCheck[] }>;
  /** Runs one device doctor check by id. */
  doctorCheck(target: DoctorTarget, checkId: string): Promise<{ readonly check: DoctorCheck }>;
  /** Applies a doctor fix by id. Fixes that write files or settings need the user's click. */
  doctorFix(target: DoctorTarget, fixId: string): Promise<DoctorFixOutcome>;

  /** Lets the user choose the PC folder the file browser's right pane stays inside. */
  filesChooseRoot(): Promise<ChooseFolderResult>;
  /** Lists a folder inside the chosen PC folder. */
  filesListLocal(path?: string): Promise<LocalListResult>;
  /** Lists a folder on the phone under /sdcard. */
  filesListAndroid(serial: string, path: string): Promise<DeviceFileListResult>;
  /** Copies a phone path into a folder inside the chosen PC folder. Deletes nothing on the phone. */
  filesPullAndroid(serial: string, remotePath: string, localDir: string): Promise<FileTransferResult>;
  /** Copies a file or folder from the chosen PC folder onto the phone under /sdcard. */
  filesPushAndroid(serial: string, localPath: string, remoteDir: string): Promise<FileTransferResult>;
  /** Reads an image thumbnail or the first lines of a text file on this PC, for the preview panel. */
  filesPreviewLocal(path: string): Promise<FilePreviewResult>;
  /** Reads an image thumbnail or the first lines of a text file on the phone, for the preview panel. */
  filesPreviewAndroid(serial: string, path: string): Promise<FilePreviewResult>;
}

export const IPC = {
  listDevices: "devices:list",
  onboardingGet: "onboarding:get",
  onboardingSet: "onboarding:set",
  adbSetup: "adb:setup",
  adbDownload: "adb:download",
  startScreen: "screen:start",
  stopScreen: "screen:stop",
  displaysList: "displays:list",
  screenStartVirtual: "screen:start-virtual",
  screenQuality: "screen:quality",
  screenInput: "screen:input",
  screenBroadcast: "screen:broadcast",
  screenEvent: "screen:event",
  roomsClose: "rooms:close",
  deviceUnlock: "device:unlock",
  devicePins: "device:pins",
  devicePinSet: "device:pin-set",
  devicePinClear: "device:pin-clear",
  healthCheck: "health:check",
  controlState: "control:state",
  controlSet: "control:set",
  stagePopout: "stage:popout",
  stagePopoutChanged: "stage:popout-changed",
  stagePopoutAlwaysOnTop: "stage:popout-always-on-top",
  stageFullscreen: "stage:fullscreen",
  stageFullscreenChanged: "stage:fullscreen-changed",
  orientationState: "orientation:state",
  orientationSet: "orientation:set",
  wifiDevices: "wifi:devices",
  wifiDeviceEnabled: "wifi:device-enabled",
  wifiDeviceForget: "wifi:device-forget",
  connectAdbInfo: "connect:adb-info",
  connectUsbDevices: "connect:usb-devices",
  connectMdnsServices: "connect:mdns-services",
  connectQrPair: "connect:qr-pair",
  connectSwitchWifi: "connect:switch-wifi",
  connectManual: "connect:manual",
  agentsState: "agents:state",
  agentsToken: "agents:token",
  regenerateToken: "agents:regenerate",
  namedTokens: "agents:named-tokens",
  createNamedToken: "agents:named-token-create",
  revokeNamedToken: "agents:named-token-revoke",
  regenerateNamedToken: "agents:named-token-regenerate",
  revokePermission: "agents:permission-revoke",
  setPaused: "agents:pause",
  agentPause: "agents:agent-pause",
  agentPhones: "agents:agent-phones",
  agentPolicy: "agents:agent-policy",
  helpersInYolo: "agents:helpers-in-yolo",
  phoneReadOnly: "agents:phone-read-only",
  phoneGive: "agents:phone-give",
  openFullApp: "live:open-full-app",
  closeLiveView: "live:close",
  waitingQuestions: "questions:waiting",
  agentPermissionRemove: "agents:agent-permission-remove",
  agentDisconnect: "agents:agent-disconnect",
  answerPermission: "agents:permission",
  answerQuestion: "agents:question-answer",
  captureResult: "agents:capture",
  signatureResult: "agents:signature",
  copyText: "agents:copy",
  agentsEvent: "agents:event",
  browsersList: "browsers:list",
  browserWatch: "browsers:watch",
  browserClose: "browsers:close",
  browserSessions: "browsers:sessions",
  browserSessionForget: "browsers:session-forget",
  browserInput: "browsers:input",
  browserKeep: "browsers:keep",
  browsersEvent: "browsers:event",
  appsList: "apps:list",
  appWatch: "apps:watch",
  appClose: "apps:close",
  appsEvent: "apps:event",
  ownBrowsersState: "own-browsers:state",
  ownBrowsersCode: "own-browsers:code",
  ownBrowsersEndCode: "own-browsers:end-code",
  ownBrowsersForget: "own-browsers:forget",
  ownBrowsersOpenFolder: "own-browsers:open-folder",
  ownBrowsersEvent: "own-browsers:event",
  acpDetect: "acp:detect",
  acpStart: "acp:start",
  acpPrompt: "acp:prompt",
  acpCancel: "acp:cancel",
  acpStop: "acp:stop",
  acpPermission: "acp:permission",
  acpEvent: "acp:event",
  clientsList: "clients:list",
  clientsConfigure: "clients:configure",
  clientsRemove: "clients:remove",
  clientsPreview: "clients:preview",
  settingsGet: "settings:get",
  settingsSet: "settings:set",
  earlyControlsState: "early-controls:state",
  restartApp: "app:restart",
  evidencePicture: "evidence:picture",
  evidenceSave: "evidence:save",
  evidenceClear: "evidence:clear",
  recordingStart: "recording:start",
  recordingChunk: "recording:chunk",
  recordingStop: "recording:stop",
  recordingShow: "recording:show",
  flowRunsList: "flow-runs:list",
  flowRunsRead: "flow-runs:read",
  flowRunsPicture: "flow-runs:picture",
  flowRunsRemove: "flow-runs:remove",
  looksList: "looks:list",
  looksSet: "looks:set",
  looksForget: "looks:forget",
  logsInfo: "logs:info",
  logsClear: "logs:clear",
  rendererError: "diagnostics:renderer-error",
  diagnosticsStartup: "diagnostics:startup",
  diagnosticsEvent: "diagnostics:event",
  problemReportBuild: "diagnostics:report-build",
  problemReportOpen: "diagnostics:report-open",
  problemReportSave: "diagnostics:report-save",
  problemReportCopy: "diagnostics:report-copy",
  openLogFolder: "diagnostics:open-log-folder",
  macrosList: "macros:list",
  macrosCreate: "macros:create",
  macrosUpdate: "macros:update",
  macrosDelete: "macros:delete",
  macrosRun: "macros:run",
  macrosRunMany: "macros:run-many",
  macrosTargetAt: "macros:target-at",
  macrosImport: "macros:import",
  macrosExport: "macros:export",
  macrosStart: "macros:start",
  macrosStop: "macros:stop",
  macrosRuns: "macros:runs",
  macrosProgress: "macros:progress",
  macrosChanged: "macros:changed",
  macrosRecord: "macros:record",
  macrosRecordStop: "macros:record-stop",
  macrosRecordDiscard: "macros:record-discard",
  macrosRecording: "macros:recording",
  macrosLastSteps: "macros:last-steps",
  schedulesList: "schedules:list",
  schedulesCreate: "schedules:create",
  schedulesUpdate: "schedules:update",
  schedulesDelete: "schedules:delete",
  cameraInfo: "camera:info",
  cameraState: "camera:state",
  cameraList: "camera:list",
  cameraLenses: "camera:lenses",
  cameraChange: "camera:change",
  cameraPhoto: "camera:photo",
  cameraRecordStart: "camera:record-start",
  cameraRecordStop: "camera:record-stop",
  cameraOpenFolder: "camera:open-folder",
  cameraStart: "camera:start",
  cameraStop: "camera:stop",
  cameraRegister: "camera:register",
  cameraEvent: "camera:event",
  dualCameraStart: "camera:dual-start",
  dualCameraStop: "camera:dual-stop",
  dualCameraEvent: "camera:dual-event",
  cameraWebcam: "camera:webcam",
  mediaWatch: "media:watch",
  mediaUnwatch: "media:unwatch",
  mediaEvent: "media:event",
  obsAddress: "media:obs-address",
  obsRenew: "media:obs-renew",
  combinedStart: "media:combined-start",
  combinedFrame: "media:combined-frame",
  combinedStop: "media:combined-stop",
  mediaPicture: "media:picture",
  audioSetupPlan: "audio:setup-plan",
  audioStatus: "audio:status",
  audioRoute: "audio:route",
  audioEvent: "audio:event",
  audioState: "audio:state",
  phoneMicStart: "audio:phone-mic-start",
  phoneMicStop: "audio:phone-mic-stop",
  phoneSpeakerStart: "audio:phone-speaker-start",
  phoneSpeakerStop: "audio:phone-speaker-stop",
  usageState: "usage:state",
  usageSettings: "usage:settings",
  usagePreview: "usage:preview",
  usageDelete: "usage:delete",
  usageEvent: "usage:event",
  updatesState: "updates:state",
  updatesSettings: "updates:settings",
  updatesCheck: "updates:check",
  updatesRestart: "updates:restart",
  updatesEvent: "updates:event",
  helpersList: "helpers:list",
  helpersAllow: "helpers:allow",
  helpersRemove: "helpers:remove",
  knowledgeList: "knowledge:list",
  knowledgeSave: "knowledge:save",
  knowledgeDelete: "knowledge:delete",
  knowledgeFolder: "knowledge:folder",
  appNames: "apps:names",
  adaptersList: "adapters:list",
  adaptersMaps: "adapters:maps",
  adaptersForgetMap: "adapters:forget-map",
  recognitionList: "recognition:list",
  recognitionGet: "recognition:get",
  recognitionRemove: "recognition:remove",
  adaptersText: "adapters:text",
  adaptersSave: "adapters:save",
  adaptersDelete: "adapters:delete",
  adaptersImport: "adapters:import",
  adaptersExport: "adapters:export",
  adaptersStopRules: "adapters:stop-rules",
  gamesProfiles: "games:profiles",
  gamesSaveProfile: "games:save-profile",
  gamesDeleteProfile: "games:delete-profile",
  gamesImportProfile: "games:import-profile",
  gamesExportProfile: "games:export-profile",
  gamesInput: "games:input",
  gamesForegroundApp: "games:foreground-app",
  wifiPair: "rescue:wifi-pair",
  fastbootIdentify: "rescue:fastboot-identify",
  fastbootReboot: "rescue:fastboot-reboot",
  emulatorInfo: "rescue:emulator-info",
  emulatorCreate: "rescue:emulator-create",
  rescueFolders: "rescue:folders",
  rescueChooseFolder: "rescue:choose-folder",
  rescuePullFolder: "rescue:pull-folder",
  rescueSpeechInfo: "rescue:speech-info",
  rescueSpeak: "rescue:speak",
  switchProbe: "switch:probe",
  switchScreenshot: "switch:screenshot",
  switchInput: "switch:input",
  switchReleaseCheck: "switch:releases",
  switchChooseFolder: "switch:choose-folder",
  switchSdInstall: "switch:sd-install",
  switchListFiles: "switch:files",
  switchCopyFrom: "switch:copy-from",
  switchCopyTo: "switch:copy-to",
  switchBackupSaves: "switch:backup-saves",
  switchRestoreSaves: "switch:restore-saves",
  switchInstallHomebrew: "switch:install-homebrew",
  switchPullAlbum: "switch:pull-album",
  switchChooseInstallFiles: "switch:choose-install-files",
  switchNetworkInstall: "switch:network-install",
  switchHbmenuFix: "switch:hbmenu-fix",
  switchOpenHbmenu: "switch:open-hbmenu",
  doctorList: "doctor:list",
  doctorCheck: "doctor:check",
  doctorFix: "doctor:fix",
  filesChooseRoot: "files:choose-root",
  filesListLocal: "files:list-local",
  filesListAndroid: "files:list-android",
  filesPullAndroid: "files:pull-android",
  filesPushAndroid: "files:push-android",
  filesPreviewLocal: "files:preview-local",
  filesPreviewAndroid: "files:preview-android",
} as const;
