import type { IpcMainEvent, IpcMainInvokeEvent } from "electron";
import { IPC } from "../../shared/api.js";
import {
  flowRunIdSchema,
  flowRunPictureRequestSchema,
  type FlowRunListResult,
  type FlowRunPictureResult,
  type FlowRunReadResult,
  type FlowRunRemoveResult,
} from "../../shared/flows/runs.js";

/** The part of ipcMain this file uses. Electron's ipcMain fits it. */
export interface FlowRunsIpcMain {
  handle(channel: string, listener: (event: IpcMainInvokeEvent, raw?: unknown) => unknown): unknown;
}

export interface FlowRunsStore {
  list(): FlowRunListResult;
  read(id: string): FlowRunReadResult;
  picture(id: string, name: string): FlowRunPictureResult;
  remove(id: string): FlowRunRemoveResult;
}

export interface FlowRunsIpcDeps {
  readonly ipcMain: FlowRunsIpcMain;
  readonly isTrusted: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean;
  readonly store: FlowRunsStore;
}

/** Registers the flow run channels. Every call is checked for trust, and every input is parsed. */
export function registerFlowRunsIpc(deps: FlowRunsIpcDeps): void {
  const { ipcMain, isTrusted, store } = deps;

  ipcMain.handle(IPC.flowRunsList, (event): FlowRunListResult => {
    if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
    return store.list();
  });

  ipcMain.handle(IPC.flowRunsRead, (event, raw: unknown): FlowRunReadResult => {
    if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
    const parsed = flowRunIdSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: "Not allowed." };
    return store.read(parsed.data);
  });

  ipcMain.handle(IPC.flowRunsPicture, (event, raw: unknown): FlowRunPictureResult => {
    if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
    const parsed = flowRunPictureRequestSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: "Not allowed." };
    return store.picture(parsed.data.id, parsed.data.name);
  });

  ipcMain.handle(IPC.flowRunsRemove, (event, raw: unknown): FlowRunRemoveResult => {
    if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
    const parsed = flowRunIdSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: "Not allowed." };
    return store.remove(parsed.data);
  });
}
