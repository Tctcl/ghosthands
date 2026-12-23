import type { IpcMainEvent, IpcMainInvokeEvent } from "electron";
import { IPC } from "../../shared/api.js";
import {
  usageSettingsSchema,
  usageUiEventSchema,
  type UsageDeleteResult,
  type UsageSharingState,
} from "../../shared/usage/index.js";
import type { UsageService } from "./service.js";

/** The part of ipcMain this file uses. Electron's ipcMain fits it. */
export interface UsageIpcMain {
  handle(channel: string, listener: (event: IpcMainInvokeEvent, raw?: unknown) => unknown): unknown;
  on(channel: string, listener: (event: IpcMainEvent, raw?: unknown) => void): unknown;
}

export interface UsageIpcDeps {
  readonly ipcMain: UsageIpcMain;
  readonly isTrusted: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean;
  readonly service: UsageService;
}

/** Registers the five usage channels. Every call is checked for trust, and every input is parsed. */
export function registerUsageIpc(deps: UsageIpcDeps): void {
  const { ipcMain, isTrusted, service } = deps;

  ipcMain.handle(IPC.usageState, (): UsageSharingState => service.state());

  ipcMain.handle(IPC.usageSettings, (event, raw): UsageSharingState => {
    if (!isTrusted(event)) return service.state();
    const parsed = usageSettingsSchema.safeParse(raw);
    return parsed.success ? service.setSettings(parsed.data) : service.state();
  });

  ipcMain.handle(IPC.usagePreview, (event): string => {
    if (!isTrusted(event)) return "Nothing is sent.";
    return service.preview();
  });

  ipcMain.handle(IPC.usageDelete, async (event): Promise<UsageDeleteResult> => {
    if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
    return service.deleteShared();
  });

  ipcMain.on(IPC.usageEvent, (event, raw) => {
    if (!isTrusted(event)) return;
    const parsed = usageUiEventSchema.safeParse(raw);
    if (parsed.success) service.uiEvent(parsed.data);
  });
}
