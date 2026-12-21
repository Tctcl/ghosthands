import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { AgentsEvent, AgentsState, NamedToken, NamedTokenResult, PermissionAnswer } from "../shared/agents.js";
import type { ControlSetRequest, ControlState } from "../shared/control.js";
import {
  IPC,
  type AdbDownloadResult,
  type AdbSetupInfo,
  type ClientInfo,
  type ConfigureClientResult,
  type DeviceListResult,
  type GhosthandsApi,
  type PopoutStageRequest,
  type PopoutStageResult,
} from "../shared/api.js";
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
  setStageFullscreen: async (fullscreen: boolean) => {
    await ipcRenderer.invoke(IPC.stageFullscreen, fullscreen);
  },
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
  onAgentsEvent: (listener) => subscribe<AgentsEvent>(IPC.agentsEvent, listener),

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
  onCameraEvent: (listener) => subscribe<CameraEvent>(IPC.cameraEvent, listener),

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
