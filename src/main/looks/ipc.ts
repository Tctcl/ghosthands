import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { z } from "zod";
import { IPC } from "../../shared/api.js";
import { isReady, type Device } from "../../shared/devices.js";
import { logError } from "../diagnostics/app-log.js";
import {
  deviceLookSchema,
  hardwareIdSchema,
  type DeviceLookEntry,
  type LooksResult,
} from "../../shared/looks.js";
import { listDevices, type AdbRunner } from "../adb.js";
import type { HardwareIdentityResolver } from "./identity.js";
import type { LookStore } from "./store.js";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (issue === undefined) return "Not allowed.";
  const path = issue.path.map(String).join(".");
  return path === "" ? issue.message : `${path}: ${issue.message}`;
}

export interface LooksIpcOptions {
  readonly store: LookStore;
  readonly resolver: HardwareIdentityResolver;
  readonly runAdb: AdbRunner;
  readonly isTrusted: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean;
}

function sortEntries(entries: readonly DeviceLookEntry[]): DeviceLookEntry[] {
  return entries.toSorted((a, b) => {
    if (a.connected !== b.connected) return a.connected ? -1 : 1;
    const seen = b.lastSeen.localeCompare(a.lastSeen);
    if (seen !== 0) return seen;
    return a.nickname.localeCompare(b.nickname);
  });
}

function snapshot(store: LookStore, connectedSerials: ReadonlySet<string>): DeviceLookEntry[] {
  const entries = store.list().map((record) => ({
    ...record,
    serials: [...record.serials],
    connected: record.serials.some((serial) => connectedSerials.has(serial)),
  }));
  return sortEntries(entries);
}

/** Registers the looks:list, looks:set and looks:forget IPC handlers. */
export function registerLooksIpc(options: LooksIpcOptions): void {
  const { store, resolver, runAdb, isTrusted } = options;
  let connectedSerials: ReadonlySet<string> = new Set();

  const refreshConnections = async (): Promise<void> => {
    let devices: Device[];
    try {
      devices = await listDevices(runAdb);
    } catch (error) {
      resolver.pruneAndroid([]);
      connectedSerials = new Set();
      logError("adb", "Could not list devices for looks:", error);
      return;
    }
    resolver.pruneAndroid(devices.map((device) => device.serial));
    const ready = devices.filter(isReady);
    await Promise.all(
      ready.map(async (device) => {
        const hardwareId = await resolver.resolveAndroid(device.serial);
        store.rememberConnection({
          hardwareId,
          serial: device.serial,
          kind: "android",
          ...(device.model === undefined ? {} : { model: device.model }),
        });
      }),
    );
    connectedSerials = new Set(ready.map((device) => device.serial));
  };

  ipcMain.handle(IPC.looksList, async (event): Promise<LooksResult> => {
    if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
    await refreshConnections();
    try {
      return { ok: true, devices: snapshot(store, connectedSerials) };
    } catch (error) {
      return { ok: false, error: `Could not read device looks: ${errorText(error)}` };
    }
  });

  ipcMain.handle(IPC.looksSet, (event, raw: unknown): LooksResult => {
    if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
    const parsed = deviceLookSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
    try {
      store.set(parsed.data);
      return { ok: true, devices: snapshot(store, connectedSerials) };
    } catch (error) {
      return { ok: false, error: `Could not save the device look: ${errorText(error)}` };
    }
  });

  ipcMain.handle(IPC.looksForget, (event, raw: unknown): LooksResult => {
    if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
    const parsed = hardwareIdSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
    try {
      store.forget(parsed.data);
      return { ok: true, devices: snapshot(store, connectedSerials) };
    } catch (error) {
      return { ok: false, error: `Could not forget the device look: ${errorText(error)}` };
    }
  });
}
