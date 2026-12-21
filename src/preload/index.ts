import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { AgentsEvent, AgentsState } from "../shared/agents.js";
import {
  IPC,
  type AdbDownloadResult,
  type AdbSetupInfo,
  type ClientInfo,
  type ConfigureClientResult,
  type DeviceListResult,
  type GhosthandsApi,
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
  MacroResult,
  MacroRunOutcome,
  MacroTarget,
} from "../shared/macros.js";
import type { ScreenEvent, ScreenQuality } from "../shared/screen.js";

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
  onScreenEvent: (listener) => subscribe<ScreenEvent>(IPC.screenEvent, listener),
  closeRoom: async (roomId) => {
    await ipcRenderer.invoke(IPC.roomsClose, roomId);
  },

  agentsState: async () => (await ipcRenderer.invoke(IPC.agentsState)) as AgentsState,
  agentsToken: async () => (await ipcRenderer.invoke(IPC.agentsToken)) as string | undefined,
  regenerateToken: async () => {
    await ipcRenderer.invoke(IPC.regenerateToken);
  },
  setPaused: async (paused) => {
    await ipcRenderer.invoke(IPC.setPaused, paused);
  },
  answerPermission: (id, allow) => ipcRenderer.send(IPC.answerPermission, id, allow),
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
};

contextBridge.exposeInMainWorld("ghosthands", api);
