import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { IPC, type DeviceListResult, type GhosthandsApi } from "../shared/api.js";
import type { ScreenEvent } from "../shared/screen.js";

const api: GhosthandsApi = {
  listDevices: async () => (await ipcRenderer.invoke(IPC.listDevices)) as DeviceListResult,
  startScreen: async (serial) => {
    await ipcRenderer.invoke(IPC.startScreen, serial);
  },
  stopScreen: async (serial) => {
    await ipcRenderer.invoke(IPC.stopScreen, serial);
  },
  sendInput: (serial, input) => ipcRenderer.send(IPC.screenInput, serial, input),
  onScreenEvent: (listener) => {
    const handler = (_event: IpcRendererEvent, screenEvent: ScreenEvent) => listener(screenEvent);
    ipcRenderer.on(IPC.screenEvent, handler);
    return () => {
      ipcRenderer.off(IPC.screenEvent, handler);
    };
  },
};

contextBridge.exposeInMainWorld("ghosthands", api);
