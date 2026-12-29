import type { IpcMainEvent, IpcMainInvokeEvent } from "electron";
import { describe, expect, it } from "vitest";
import type {
  FlowRunListResult,
  FlowRunPictureResult,
  FlowRunReadResult,
  FlowRunRemoveResult,
} from "../../shared/flows/runs.js";
import { registerFlowRunsIpc, type FlowRunsIpcMain, type FlowRunsStore } from "./run-ipc.js";

type Handler = (event: IpcMainInvokeEvent, raw?: unknown) => unknown;

function fakeIpc() {
  const handlers = new Map<string, Handler>();
  const ipcMain: FlowRunsIpcMain = {
    handle: (channel, listener) => {
      handlers.set(channel, listener);
      return undefined;
    },
  };
  return { ipcMain, handlers };
}

const trustedEvent = { trusted: true } as unknown as IpcMainInvokeEvent;
const untrustedEvent = { trusted: false } as unknown as IpcMainInvokeEvent;

function setup() {
  const calls: string[] = [];
  const store: FlowRunsStore = {
    list: (): FlowRunListResult => {
      calls.push("list");
      return { ok: true, runs: [] };
    },
    read: (id): FlowRunReadResult => {
      calls.push(`read:${id}`);
      return { ok: false, error: "missing" };
    },
    picture: (id, name): FlowRunPictureResult => {
      calls.push(`picture:${id}:${name}`);
      return { ok: true, bytes: new Uint8Array([1]), mimeType: "image/jpeg" };
    },
    remove: (id): FlowRunRemoveResult => {
      calls.push(`remove:${id}`);
      return { ok: true };
    },
  };
  const ipc = fakeIpc();
  registerFlowRunsIpc({
    ipcMain: ipc.ipcMain,
    isTrusted: (event: IpcMainEvent | IpcMainInvokeEvent) => event === trustedEvent || event === (trustedEvent as unknown as IpcMainEvent),
    store,
  });
  const invoke = (channel: string, raw?: unknown, event: IpcMainInvokeEvent = trustedEvent) => {
    const handler = ipc.handlers.get(channel);
    if (handler === undefined) throw new Error(`no handler for ${channel}`);
    return handler(event, raw);
  };
  return { calls, invoke };
}

describe("flow runs IPC", () => {
  it("handles all four channels only from a trusted page", () => {
    const { calls, invoke } = setup();
    expect(invoke("flow-runs:list")).toEqual({ ok: true, runs: [] });
    expect(invoke("flow-runs:list", undefined, untrustedEvent)).toEqual({ ok: false, error: "Not allowed." });
    expect(invoke("flow-runs:read", "run-1")).toEqual({ ok: false, error: "missing" });
    expect(invoke("flow-runs:read", "run-1", untrustedEvent)).toEqual({ ok: false, error: "Not allowed." });
    expect(invoke("flow-runs:picture", { id: "run-1", name: "01.jpg" })).toEqual({
      ok: true,
      bytes: new Uint8Array([1]),
      mimeType: "image/jpeg",
    });
    expect(invoke("flow-runs:remove", "run-1")).toEqual({ ok: true });
    expect(calls).toEqual(["list", "read:run-1", "picture:run-1:01.jpg", "remove:run-1"]);
  });

  it("validates ids, picture names and extra fields before calling the store", () => {
    const { calls, invoke } = setup();
    expect(invoke("flow-runs:read", "../evil")).toEqual({ ok: false, error: "Not allowed." });
    expect(invoke("flow-runs:read", 7)).toEqual({ ok: false, error: "Not allowed." });
    expect(invoke("flow-runs:picture", { id: "run-1", name: "../01.jpg" })).toEqual({ ok: false, error: "Not allowed." });
    expect(invoke("flow-runs:picture", { id: "run-1", name: "01.jpg", extra: true })).toEqual({
      ok: false,
      error: "Not allowed.",
    });
    expect(invoke("flow-runs:picture", "run-1")).toEqual({ ok: false, error: "Not allowed." });
    expect(invoke("flow-runs:remove", "Bad_Id")).toEqual({ ok: false, error: "Not allowed." });
    expect(calls).toEqual([]);
  });
});
