import type {
  AgentsEvent,
  AgentsState,
  CaptureResult,
  NamedToken,
  NamedTokenResult,
  PermissionAnswer,
} from "./agents.js";
import type {
  CameraActionResult,
  CameraEvent,
  CameraListResult,
  CameraModeInfo,
  CameraModeState,
  CameraSettings,
} from "./camera.js";
import type { Device } from "./devices.js";
import type { ConnectActionOutcome, ConnectAdbInfo, ManualConnectInput, MdnsServicesResult, QrPairInput, QrPairResult, UsbDetectResult } from "./connect.js";
import type { ControlSetRequest, ControlState } from "./control.js";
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
  MacroExportResult,
  MacroResult,
  MacroRunOutcome,
  MacroStep,
  MacroTarget,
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
import type {
  BroadcastInput,
  BroadcastOutcome,
  BroadcastTarget,
  ScreenEvent,
  ScreenInput,
  ScreenQuality,
} from "./screen.js";
import type { DeviceOrientation } from "./orientation.js";
import type { WifiDevice } from "./wifi.js";
import type { AppSettings } from "./settings.js";
import type { OnboardingProgress } from "./onboarding.js";
import type { UpdateActionResult, UpdateSettings, UpdateState } from "./updates.js";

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
}

export interface UpdateMacroInput {
  readonly id: string;
  readonly name?: string;
  readonly steps?: readonly MacroStep[];
}

export interface PopoutStageRequest {
  readonly serial: string;
  readonly display?: string;
}

export type PopoutStageResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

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

export interface GhosthandsApi {
  listDevices(): Promise<DeviceListResult>;
  /** Checks whether the one-click adb download is available and whether Google's terms were accepted. */
  adbSetupInfo(): Promise<AdbSetupInfo>;
  /** Downloads Google's platform-tools into the app's data folder. acceptTerms records acceptance of Google's terms. */
  downloadAdb(acceptTerms: boolean): Promise<AdbDownloadResult>;
  /** Starts streaming a device screen. The default display is the phone's main screen. */
  startScreen(serial: string, display?: string): Promise<void>;
  stopScreen(serial: string, display?: string): Promise<void>;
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

  /** Reads the last orientation chosen for a device, defaulting to auto. */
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
  /** Named script tokens with their secrets, for Show and Copy in the Agents card. */
  namedTokens(): Promise<NamedToken[]>;
  createNamedToken(name: string): Promise<NamedTokenResult>;
  revokeNamedToken(id: string): Promise<void>;
  /** Removes a remembered "always allow for this device" permission. */
  revokePermission(id: string): Promise<void>;
  setPaused(paused: boolean): Promise<void>;
  answerPermission(id: string, answer: PermissionAnswer): void;
  sendCapture(result: CaptureResult): void;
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

  /** Saved video and audio defaults. */
  settingsGet(): Promise<AppSettings>;
  /** Validates and saves video and audio defaults. */
  settingsSet(settings: AppSettings): Promise<SettingsUpdateResult>;
  /** Action log location and size. */
  logsInfo(): Promise<ActionLogInfo | undefined>;
  /** Deletes the action log file. */
  clearActionLog(): Promise<ActionLogClearResult>;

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
  /** The active camera session, for presence badges. */
  cameraState(): Promise<CameraModeState>;
  /** Asks the phone which cameras it has. */
  listCameras(serial: string): Promise<CameraListResult>;
  /** Starts the phone camera stream, preview and optional audio in camera mode. Only the user can call this. */
  startCamera(settings: CameraSettings): Promise<CameraActionResult>;
  stopCamera(): Promise<void>;
  /** Registers the Windows virtual camera helper, elevating once with Windows administrator approval. */
  registerCamera(): Promise<CameraActionResult>;
  /** Subscribes to camera state, status, config and video frames; returns the unsubscribe function. */
  onCameraEvent(listener: (event: CameraEvent) => void): () => void;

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
}

export const IPC = {
  listDevices: "devices:list",
  onboardingGet: "onboarding:get",
  onboardingSet: "onboarding:set",
  adbSetup: "adb:setup",
  adbDownload: "adb:download",
  startScreen: "screen:start",
  stopScreen: "screen:stop",
  screenQuality: "screen:quality",
  screenInput: "screen:input",
  screenBroadcast: "screen:broadcast",
  screenEvent: "screen:event",
  roomsClose: "rooms:close",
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
  revokePermission: "agents:permission-revoke",
  setPaused: "agents:pause",
  answerPermission: "agents:permission",
  captureResult: "agents:capture",
  copyText: "agents:copy",
  agentsEvent: "agents:event",
  clientsList: "clients:list",
  clientsConfigure: "clients:configure",
  clientsRemove: "clients:remove",
  clientsPreview: "clients:preview",
  settingsGet: "settings:get",
  settingsSet: "settings:set",
  logsInfo: "logs:info",
  logsClear: "logs:clear",
  macrosList: "macros:list",
  macrosCreate: "macros:create",
  macrosUpdate: "macros:update",
  macrosDelete: "macros:delete",
  macrosRun: "macros:run",
  macrosRunMany: "macros:run-many",
  macrosTargetAt: "macros:target-at",
  macrosImport: "macros:import",
  macrosExport: "macros:export",
  schedulesList: "schedules:list",
  schedulesCreate: "schedules:create",
  schedulesUpdate: "schedules:update",
  schedulesDelete: "schedules:delete",
  cameraInfo: "camera:info",
  cameraState: "camera:state",
  cameraList: "camera:list",
  cameraStart: "camera:start",
  cameraStop: "camera:stop",
  cameraRegister: "camera:register",
  cameraEvent: "camera:event",
  updatesState: "updates:state",
  updatesSettings: "updates:settings",
  updatesCheck: "updates:check",
  updatesRestart: "updates:restart",
  updatesEvent: "updates:event",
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
} as const;
