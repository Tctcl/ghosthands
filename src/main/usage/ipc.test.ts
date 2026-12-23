import type { IpcMainEvent, IpcMainInvokeEvent } from "electron";
import { describe, expect, it } from "vitest";
import { switchesForLevel, type UsageSettings } from "../../shared/usage/index.js";
import { registerUsageIpc, type UsageIpcMain } from "./ipc.js";
import { UsageService } from "./service.js";
import { memoryFile, recordingFetch, runCode, START_MS } from "./test-support.js";

type Handler = (event: IpcMainInvokeEvent, raw?: unknown) => unknown;
type Listener = (event: IpcMainEvent, raw?: unknown) => void;

function fakeIpc() {
  const handlers = new Map<string, Handler>();
  const listeners = new Map<string, Listener>();
  const ipcMain: UsageIpcMain = {
    handle: (channel, listener) => {
      handlers.set(channel, listener);
      return undefined;
    },
    on: (channel, listener) => {
      listeners.set(channel, listener);
      return undefined;
    },
  };
  return { ipcMain, handlers, listeners };
}

/** A sender from a window page or from anywhere else. The test only passes the value through. */
const trustedEvent = { trusted: true } as unknown as IpcMainInvokeEvent;
const untrustedEvent = { trusted: false } as unknown as IpcMainInvokeEvent;
const trustedSend = { trusted: true } as unknown as IpcMainEvent;
const untrustedSend = { trusted: false } as unknown as IpcMainEvent;

function setup(initial?: UsageSettings) {
  const fetch = recordingFetch();
  const files = {
    settings: memoryFile(initial === undefined ? undefined : JSON.stringify(initial)),
    runCodes: memoryFile(),
    pending: memoryFile(),
    dates: memoryFile(),
  };
  const service = new UsageService({
    endpoint: "http://127.0.0.1:9",
    files,
    fetch: fetch.fetch,
    now: () => START_MS,
    randomRun: () => runCode(1),
    appStartedAt: START_MS,
    environment: () => ({ appVersion: "0.1.0-alpha.2", os: "linux", language: "en", installType: "dev" }),
    adbSourceLabel: () => "PATH",
    androidVersion: async () => undefined,
    crashedLastTime: false,
    sleep: () => new Promise<void>(() => undefined),
    log: () => undefined,
  });
  const ipc = fakeIpc();
  registerUsageIpc({ ipcMain: ipc.ipcMain, isTrusted: (event) => event === trustedEvent || event === trustedSend, service });
  const invoke = (channel: string, raw?: unknown, event: IpcMainInvokeEvent = trustedEvent) => {
    const handler = ipc.handlers.get(channel);
    if (handler === undefined) throw new Error(`no handler for ${channel}`);
    return handler(event, raw);
  };
  const send = (channel: string, raw: unknown, event: IpcMainEvent = trustedSend) => {
    const listener = ipc.listeners.get(channel);
    if (listener === undefined) throw new Error(`no listener for ${channel}`);
    listener(event, raw);
  };
  return { service, files, fetch, invoke, send };
}

const answer: UsageSettings = { answered: true, categories: switchesForLevel("all"), interval: "5min" };

describe("usage IPC", () => {
  it("saves a valid settings answer from a trusted page only", () => {
    const { invoke, files } = setup();
    const refused = invoke("usage:settings", answer, untrustedEvent) as { settings: UsageSettings };
    expect(refused.settings.answered).toBe(false);
    expect(files.settings.writes).toEqual([]);
    const saved = invoke("usage:settings", answer) as { settings: UsageSettings };
    expect(saved.settings).toEqual(answer);
    expect(files.settings.writes).toHaveLength(1);
  });

  it("ignores settings with extra fields", () => {
    const { invoke, files } = setup();
    const result = invoke("usage:settings", { ...answer, name: "Anna" }) as { settings: UsageSettings };
    expect(result.settings.answered).toBe(false);
    expect(files.settings.writes).toEqual([]);
  });

  it("records a window event only from a trusted page and only when it is valid", async () => {
    const { send, invoke, fetch, service } = setup(answer);
    await service.start();
    send("usage:event", { kind: "button", control: "Call Anna" });
    send("usage:event", { kind: "page_opened", page: "device" }, untrustedSend);
    send("usage:event", { kind: "page_opened", page: "device" });
    await service.tick();
    const body = JSON.parse(fetch.posts[0]?.body ?? "null") as { timeline?: unknown[] };
    expect(body.timeline).toHaveLength(1);
    expect(invoke("usage:preview")).toBeDefined();
  });

  it("says nothing is sent when sharing is off, and refuses deletion from other pages", async () => {
    const { invoke, service } = setup();
    await service.start();
    expect(invoke("usage:preview")).toBe("Nothing is sent.");
    expect(await invoke("usage:delete", undefined, untrustedEvent)).toEqual({ ok: false, error: "Not allowed." });
  });
});
