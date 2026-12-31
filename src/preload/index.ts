import type { BrowsersEvent, ExtensionFolder, OpenBrowser, OwnBrowsersCode, OwnBrowsersState } from "../shared/browsers.js";
import type { HelperChoiceResult, WrittenHelper } from "../shared/written-helpers.js";
import type { KnowledgeFile, KnowledgeResult } from "../shared/knowledge.js";
import type { RecognitionState } from "../shared/recognition.js";
import type { AdapterFileResult, AdapterSummary, MapSummary } from "../shared/adapters/state.js";
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type {
  AgentsEvent,
  AgentsState,
  NamedToken,
  NamedTokenResult,
  PermissionAnswer,
  RemoveAgentPermissionRequest,
} from "../shared/agents.js";
import type { QuestionReply } from "../shared/questions.js";
import type { AcpAgentInfo, AcpEvent, AcpPromptResult, AcpStartResult } from "../shared/acp.js";
import type { ControlSetRequest, ControlState } from "../shared/control.js";
import type { AgentPolicy } from "../shared/levels.js";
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
  type ClientConfigAction,
  type ClientConfigPreview,
  type ClientInfo,
  type ConfigureClientResult,
  type DeviceListResult,
  type DevicePinResult,
  type DevicePinSetRequest,
  type DisplaysResult,
  type GhosthandsApi,
  type OrientationResult,
  type PopoutAlwaysOnTopRequest,
  type PopoutStageEvent,
  type PopoutStageRequest,
  type PopoutStageResult,
  type SettingsUpdateResult,
  type StartScreenOptions,
  type StartVirtualDisplayRequest,
  type StartVirtualDisplayResult,
  type UnlockActionResult,
} from "../shared/api.js";
import type { DeviceOrientation } from "../shared/orientation.js";
import type { DoctorCheck, DoctorFixOutcome, DoctorTarget } from "../shared/devices.js";
import type {
  AudioStateEvent,
  AudioSetupPlan,
  AudioStatus,
  PhoneAudioRoute,
  PhoneMicActionResult,
  PhoneSpeakerActionResult,
} from "../shared/audio.js";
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
} from "../shared/camera.js";
import type { PhotoRequest, ProChange } from "../shared/pro-camera.js";
import type { DualCameraEvent } from "../shared/dual-camera.js";
import type { CombinedStartResult, MediaEvent, ObsAddressResult } from "../shared/media.js";
import type {
  GameForegroundResult,
  GameProfile,
  GameProfileDeleteResult,
  GameProfileExportResult,
  GameProfileResult,
} from "../shared/games.js";
import type {
  BulkMacroTarget,
  Macro,
  MacroBulkOutcome,
  MacroDeleteResult,
  MacroDraft,
  MacroExportResult,
  MacroRecordingState,
  MacroResult,
  MacroRunOutcome,
  MacroRunProgress,
  MacroStartResult,
  MacroTarget,
} from "../shared/macros.js";
import type { DeviceHealth } from "../shared/health.js";
import type {
  Schedule,
  ScheduleDeleteResult,
  ScheduleInput,
  ScheduleResult,
  ScheduleUpdateInput,
} from "../shared/schedules.js";
import type { BroadcastInput, BroadcastOutcome, BroadcastTarget, ScreenEvent, ScreenQuality } from "../shared/screen.js";
import type { WifiDevice } from "../shared/wifi.js";
import type { AppSettings } from "../shared/settings.js";
import type { AppsEvent, OpenApp } from "../shared/desktops.js";
import type { EarlyControlsStatus, RestartAppResult } from "../shared/early.js";
import type { RecordingResult, RecordingStartResult } from "../shared/recordings.js";
import type {
  FlowRunListResult,
  FlowRunPictureResult,
  FlowRunReadResult,
  FlowRunRemoveResult,
} from "../shared/flows/runs.js";
import type { EvidencePictureResult, EvidenceSaveResult } from "../shared/evidence.js";
import type { LooksResult } from "../shared/looks.js";
import type { OnboardingProgress } from "../shared/onboarding.js";
import type { AppNames } from "../shared/app-names.js";
import type {
  DiagnosticsEvent,
  DiagnosticsStartup,
  OpenLogFolderResult,
  ProblemReportCopyResult,
  ProblemReportOpenResult,
  ProblemReportRequest,
  ProblemReportResult,
  ProblemReportSaveResult,
} from "../shared/diagnostics.js";
import type {
  UsageDeleteResult,
  UsageSettings,
  UsageSharingState,
  UsageUiEvent,
} from "../shared/usage/index.js";
import type { UpdateActionResult, UpdateSettings, UpdateState } from "../shared/updates.js";
import type {
  ConnectActionOutcome,
  ConnectAdbInfo,
  ManualConnectInput,
  MdnsServicesResult,
  QrPairInput,
  QrPairResult,
  UsbDetectResult,
} from "../shared/connect.js";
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
} from "../shared/rescue.js";
import type { DeviceFileListResult, FilePreviewResult, FileTransferResult, LocalListResult } from "../shared/files.js";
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
} from "../shared/switch.js";

function subscribe<T>(channel: string, listener: (event: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, payload: T) => listener(payload);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.off(channel, handler);
  };
}

