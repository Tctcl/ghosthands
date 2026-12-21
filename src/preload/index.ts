import { contextBridge, ipcRenderer } from "electron";
import { IPC, type DeviceListResult, type GhosthandsApi } from "../shared/api.js";

const api: GhosthandsApi = {
  listDevices: async () => (await ipcRenderer.invoke(IPC.listDevices)) as DeviceListResult,
};

contextBridge.exposeInMainWorld("ghosthands", api);
