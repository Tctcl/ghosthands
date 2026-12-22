import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { AgentsEvent, AgentsState, NamedToken, NamedTokenResult, PermissionAnswer } from "../shared/agents.js";
import type { ControlSetRequest, ControlState } from "../shared/control.js";
import {
  IPC,
  type ActionLogClearResult,
  type ActionLogInfo,
  type AdbDownloadResult,
  type AdbSetupInfo,
  type ClientConfigAction,
  type ClientConfigPreview,
  type ClientInfo,
  type ConfigureClientResult,
  type DeviceListResult,
  type GhosthandsApi,
  type OrientationResult,
  type PopoutAlwaysOnTopRequest,
  type PopoutStageEvent,
  type PopoutStageRequest,
  type PopoutStageResult,
  type SettingsUpdateResult,
} from "../shared/api.js";
import type { DeviceOrientation } from "../shared/orientation.js";
import type {
  CameraActionResult,
  CameraEvent,
  CameraListResult,
  CameraModeInfo,
  CameraModeState,
} from "../shared/camera.js";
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
  MacroExportResult,
  MacroResult,
  MacroRunOutcome,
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
import type { OnboardingProgress } from "../shared/onboarding.js";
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

function subscribe<T>(channel: string, listener: (event: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, payload: T) => listener(payload);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.off(channel, handler);
  };
}

const api: GhosthandsApi = {
  listDevices: async () => (await ipcRenderer.invoke(IPC.listDevices)) as DeviceListResult,
  getOnboarding: async () => (await ipcRenderer.invoke(IPC.onboardingGet)) as OnboardingProgress,
  setOnboarding: async (progress) => (await ipcRenderer.invoke(IPC.onboardingSet, progress)) as OnboardingProgress,
  adbSetupInfo: async () => (await ipcRenderer.invoke(IPC.adbSetup)) as AdbSetupInfo,
  downloadAdb: async (acceptTerms) => (await ipcRenderer.invoke(IPC.adbDownload, acceptTerms)) as AdbDownloadResult,
  startScreen: async (serial, display) => {
    await ipcRenderer.invoke(IPC.startScreen, serial, display);
  },
  stopScreen: async (serial, display) => {
    await ipcRenderer.invoke(IPC.stopScreen, serial, display);
  },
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
  revokeNamedToken: async (id) => {
    await ipcRenderer.invoke(IPC.revokeNamedToken, id);
  },
  revokePermission: async (id) => {
    await ipcRenderer.invoke(IPC.revokePermission, id);
  },
  setPaused: async (paused) => {
    await ipcRenderer.invoke(IPC.setPaused, paused);
  },
  answerPermission: (id, answer: PermissionAnswer) => ipcRenderer.send(IPC.answerPermission, id, answer),
  sendCapture: (result) => ipcRenderer.send(IPC.captureResult, result),
  copyText: async (text) => {
    await ipcRenderer.invoke(IPC.copyText, text);
  },
  listClients: async () => (await ipcRenderer.invoke(IPC.clientsList)) as ClientInfo[],
  configureClients: async (ids) => (await ipcRenderer.invoke(IPC.clientsConfigure, ids)) as ConfigureClientResult[],
  removeClients: async (ids) => (await ipcRenderer.invoke(IPC.clientsRemove, ids)) as ConfigureClientResult[],
  previewClient: async (id: string, action: ClientConfigAction) =>
    (await ipcRenderer.invoke(IPC.clientsPreview, { id, action })) as ClientConfigPreview,
  onAgentsEvent: (listener) => subscribe<AgentsEvent>(IPC.agentsEvent, listener),

  settingsGet: async () => (await ipcRenderer.invoke(IPC.settingsGet)) as AppSettings,
  settingsSet: async (settings) => (await ipcRenderer.invoke(IPC.settingsSet, settings)) as SettingsUpdateResult,
  logsInfo: async () => (await ipcRenderer.invoke(IPC.logsInfo)) as ActionLogInfo | undefined,
  clearActionLog: async () => (await ipcRenderer.invoke(IPC.logsClear)) as ActionLogClearResult,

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
  exportMacro: async (id) => (await ipcRenderer.invoke(IPC.macrosExport, id)) as MacroExportResult,

  listSchedules: async () => (await ipcRenderer.invoke(IPC.schedulesList)) as Schedule[],
  createSchedule: async (input: ScheduleInput) => (await ipcRenderer.invoke(IPC.schedulesCreate, input)) as ScheduleResult,
  updateSchedule: async (input: ScheduleUpdateInput) =>
    (await ipcRenderer.invoke(IPC.schedulesUpdate, input)) as ScheduleResult,
  deleteSchedule: async (id) => (await ipcRenderer.invoke(IPC.schedulesDelete, id)) as ScheduleDeleteResult,

  cameraInfo: async () => (await ipcRenderer.invoke(IPC.cameraInfo)) as CameraModeInfo,
  cameraState: async () => (await ipcRenderer.invoke(IPC.cameraState)) as CameraModeState,
  listCameras: async (serial) => (await ipcRenderer.invoke(IPC.cameraList, serial)) as CameraListResult,
  startCamera: async (settings) => (await ipcRenderer.invoke(IPC.cameraStart, settings)) as CameraActionResult,
  stopCamera: async () => {
    await ipcRenderer.invoke(IPC.cameraStop);
  },
  registerCamera: async () => (await ipcRenderer.invoke(IPC.cameraRegister)) as CameraActionResult,
  onCameraEvent: (listener) => subscribe<CameraEvent>(IPC.cameraEvent, listener),

  updateState: async () => (await ipcRenderer.invoke(IPC.updatesState)) as UpdateState,
  updateSettings: async (settings: UpdateSettings) =>
    (await ipcRenderer.invoke(IPC.updatesSettings, settings)) as UpdateState,
  checkForUpdates: async () => (await ipcRenderer.invoke(IPC.updatesCheck)) as UpdateState,
  restartToUpdate: async () => (await ipcRenderer.invoke(IPC.updatesRestart)) as UpdateActionResult,
  onUpdateState: (listener) => subscribe<UpdateState>(IPC.updatesEvent, listener),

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
};

contextBridge.exposeInMainWorld("ghosthands", api);