const api: GhosthandsApi = {
  acp: {
    detect: async () => (await ipcRenderer.invoke(IPC.acpDetect)) as AcpAgentInfo[],
    start: async (request) => (await ipcRenderer.invoke(IPC.acpStart, request)) as AcpStartResult,
    prompt: async (request) => (await ipcRenderer.invoke(IPC.acpPrompt, request)) as AcpPromptResult,
    cancel: async (sessionId) => {
      await ipcRenderer.invoke(IPC.acpCancel, sessionId);
    },
    stop: async (sessionId) => {
      await ipcRenderer.invoke(IPC.acpStop, sessionId);
    },
    respondPermission: async (response) => {
      await ipcRenderer.invoke(IPC.acpPermission, response);
    },
    onUpdate: (listener) => subscribe<AcpEvent>(IPC.acpEvent, listener),
  },
  listDevices: async () => (await ipcRenderer.invoke(IPC.listDevices)) as DeviceListResult,
  getOnboarding: async () => (await ipcRenderer.invoke(IPC.onboardingGet)) as OnboardingProgress,
  setOnboarding: async (progress) => (await ipcRenderer.invoke(IPC.onboardingSet, progress)) as OnboardingProgress,
  adbSetupInfo: async () => (await ipcRenderer.invoke(IPC.adbSetup)) as AdbSetupInfo,
  downloadAdb: async (acceptTerms) => (await ipcRenderer.invoke(IPC.adbDownload, acceptTerms)) as AdbDownloadResult,
  startScreen: async (serial, display, options?: StartScreenOptions) => {
    await ipcRenderer.invoke(IPC.startScreen, serial, display, options);
  },
  stopScreen: async (serial, display) => {
    await ipcRenderer.invoke(IPC.stopScreen, serial, display);
  },
  listDisplays: async (serial?: string) =>
    (await ipcRenderer.invoke(IPC.displaysList, serial)) as DisplaysResult,
  startVirtualDisplay: async (request: StartVirtualDisplayRequest) =>
    (await ipcRenderer.invoke(IPC.screenStartVirtual, request)) as StartVirtualDisplayResult,
  unlockDevice: async (serial: string) =>
    (await ipcRenderer.invoke(IPC.deviceUnlock, { serial })) as UnlockActionResult,
  savedDevicePins: async () => (await ipcRenderer.invoke(IPC.devicePins)) as string[],
  saveDevicePin: async (request: DevicePinSetRequest) =>
    (await ipcRenderer.invoke(IPC.devicePinSet, request)) as DevicePinResult,
  clearDevicePin: async (serial: string) =>
    (await ipcRenderer.invoke(IPC.devicePinClear, { serial })) as DevicePinResult,
  setScreenQuality: async (serial: string, display: string, quality: ScreenQuality) => {
    await ipcRenderer.invoke(IPC.screenQuality, { serial, display, quality });
  },
  sendInput: (serial, input, display) => ipcRenderer.send(IPC.screenInput, serial, input, display),
  broadcastInput: async (targets: readonly BroadcastTarget[], input: BroadcastInput) =>
    (await ipcRenderer.invoke(IPC.screenBroadcast, { targets, input })) as BroadcastOutcome,
  onScreenEvent: (listener) => subscribe<ScreenEvent>(IPC.screenEvent, listener),
  closeRoom: async (roomId) => {
    await ipcRenderer.invoke(IPC.roomsClose, roomId);
  },

  checkHealth: async (serial?: string) =>
    (await ipcRenderer.invoke(IPC.healthCheck, serial === undefined ? {} : { serial })) as DeviceHealth[],
  controlState: async () => (await ipcRenderer.invoke(IPC.controlState)) as ControlState,
  setControl: async (request: ControlSetRequest) =>
    (await ipcRenderer.invoke(IPC.controlSet, request)) as ControlState,
  onControlState: (listener) => subscribe<ControlState>(IPC.controlState, listener),
  popOutStage: async (request: PopoutStageRequest) =>
    (await ipcRenderer.invoke(IPC.stagePopout, request)) as PopoutStageResult,
  setPopoutAlwaysOnTop: async (request: PopoutAlwaysOnTopRequest) =>
    (await ipcRenderer.invoke(IPC.stagePopoutAlwaysOnTop, request)) as PopoutStageResult,
  onPopoutStageChanged: (listener) => subscribe<PopoutStageEvent>(IPC.stagePopoutChanged, listener),
  setStageFullscreen: async (fullscreen: boolean) => {
    await ipcRenderer.invoke(IPC.stageFullscreen, fullscreen);
  },
  onStageFullscreenChanged: (listener) => subscribe<boolean>(IPC.stageFullscreenChanged, listener),
  orientationState: async (serial: string) =>
    (await ipcRenderer.invoke(IPC.orientationState, serial)) as DeviceOrientation,
  setOrientation: async (request) => (await ipcRenderer.invoke(IPC.orientationSet, request)) as OrientationResult,
  listWifiDevices: async () => (await ipcRenderer.invoke(IPC.wifiDevices)) as WifiDevice[],
  setWifiDeviceEnabled: async (address: string, enabled: boolean) =>
    (await ipcRenderer.invoke(IPC.wifiDeviceEnabled, { address, enabled })) as WifiDevice[],
  forgetWifiDevice: async (address: string) =>
    (await ipcRenderer.invoke(IPC.wifiDeviceForget, { address })) as WifiDevice[],

  connectAdbInfo: async () => (await ipcRenderer.invoke(IPC.connectAdbInfo)) as ConnectAdbInfo,
  connectUsbDevices: async () => (await ipcRenderer.invoke(IPC.connectUsbDevices)) as UsbDetectResult,
  connectMdnsServices: async () => (await ipcRenderer.invoke(IPC.connectMdnsServices)) as MdnsServicesResult,
  connectQrPair: async (input: QrPairInput) => (await ipcRenderer.invoke(IPC.connectQrPair, input)) as QrPairResult,
  connectSwitchWifi: async (serial: string) =>
    (await ipcRenderer.invoke(IPC.connectSwitchWifi, { serial })) as ConnectActionOutcome,
  connectManual: async (input: ManualConnectInput) =>
    (await ipcRenderer.invoke(IPC.connectManual, input)) as ConnectActionOutcome,

  agentsState: async () => (await ipcRenderer.invoke(IPC.agentsState)) as AgentsState,
  agentsToken: async () => (await ipcRenderer.invoke(IPC.agentsToken)) as string | undefined,
  regenerateToken: async () => {
    await ipcRenderer.invoke(IPC.regenerateToken);
  },
  namedTokens: async () => (await ipcRenderer.invoke(IPC.namedTokens)) as NamedToken[],
  createNamedToken: async (name) => (await ipcRenderer.invoke(IPC.createNamedToken, name)) as NamedTokenResult,
  regenerateNamedToken: async (id) => (await ipcRenderer.invoke(IPC.regenerateNamedToken, id)) as NamedTokenResult,
  revokeNamedToken: async (id) => {
    await ipcRenderer.invoke(IPC.revokeNamedToken, id);
  },
  revokePermission: async (id) => {
    await ipcRenderer.invoke(IPC.revokePermission, id);
  },
  setPaused: async (paused) => {
    await ipcRenderer.invoke(IPC.setPaused, paused);
  },
  setAgentPaused: async (nickname: string, paused: boolean) => {
    await ipcRenderer.invoke(IPC.agentPause, { nickname, paused });
  },
  waitingQuestions: () => ipcRenderer.invoke(IPC.waitingQuestions),
  closeLiveView: async () => {
    await ipcRenderer.invoke(IPC.closeLiveView);
  },
  openFullApp: async () => {
    await ipcRenderer.invoke(IPC.openFullApp);
  },
  givePhone: async (serial: string, agent: string | null) => {
    await ipcRenderer.invoke(IPC.phoneGive, { serial, agent });
  },
  setPhoneReadOnly: async (serial: string, readOnly: boolean) => {
    await ipcRenderer.invoke(IPC.phoneReadOnly, { serial, readOnly });
  },
  setAgentPhones: async (nickname: string, phones: readonly string[] | null) => {
    await ipcRenderer.invoke(IPC.agentPhones, { nickname, phones });
  },
  setAgentPolicy: async (name: string | null, { level, unasked }: AgentPolicy) => {
    await ipcRenderer.invoke(IPC.agentPolicy, { name, level, unasked });
  },
  setHelpersInYolo: async (on: boolean) => {
    await ipcRenderer.invoke(IPC.helpersInYolo, { on });
  },
  removeAgentPermission: async (request: RemoveAgentPermissionRequest) => {
    await ipcRenderer.invoke(IPC.agentPermissionRemove, request);
  },
  disconnectAgent: async (nickname: string) => {
    await ipcRenderer.invoke(IPC.agentDisconnect, { nickname });
  },
  answerPermission: (id, answer: PermissionAnswer) => ipcRenderer.send(IPC.answerPermission, id, answer),
  answerQuestion: (id, reply: QuestionReply) => ipcRenderer.send(IPC.answerQuestion, id, reply),
  sendCapture: (result) => ipcRenderer.send(IPC.captureResult, result),
  sendSignature: (result) => ipcRenderer.send(IPC.signatureResult, result),
  copyText: async (text) => {
    await ipcRenderer.invoke(IPC.copyText, text);
  },
  listClients: async () => (await ipcRenderer.invoke(IPC.clientsList)) as ClientInfo[],
  configureClients: async (ids) => (await ipcRenderer.invoke(IPC.clientsConfigure, ids)) as ConfigureClientResult[],
  removeClients: async (ids) => (await ipcRenderer.invoke(IPC.clientsRemove, ids)) as ConfigureClientResult[],
  previewClient: async (id: string, action: ClientConfigAction) =>
    (await ipcRenderer.invoke(IPC.clientsPreview, { id, action })) as ClientConfigPreview,
  onAgentsEvent: (listener) => subscribe<AgentsEvent>(IPC.agentsEvent, listener),
  browsersList: async () => (await ipcRenderer.invoke(IPC.browsersList)) as OpenBrowser[],
  browserWatch: async (id, shows) => {
    await ipcRenderer.invoke(IPC.browserWatch, id, shows);
  },
  browserClose: async (id) => {
    await ipcRenderer.invoke(IPC.browserClose, id);
  },
  browserSessions: async () => (await ipcRenderer.invoke(IPC.browserSessions)) as BrowserSessionsResult,
  browserSessionForget: async (name) =>
    (await ipcRenderer.invoke(IPC.browserSessionForget, name)) as BrowserSessionForgetResult,
  ownBrowsersState: async () => (await ipcRenderer.invoke(IPC.ownBrowsersState)) as OwnBrowsersState,
  ownBrowsersCode: async () => (await ipcRenderer.invoke(IPC.ownBrowsersCode)) as OwnBrowsersCode | undefined,
  ownBrowsersEndCode: async () => {
    await ipcRenderer.invoke(IPC.ownBrowsersEndCode);
  },
  ownBrowsersForget: async (id) =>
    (await ipcRenderer.invoke(IPC.ownBrowsersForget, id)) as OwnBrowserForgetResult,
  ownBrowsersOpenFolder: async (folder: ExtensionFolder) =>
    (await ipcRenderer.invoke(IPC.ownBrowsersOpenFolder, folder)) as OpenExtensionFolderResult,
  onOwnBrowsersEvent: (listener) => subscribe<OwnBrowsersState>(IPC.ownBrowsersEvent, listener),
  browserInput: (id, input) => ipcRenderer.send(IPC.browserInput, id, input),
  browserKeep: async (id, kept) => {
    await ipcRenderer.invoke(IPC.browserKeep, id, kept);
  },
  onBrowsersEvent: (listener) => subscribe<BrowsersEvent>(IPC.browsersEvent, listener),
  appsList: async () => (await ipcRenderer.invoke(IPC.appsList)) as OpenApp[],
  appWatch: async (id, shows) => {
    await ipcRenderer.invoke(IPC.appWatch, id, shows);
  },
  appClose: async (id) => {
    await ipcRenderer.invoke(IPC.appClose, id);
  },
  onAppsEvent: (listener) => subscribe<AppsEvent>(IPC.appsEvent, listener),

  settingsGet: async () => (await ipcRenderer.invoke(IPC.settingsGet)) as AppSettings,
  settingsSet: async (settings) => (await ipcRenderer.invoke(IPC.settingsSet, settings)) as SettingsUpdateResult,
  earlyControlsState: async () => (await ipcRenderer.invoke(IPC.earlyControlsState)) as EarlyControlsStatus,
  restartApp: async () => (await ipcRenderer.invoke(IPC.restartApp)) as RestartAppResult,
  evidencePicture: async (id: string) =>
    (await ipcRenderer.invoke(IPC.evidencePicture, id)) as EvidencePictureResult,
  saveEvidencePicture: async (id: string) =>
    (await ipcRenderer.invoke(IPC.evidenceSave, id)) as EvidenceSaveResult,
  recordingStart: async (request) => (await ipcRenderer.invoke(IPC.recordingStart, request)) as RecordingStartResult,
  recordingChunk: async (chunk) => (await ipcRenderer.invoke(IPC.recordingChunk, chunk)) as RecordingResult,
  recordingStop: async (id: string) => (await ipcRenderer.invoke(IPC.recordingStop, id)) as RecordingResult,
  recordingShow: async () => {
    await ipcRenderer.invoke(IPC.recordingShow);
  },
  flowRuns: {
    list: async () => (await ipcRenderer.invoke(IPC.flowRunsList)) as FlowRunListResult,
    read: async (id: string) => (await ipcRenderer.invoke(IPC.flowRunsRead, id)) as FlowRunReadResult,
    picture: async (id: string, name: string) =>
      (await ipcRenderer.invoke(IPC.flowRunsPicture, { id, name })) as FlowRunPictureResult,
    remove: async (id: string) => (await ipcRenderer.invoke(IPC.flowRunsRemove, id)) as FlowRunRemoveResult,
  },
  clearEvidencePictures: async () => {
    await ipcRenderer.invoke(IPC.evidenceClear);
  },
  looks: {
    list: async () => (await ipcRenderer.invoke(IPC.looksList)) as LooksResult,
    set: async (look) => (await ipcRenderer.invoke(IPC.looksSet, look)) as LooksResult,
    forget: async (hardwareId) => (await ipcRenderer.invoke(IPC.looksForget, hardwareId)) as LooksResult,
  },
  logsInfo: async () => (await ipcRenderer.invoke(IPC.logsInfo)) as ActionLogInfo | undefined,
  clearActionLog: async () => (await ipcRenderer.invoke(IPC.logsClear)) as ActionLogClearResult,
  reportRendererError: (report) => {
    try {
      ipcRenderer.send(IPC.rendererError, report);
    } catch {
      // A window that is closing can fail to send; the app log keeps running.
    }
  },
  diagnosticsStartup: async () => (await ipcRenderer.invoke(IPC.diagnosticsStartup)) as DiagnosticsStartup,
  onDiagnosticsEvent: (listener) => subscribe<DiagnosticsEvent>(IPC.diagnosticsEvent, listener),
  buildProblemReport: async (request: ProblemReportRequest) =>
    (await ipcRenderer.invoke(IPC.problemReportBuild, request)) as ProblemReportResult,
  openProblemOnGitHub: async (request: ProblemReportRequest) =>
    (await ipcRenderer.invoke(IPC.problemReportOpen, request)) as ProblemReportOpenResult,
  saveProblemReport: async (request: ProblemReportRequest) =>
    (await ipcRenderer.invoke(IPC.problemReportSave, request)) as ProblemReportSaveResult,
  copyProblemReport: async (request: ProblemReportRequest) =>
    (await ipcRenderer.invoke(IPC.problemReportCopy, request)) as ProblemReportCopyResult,
  openLogFolder: async () => (await ipcRenderer.invoke(IPC.openLogFolder)) as OpenLogFolderResult,

  listMacros: async () => (await ipcRenderer.invoke(IPC.macrosList)) as Macro[],
  createMacro: async (input) => (await ipcRenderer.invoke(IPC.macrosCreate, input)) as MacroResult,
  updateMacro: async (input) => (await ipcRenderer.invoke(IPC.macrosUpdate, input)) as MacroResult,
  deleteMacro: async (id) => (await ipcRenderer.invoke(IPC.macrosDelete, id)) as MacroDeleteResult,
  runMacro: async (serial, macroId, display) => (await ipcRenderer.invoke(IPC.macrosRun, serial, macroId, display)) as MacroRunOutcome,
  runMacroMany: async (targets: readonly BulkMacroTarget[], macroId: string) =>
    (await ipcRenderer.invoke(IPC.macrosRunMany, targets, macroId)) as MacroBulkOutcome,
  macroTargetAt: async (serial, point) =>
    (await ipcRenderer.invoke(IPC.macrosTargetAt, serial, point)) as MacroTarget | undefined,
  importMacro: async () => (await ipcRenderer.invoke(IPC.macrosImport)) as MacroResult,
  startMacro: async (input) => (await ipcRenderer.invoke(IPC.macrosStart, input)) as MacroStartResult,
  stopMacro: async (runId) => {
    await ipcRenderer.invoke(IPC.macrosStop, runId);
  },
  macroRuns: async () => (await ipcRenderer.invoke(IPC.macrosRuns)) as MacroRunProgress[],
  onMacrosChanged: (listener) => subscribe(IPC.macrosChanged, listener),
  onMacroProgress: (listener) => subscribe(IPC.macrosProgress, listener),
  startMacroRecording: async () => {
    await ipcRenderer.invoke(IPC.macrosRecord);
  },
  stopMacroRecording: async () => (await ipcRenderer.invoke(IPC.macrosRecordStop)) as MacroRecordingState,
  discardMacroRecording: async () => {
    await ipcRenderer.invoke(IPC.macrosRecordDiscard);
  },
  onMacroRecording: (listener) => subscribe(IPC.macrosRecording, listener),
  lastMacroSteps: async (device) => (await ipcRenderer.invoke(IPC.macrosLastSteps, device)) as MacroDraft,
  exportMacro: async (id) => (await ipcRenderer.invoke(IPC.macrosExport, id)) as MacroExportResult,

  listSchedules: async () => (await ipcRenderer.invoke(IPC.schedulesList)) as Schedule[],
  createSchedule: async (input: ScheduleInput) => (await ipcRenderer.invoke(IPC.schedulesCreate, input)) as ScheduleResult,
  updateSchedule: async (input: ScheduleUpdateInput) =>
    (await ipcRenderer.invoke(IPC.schedulesUpdate, input)) as ScheduleResult,
  deleteSchedule: async (id) => (await ipcRenderer.invoke(IPC.schedulesDelete, id)) as ScheduleDeleteResult,

  cameraInfo: async () => (await ipcRenderer.invoke(IPC.cameraInfo)) as CameraModeInfo,
  cameraState: async (serial) => (await ipcRenderer.invoke(IPC.cameraState, serial)) as CameraModeState,
  listCameras: async (serial) => (await ipcRenderer.invoke(IPC.cameraList, serial)) as CameraListResult,
  cameraLenses: async (serial) => (await ipcRenderer.invoke(IPC.cameraLenses, serial)) as CameraLensesResult,
  cameraChange: async (serial: string, change: ProChange) =>
    (await ipcRenderer.invoke(IPC.cameraChange, { serial, change })) as CameraChangeResult,
  cameraPhoto: async (serial: string, request: PhotoRequest) =>
    (await ipcRenderer.invoke(IPC.cameraPhoto, { serial, request })) as CameraPhotoResult,
  cameraRecordStart: async (serial) =>
    (await ipcRenderer.invoke(IPC.cameraRecordStart, serial)) as CameraRecordStartResult,
  cameraRecordStop: async (serial) =>
    (await ipcRenderer.invoke(IPC.cameraRecordStop, serial)) as CameraRecordStopResult,
  openCameraFolder: async () => {
    await ipcRenderer.invoke(IPC.cameraOpenFolder);
  },
  startCamera: async (settings) => (await ipcRenderer.invoke(IPC.cameraStart, settings)) as CameraActionResult,
  stopCamera: async (serial) => {
    await ipcRenderer.invoke(IPC.cameraStop, serial);
  },
  setWebcam: async (serial, on) => (await ipcRenderer.invoke(IPC.cameraWebcam, { serial, on })) as CameraActionResult,
  registerCamera: async () => (await ipcRenderer.invoke(IPC.cameraRegister)) as CameraActionResult,
  onCameraEvent: (listener) => subscribe<CameraEvent>(IPC.cameraEvent, listener),
  dualCameraStart: async (serial) => (await ipcRenderer.invoke(IPC.dualCameraStart, serial)) as CameraActionResult,
  dualCameraStop: async (serial) => {
    await ipcRenderer.invoke(IPC.dualCameraStop, serial);
  },
  watchMedia: async (source) => {
    await ipcRenderer.invoke(IPC.mediaWatch, source);
  },
  unwatchMedia: async (source) => {
    await ipcRenderer.invoke(IPC.mediaUnwatch, source);
  },
  onMediaEvent: (listener) => subscribe<MediaEvent>(IPC.mediaEvent, listener),
  obsAddress: async (source) => (await ipcRenderer.invoke(IPC.obsAddress, source)) as ObsAddressResult,
  renewObsAddresses: async () => {
    await ipcRenderer.invoke(IPC.obsRenew);
  },
  startCombined: async (webcam) => (await ipcRenderer.invoke(IPC.combinedStart, webcam)) as CombinedStartResult,
  sendCombinedFrame: (frame) => ipcRenderer.send(IPC.combinedFrame, frame),
  stopCombined: async () => {
    await ipcRenderer.invoke(IPC.combinedStop);
  },
  sendPicture: (result) => ipcRenderer.send(IPC.mediaPicture, result),
  onDualCameraEvent: (listener) => subscribe<DualCameraEvent>(IPC.dualCameraEvent, listener),

  audioSetupPlan: async () => (await ipcRenderer.invoke(IPC.audioSetupPlan)) as AudioSetupPlan,
  audioStatus: async (serial?: string) =>
    (await ipcRenderer.invoke(IPC.audioStatus, serial)) as AudioStatus,
  audioState: async () => (await ipcRenderer.invoke(IPC.audioState)) as AudioStateEvent,
  audioRoute: async (serial?: string) =>
    (await ipcRenderer.invoke(IPC.audioRoute, serial)) as PhoneAudioRoute,
  startPhoneMic: async (serial: string) =>
    (await ipcRenderer.invoke(IPC.phoneMicStart, serial)) as PhoneMicActionResult,
  stopPhoneMic: async () => (await ipcRenderer.invoke(IPC.phoneMicStop)) as PhoneMicActionResult,
  startPhoneSpeaker: async (serial: string) =>
    (await ipcRenderer.invoke(IPC.phoneSpeakerStart, serial)) as PhoneSpeakerActionResult,
  stopPhoneSpeaker: async () =>
    (await ipcRenderer.invoke(IPC.phoneSpeakerStop)) as PhoneSpeakerActionResult,
  onAudioState: (listener) => subscribe<AudioStateEvent>(IPC.audioEvent, listener),

  usageState: async () => (await ipcRenderer.invoke(IPC.usageState)) as UsageSharingState,
  setUsageSettings: async (settings: UsageSettings) =>
    (await ipcRenderer.invoke(IPC.usageSettings, settings)) as UsageSharingState,
  usagePreview: async () => (await ipcRenderer.invoke(IPC.usagePreview)) as string,
  deleteSharedUsage: async () => (await ipcRenderer.invoke(IPC.usageDelete)) as UsageDeleteResult,
  recordUsage: (event: UsageUiEvent) => ipcRenderer.send(IPC.usageEvent, event),

  updateState: async () => (await ipcRenderer.invoke(IPC.updatesState)) as UpdateState,
  updateSettings: async (settings: UpdateSettings) =>
    (await ipcRenderer.invoke(IPC.updatesSettings, settings)) as UpdateState,
  checkForUpdates: async () => (await ipcRenderer.invoke(IPC.updatesCheck)) as UpdateState,
  restartToUpdate: async () => (await ipcRenderer.invoke(IPC.updatesRestart)) as UpdateActionResult,
  onUpdateState: (listener) => subscribe<UpdateState>(IPC.updatesEvent, listener),

  appNames: async (packages = []) => (await ipcRenderer.invoke(IPC.appNames, packages)) as AppNames,
  listAdapters: async () => (await ipcRenderer.invoke(IPC.adaptersList)) as readonly AdapterSummary[],
  listMaps: async () => (await ipcRenderer.invoke(IPC.adaptersMaps)) as readonly MapSummary[],
  forgetMap: async (packageName) => (await ipcRenderer.invoke(IPC.adaptersForgetMap, packageName)) as AdapterFileResult,
  recognitionStates: async () => (await ipcRenderer.invoke(IPC.recognitionList)) as readonly RecognitionState[],
  getRecognition: async (part) => (await ipcRenderer.invoke(IPC.recognitionGet, part)) as AdapterFileResult,
  removeRecognition: async (part) => (await ipcRenderer.invoke(IPC.recognitionRemove, part)) as AdapterFileResult,
  listWrittenHelpers: async () => (await ipcRenderer.invoke(IPC.helpersList)) as readonly WrittenHelper[],
  allowHelper: async (choice) => (await ipcRenderer.invoke(IPC.helpersAllow, choice)) as HelperChoiceResult,
  removeHelper: async (choice) => (await ipcRenderer.invoke(IPC.helpersRemove, choice)) as HelperChoiceResult,
  listKnowledge: async () => (await ipcRenderer.invoke(IPC.knowledgeList)) as readonly KnowledgeFile[],
  saveKnowledge: async (file, text) => (await ipcRenderer.invoke(IPC.knowledgeSave, file, text)) as KnowledgeResult,
  deleteKnowledge: async (file) => (await ipcRenderer.invoke(IPC.knowledgeDelete, file)) as KnowledgeResult,
  openKnowledgeFolder: async () => void (await ipcRenderer.invoke(IPC.knowledgeFolder)),
  adapterText: async (packageName) => (await ipcRenderer.invoke(IPC.adaptersText, packageName)) as string | undefined,
  saveAdapter: async (text) => (await ipcRenderer.invoke(IPC.adaptersSave, text)) as AdapterFileResult,
  deleteAdapter: async (packageName) => (await ipcRenderer.invoke(IPC.adaptersDelete, packageName)) as AdapterFileResult,
  importAdapter: async () => (await ipcRenderer.invoke(IPC.adaptersImport)) as AdapterFileResult,
  exportAdapter: async (packageName) => (await ipcRenderer.invoke(IPC.adaptersExport, packageName)) as AdapterFileResult,
  stopRules: (serial, display) => ipcRenderer.send(IPC.adaptersStopRules, serial, display),
  listGameProfiles: async () => (await ipcRenderer.invoke(IPC.gamesProfiles)) as GameProfile[],
  saveGameProfile: async (profile) => (await ipcRenderer.invoke(IPC.gamesSaveProfile, profile)) as GameProfileResult,
  deleteGameProfile: async (packageName) =>
    (await ipcRenderer.invoke(IPC.gamesDeleteProfile, packageName)) as GameProfileDeleteResult,
  importGameProfile: async () => (await ipcRenderer.invoke(IPC.gamesImportProfile)) as GameProfileResult,
  exportGameProfile: async (packageName) =>
    (await ipcRenderer.invoke(IPC.gamesExportProfile, packageName)) as GameProfileExportResult,
  sendGameInput: (serial, touches) => ipcRenderer.send(IPC.gamesInput, serial, touches),
  gameForegroundApp: async (serial) =>
    (await ipcRenderer.invoke(IPC.gamesForegroundApp, serial)) as GameForegroundResult,

  pairWifi: async (input: WifiPairInput) => (await ipcRenderer.invoke(IPC.wifiPair, input)) as RescueActionResult,
  fastbootIdentify: async (serial?: string) =>
    (await ipcRenderer.invoke(IPC.fastbootIdentify, serial === undefined ? {} : { serial })) as FastbootIdentifyResult,
  fastbootReboot: async (serial: string) =>
    (await ipcRenderer.invoke(IPC.fastbootReboot, { serial })) as FastbootRebootResult,
  emulatorInfo: async (product?: string) =>
    (await ipcRenderer.invoke(IPC.emulatorInfo, product === undefined ? {} : { product })) as EmulatorInfo,
  emulatorCreate: async (input: EmulatorCreateInput) =>
    (await ipcRenderer.invoke(IPC.emulatorCreate, input)) as EmulatorCreateResult,
  rescueListFolders: async (serial: string) =>
    (await ipcRenderer.invoke(IPC.rescueFolders, { serial })) as SdcardListResult,
  rescueChooseFolder: async () => (await ipcRenderer.invoke(IPC.rescueChooseFolder)) as ChooseFolderResult,
  rescuePullFolder: async (serial: string, folder: string) =>
    (await ipcRenderer.invoke(IPC.rescuePullFolder, { serial, folder })) as PullFolderResult,
  speechInfo: async () => (await ipcRenderer.invoke(IPC.rescueSpeechInfo)) as SpeechInfo,
  speak: async (text: string) => (await ipcRenderer.invoke(IPC.rescueSpeak, { text })) as RescueActionResult,

  switchProbe: async (ip: string) => (await ipcRenderer.invoke(IPC.switchProbe, { ip })) as SwitchCapabilities,
  switchScreenshot: async (ip: string) =>
    (await ipcRenderer.invoke(IPC.switchScreenshot, { ip })) as SwitchScreenshotResult,
  switchInput: async (ip: string, action: SwitchInputAction) =>
    (await ipcRenderer.invoke(IPC.switchInput, { ...action, ip })) as SwitchActionResult,
  switchReleaseCheck: async (ip?: string) =>
    (await ipcRenderer.invoke(IPC.switchReleaseCheck, ip === undefined ? {} : { ip })) as SwitchUpdateCheck,
  switchChooseFolder: async () =>
    (await ipcRenderer.invoke(IPC.switchChooseFolder)) as SwitchChooseFolderResult,
  switchSdInstall: async (project: SwitchProject) =>
    (await ipcRenderer.invoke(IPC.switchSdInstall, { project })) as SwitchSdInstallResult,
  switchListFiles: async (ip: string, path: string) =>
    (await ipcRenderer.invoke(IPC.switchListFiles, { ip, path })) as SwitchFileListResult,
  filesChooseRoot: async () => (await ipcRenderer.invoke(IPC.filesChooseRoot)) as ChooseFolderResult,
  filesListLocal: async (path?: string) =>
    (await ipcRenderer.invoke(IPC.filesListLocal, path === undefined ? {} : { path })) as LocalListResult,
  filesListAndroid: async (serial: string, path: string) =>
    (await ipcRenderer.invoke(IPC.filesListAndroid, { serial, path })) as DeviceFileListResult,
  filesPullAndroid: async (serial: string, remotePath: string, localDir: string) =>
    (await ipcRenderer.invoke(IPC.filesPullAndroid, {
      serial,
      remote_path: remotePath,
      local_dir: localDir,
    })) as FileTransferResult,
  filesPushAndroid: async (serial: string, localPath: string, remoteDir: string) =>
    (await ipcRenderer.invoke(IPC.filesPushAndroid, {
      serial,
      local_path: localPath,
      remote_dir: remoteDir,
    })) as FileTransferResult,
  filesPreviewLocal: async (path: string) =>
    (await ipcRenderer.invoke(IPC.filesPreviewLocal, { path })) as FilePreviewResult,
  filesPreviewAndroid: async (serial: string, path: string) =>
    (await ipcRenderer.invoke(IPC.filesPreviewAndroid, { serial, path })) as FilePreviewResult,
  switchCopyFromSwitch: async (ip: string, remotePath: string, localPath: string) =>
    (await ipcRenderer.invoke(IPC.switchCopyFrom, {
      ip,
      remote_path: remotePath,
      local_path: localPath,
    })) as SwitchTransferResult,
  switchCopyToSwitch: async (ip: string, localPath: string, remotePath: string) =>
    (await ipcRenderer.invoke(IPC.switchCopyTo, {
      ip,
      local_path: localPath,
      remote_path: remotePath,
    })) as SwitchTransferResult,
  switchBackupSaves: async (ip: string, remoteFolder?: string, localFolder?: string) =>
    (await ipcRenderer.invoke(IPC.switchBackupSaves, {
      ip,
      ...(remoteFolder === undefined ? {} : { remote_folder: remoteFolder }),
      ...(localFolder === undefined ? {} : { local_folder: localFolder }),
    })) as SwitchTransferResult,
  switchRestoreSaves: async (ip: string, localFolder?: string, remoteFolder?: string) =>
    (await ipcRenderer.invoke(IPC.switchRestoreSaves, {
      ip,
      ...(localFolder === undefined ? {} : { local_folder: localFolder }),
      ...(remoteFolder === undefined ? {} : { remote_folder: remoteFolder }),
    })) as SwitchTransferResult,
  switchInstallHomebrew: async (ip: string, localPath: string) =>
    (await ipcRenderer.invoke(IPC.switchInstallHomebrew, { ip, local_path: localPath })) as SwitchTransferResult,
  switchPullAlbum: async (ip: string, localFolder?: string) =>
    (await ipcRenderer.invoke(IPC.switchPullAlbum, {
      ip,
      ...(localFolder === undefined ? {} : { local_folder: localFolder }),
    })) as SwitchTransferResult,
  switchChooseInstallFiles: async () =>
    (await ipcRenderer.invoke(IPC.switchChooseInstallFiles)) as SwitchChooseFilesResult,
  switchNetworkInstall: async (ip: string, localPaths?: readonly string[]) =>
    (await ipcRenderer.invoke(IPC.switchNetworkInstall, {
      ip,
      ...(localPaths === undefined ? {} : { local_paths: [...localPaths] }),
    })) as SwitchNetworkInstallResult,
  switchHbmenuFix: async (ip?: string) =>
    (await ipcRenderer.invoke(IPC.switchHbmenuFix, ip === undefined ? {} : { ip })) as DoctorFixOutcome,
  switchOpenHbmenu: async (ip: string) =>
    (await ipcRenderer.invoke(IPC.switchOpenHbmenu, { ip })) as SwitchActionResult,
  doctorList: async (target: DoctorTarget) =>
    (await ipcRenderer.invoke(IPC.doctorList, doctorTargetPayload(target))) as {
      readonly checks: readonly DoctorCheck[];
    },
  doctorCheck: async (target: DoctorTarget, checkId: string) =>
    (await ipcRenderer.invoke(IPC.doctorCheck, {
      ...doctorTargetPayload(target),
      check_id: checkId,
    })) as { readonly check: DoctorCheck },
  doctorFix: async (target: DoctorTarget, fixId: string) =>
    (await ipcRenderer.invoke(IPC.doctorFix, {
      ...doctorTargetPayload(target),
      fix_id: fixId,
    })) as DoctorFixOutcome,
};

function doctorTargetPayload(target: DoctorTarget): Record<string, string> {
  if (target.kind === "switch") return { kind: "switch", ip: target.id };
  return { kind: "android", ...(target.id === "" ? {} : { serial: target.id }) };
}

contextBridge.exposeInMainWorld("ghosthands", api);
