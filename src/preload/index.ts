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
  Macro,
  MacroDeleteResult,
  MacroResult,
  MacroRunOutcome,
  MacroTarget,
} from "../shared/macros.js";
import type { ScreenEvent } from "../shared/screen.js";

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
  startScreen: async (serial) => {
    await ipcRenderer.invoke(IPC.startScreen, serial);
  },
  stopScreen: async (serial) => {
    await ipcRenderer.invoke(IPC.stopScreen, serial);
  },
  sendInput: (serial, input) => ipcRenderer.send(IPC.screenInput, serial, input),
  onScreenEvent: (listener) => subscribe<ScreenEvent>(IPC.screenEvent, listener),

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
  runMacro: async (serial, macroId) => (await ipcRenderer.invoke(IPC.macrosRun, serial, macroId)) as MacroRunOutcome,
  macroTargetAt: async (serial, point) =>
    (await ipcRenderer.invoke(IPC.macrosTargetAt, serial, point)) as MacroTarget | undefined,
};

contextBridge.exposeInMainWorld("ghosthands", api);
