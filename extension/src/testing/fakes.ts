import {
  createCipheriv,
  createHmac,
  pbkdf2Sync,
  randomBytes,
  randomUUID,
} from "node:crypto";
import type {
  ActionApi,
  AlarmsApi,
  BrowserApi,
  DebuggerApi,
  DebuggerTarget,
  ScriptInjection,
  StorageArea,
  TabCreateOptions,
  TabGroupOptions,
  TabInfo,
  TabQuery,
  TabUpdateOptions,
  TabsApi,
  TabGroupsApi,
  TimerApi,
  WindowInfo,
  WindowsApi,
} from "../core/browser.js";
import { EXTENSION_VERSION, type ToExtension } from "../shared/protocol.js";
import type { Socket } from "../core/socket.js";

export class FakeStorage implements StorageArea {
  readonly data = new Map<string, unknown>();

  async get(keys: string[]): Promise<Record<string, unknown>> {
    const result: Record<string, unknown> = {};
    for (const key of keys) {
      if (this.data.has(key)) result[key] = this.data.get(key);
    }
    return JSON.parse(JSON.stringify(result)) as Record<string, unknown>;
  }

  async set(items: Record<string, unknown>): Promise<void> {
    for (const [key, value] of Object.entries(items)) {
      this.data.set(key, JSON.parse(JSON.stringify(value)) as unknown);
    }
  }

  async remove(keys: string[]): Promise<void> {
    for (const key of keys) this.data.delete(key);
  }
}

interface TimerTask {
  readonly id: number;
  at: number;
  readonly every: number | undefined;
  readonly callback: () => void;
}

export class FakeTimers implements TimerApi {
  private current = 0;
  private nextId = 1;
  private tasks: TimerTask[] = [];

  now(): number {
    return this.current;
  }

  setTimeout(callback: () => void, milliseconds: number): number {
    const id = this.nextId++;
    this.tasks.push({ id, at: this.current + Math.max(0, milliseconds), every: undefined, callback });
    return id;
  }

  clearTimeout(handle: number): void {
    this.tasks = this.tasks.filter((task) => task.id !== handle);
  }

  setInterval(callback: () => void, milliseconds: number): number {
    const id = this.nextId++;
    const every = Math.max(1, milliseconds);
    this.tasks.push({ id, at: this.current + every, every, callback });
    return id;
  }

  clearInterval(handle: number): void {
    this.tasks = this.tasks.filter((task) => task.id !== handle);
  }

  advance(milliseconds: number): void {
    const target = this.current + milliseconds;
    let guard = 0;
    while (guard++ < 10_000) {
      const due = this.tasks.filter((task) => task.at <= target).toSorted((left, right) => left.at - right.at)[0];
      if (due === undefined) break;
      this.current = due.at;
      if (due.every === undefined) this.tasks = this.tasks.filter((task) => task.id !== due.id);
      else due.at += due.every;
      due.callback();
    }
    this.current = target;
  }

  pendingDelays(): number[] {
    return this.tasks.map((task) => task.at - this.current).toSorted((left, right) => left - right);
  }
}

class TestSocket implements Socket {
  peer: TestSocket | undefined;
  closed = false;
  private closeFired = false;
  private readonly openListeners: (() => void)[] = [];
  private readonly messageListeners: ((text: string) => void)[] = [];
  private readonly closeListeners: (() => void)[] = [];
  private readonly errorListeners: (() => void)[] = [];

  send(text: string): void {
    if (this.closed) throw new Error("Socket is closed.");
    const peer = this.peer;
    if (peer === undefined) return;
    queueMicrotask(() => {
      peer.fireMessage(text);
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.peer !== undefined) this.peer.closed = true;
    const peer = this.peer;
    queueMicrotask(() => {
      this.fireClose();
      peer?.fireClose();
    });
  }

  onOpen(listener: () => void): void {
    this.openListeners.push(listener);
  }

  onMessage(listener: (text: string) => void): void {
    this.messageListeners.push(listener);
  }

  onClose(listener: () => void): void {
    this.closeListeners.push(listener);
  }

  onError(listener: () => void): void {
    this.errorListeners.push(listener);
  }

  open(): void {
    if (this.closed) return;
    for (const listener of this.openListeners) listener();
  }

  fireMessage(text: string): void {
    for (const listener of this.messageListeners) listener(text);
  }

  fireClose(): void {
    if (this.closeFired) return;
    this.closeFired = true;
    for (const listener of this.closeListeners) listener();
  }

  fireError(): void {
    for (const listener of this.errorListeners) listener();
  }
}

export interface SocketPair {
  readonly link: Socket;
  readonly app: Socket;
  readonly linkTest: TestSocket;
  readonly appTest: TestSocket;
  markOpen(): void;
}

export function socketPair(): SocketPair {
  const left = new TestSocket();
  const right = new TestSocket();
  left.peer = right;
  right.peer = left;
  return {
    link: left,
    app: right,
    linkTest: left,
    appTest: right,
    markOpen() {
      queueMicrotask(() => {
        left.open();
        right.open();
      });
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface FakeAppOptions {
  readonly code?: string;
  readonly secret?: string;
  readonly id?: string;
  readonly sendBadWelcomeProof?: boolean;
  /** Sent in the same moment as the welcome. */
  readonly afterWelcome?: ToExtension;
  readonly refusePair?: boolean;
}

export class FakeApp {
  readonly code: string;
  readonly secret: string;
  readonly id: string;
  readonly received: unknown[] = [];
  readonly refused: string[] = [];
  readonly options: FakeAppOptions;
  private socket: Socket | undefined;
  private appNonce: string | undefined;
  private openedCount = 0;

  constructor(options: FakeAppOptions = {}) {
    this.options = options;
    this.code = (options.code ?? "TEST-CODE").replaceAll("-", "");
    this.secret = options.secret ?? randomBytes(32).toString("hex");
    this.id = options.id ?? randomUUID();
  }

  get connectionCount(): number {
    return this.openedCount;
  }

  attach(socket: Socket): void {
    this.socket = socket;
    this.appNonce = undefined;
    socket.onOpen(() => {
      this.openedCount++;
      this.appNonce = randomBytes(32).toString("hex");
      socket.send(JSON.stringify({ kind: "hello", version: EXTENSION_VERSION, nonce: this.appNonce }));
    });
    socket.onMessage((text) => {
      this.handle(socket, text);
    });
  }

  send(message: ToExtension): void {
    if (this.socket === undefined) throw new Error("No socket.");
    this.socket.send(JSON.stringify(message));
  }

  sendRaw(text: string): void {
    if (this.socket === undefined) throw new Error("No socket.");
    this.socket.send(text);
  }

  close(): void {
    this.socket?.close();
  }

  private handle(socket: Socket, text: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }
    this.received.push(parsed);
    if (!isRecord(parsed)) return;
    const appNonce = this.appNonce;
    if (appNonce === undefined) return;
    if (parsed.kind === "prove") {
      const nonce = parsed.nonce;
      const proof = parsed.proof;
      if (typeof nonce !== "string" || typeof proof !== "string") return;
      const expected = createHmac("sha256", Buffer.from(this.secret, "hex")).update(`extension:${appNonce}:${nonce}`).digest("hex");
      if (proof !== expected || parsed.id !== this.id) {
        this.refused.push("prove");
        socket.send(JSON.stringify({ kind: "refused", message: "Wrong proof." }));
        socket.close();
        return;
      }
      const answer = createHmac("sha256", Buffer.from(this.secret, "hex")).update(`app:${nonce}:${appNonce}`).digest("hex");
      const sent = this.options.sendBadWelcomeProof === true ? "0".repeat(64) : answer;
      socket.send(JSON.stringify({ kind: "welcome", proof: sent }));
      if (this.options.afterWelcome !== undefined) socket.send(JSON.stringify(this.options.afterWelcome));
      return;
    }
    if (parsed.kind === "pair") {
      const nonce = parsed.nonce;
      const proof = parsed.proof;
      if (typeof nonce !== "string" || typeof proof !== "string") return;
      const salt = `${appNonce}${nonce}`;
      const pairKey = pbkdf2Sync(this.code, salt, 600_000, 32, "sha256");
      const expected = createHmac("sha256", pairKey).update(`extension:${appNonce}:${nonce}`).digest("hex");
      if (proof !== expected || this.options.refusePair === true) {
        this.refused.push("pair");
        socket.send(JSON.stringify({ kind: "refused", message: "That code isn't right." }));
        socket.close();
        return;
      }
      const wrapKey = pbkdf2Sync(this.code, `wrap:${salt}`, 600_000, 32, "sha256");
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", wrapKey, iv);
      const encrypted = Buffer.concat([cipher.update(Buffer.from(this.secret, "hex")), cipher.final(), cipher.getAuthTag()]);
      const answer = createHmac("sha256", pairKey).update(`app:${nonce}:${appNonce}`).digest("hex");
      const sent = this.options.sendBadWelcomeProof === true ? "0".repeat(64) : answer;
      socket.send(
        JSON.stringify({
          kind: "welcome",
          proof: sent,
          paired: { id: this.id, iv: iv.toString("hex"), secret: encrypted.toString("hex") },
        }),
      );
    }
  }
}

export interface FakeTab {
  id: number;
  windowId: number;
  url: string;
  title: string;
  active: boolean;
  width: number;
  height: number;
}

export interface FakeWindow {
  id: number;
  state: string;
  width: number;
  height: number;
}

export interface SentTabMessage {
  readonly tabId: number;
  readonly message: unknown;
  readonly options: { readonly frameId?: number } | undefined;
}

export interface ScriptCall {
  readonly injection: ScriptInjection;
}

export interface DebuggerCommands {
  attach: DebuggerTarget[];
  detach: DebuggerTarget[];
  commands: { target: DebuggerTarget; method: string; params: Record<string, unknown> | undefined; sessionId: string | undefined }[];
}

export interface FakeBrowserOptions {
  readonly withDebugger?: boolean | undefined;
  readonly withTabGroups?: boolean | undefined;
  readonly timers?: FakeTimers | undefined;
}

export class FakeBrowser {
  readonly local = new FakeStorage();
  readonly session = new FakeStorage();
  readonly timers: FakeTimers;
  readonly tabsMap = new Map<number, FakeTab>();
  readonly windowsMap = new Map<number, FakeWindow>();
  readonly groups = new Map<number, { id: number; windowId: number; title: string; color?: string }>();
  readonly tabGroups = new Map<number, number>();
  readonly badges = new Map<number, string>();
  readonly badgeColors = new Map<number, string>();
  readonly sentTabMessages: SentTabMessage[] = [];
  readonly scriptCalls: ScriptCall[] = [];
  readonly debuggerCalls: DebuggerCommands = { attach: [], detach: [], commands: [] };
  readonly attachedTabs = new Set<number>();
  readonly alarmCreates: { name: string; info: { periodInMinutes?: number; delayInMinutes?: number } }[] = [];
  readonly api: BrowserApi;

  onSendMessage: ((tabId: number, message: unknown, options: { readonly frameId?: number } | undefined) => unknown) | undefined;
  onExecuteScript: ((injection: ScriptInjection) => unknown) | undefined;
  onSendCommand:
    | ((
        target: DebuggerTarget,
        method: string,
        params: Record<string, unknown> | undefined,
        sessionId: string | undefined,
      ) => unknown)
    | undefined;
  attachError: Error | undefined;

  private nextTabId = 1;
  private nextGroupId = 1;

  constructor(options: FakeBrowserOptions = {}) {
    this.timers = options.timers ?? new FakeTimers();
    this.addWindow(1);
    const withDebugger = options.withDebugger !== false;
    const withTabGroups = options.withTabGroups !== false;

    const tabs: TabsApi = {
      query: async (query: TabQuery) => this.queryTabs(query),
      get: async (tabId) => this.getTab(tabId),
      create: async (createOptions: TabCreateOptions) => this.createTab(createOptions),
      update: async (tabId, updateOptions: TabUpdateOptions) => this.updateTab(tabId, updateOptions),
      remove: async (tabId) => this.removeTab(tabId),
      goBack: async () => undefined,
      captureVisibleTab: async () => "data:image/jpeg;base64,AAAA",
      sendMessage: async (tabId, message, sendOptions) => {
        if (!this.tabsMap.has(tabId)) throw new Error("No tab with id " + tabId);
        this.sentTabMessages.push({ tabId, message, options: sendOptions });
        if (this.onSendMessage !== undefined) return this.onSendMessage(tabId, message, sendOptions);
        return { ok: true };
      },
      ...(withTabGroups
        ? {
            group: async (groupOptions: TabGroupOptions) => this.groupTabs(groupOptions),
            ungroup: async (tabIds: number | number[]) => this.ungroupTabs(tabIds),
          }
        : {}),
    };

    const windows: WindowsApi = {
      get: async (windowId) => this.getWindow(windowId),
      update: async (windowId, updateOptions) => this.updateWindow(windowId, updateOptions),
    };

    const groups: TabGroupsApi | undefined = withTabGroups
      ? {
          query: async (query) => {
            const list = [...this.groups.values()].filter((group) => {
              if (query.title !== undefined && group.title !== query.title) return false;
              if (query.windowId !== undefined && group.windowId !== query.windowId) return false;
              return true;
            });
            return list.map((group) => ({
              id: group.id,
              windowId: group.windowId,
              ...(group.title === "" ? {} : { title: group.title }),
            }));
          },
          update: async (groupId, updateOptions) => {
            const group = this.groups.get(groupId);
            if (group === undefined) throw new Error("No group with id " + groupId);
            if (updateOptions.title !== undefined) group.title = updateOptions.title;
            if (updateOptions.color !== undefined) group.color = updateOptions.color;
            return { ...group };
          },
        }
      : undefined;

    const action: ActionApi = {
      setBadgeText: async (details) => {
        if (details.tabId === undefined) return;
        if (details.text === "") this.badges.delete(details.tabId);
        else this.badges.set(details.tabId, details.text);
      },
      setBadgeBackgroundColor: async (details) => {
        if (details.tabId !== undefined) this.badgeColors.set(details.tabId, details.color);
      },
      setBadgeTextColor: async (details) => {
        if (details.tabId !== undefined && details.color !== undefined) this.badgeColors.set(details.tabId, details.color);
      },
    };

    const alarms: AlarmsApi = {
      create: (name, info) => {
        this.alarmCreates.push({ name, info });
      },
    };

    let debuggerApi: DebuggerApi | undefined;
    if (withDebugger) {
      debuggerApi = {
        attach: async (target) => {
          this.debuggerCalls.attach.push(target);
          if (this.attachError !== undefined) throw this.attachError;
          this.attachedTabs.add(target.tabId);
        },
        detach: async (target) => {
          this.debuggerCalls.detach.push(target);
          this.attachedTabs.delete(target.tabId);
        },
        sendCommand: async (target, method, params, sessionId) => {
          this.debuggerCalls.commands.push({
            target,
            method,
            params: params === undefined ? undefined : { ...params },
            sessionId,
          });
          if (this.onSendCommand !== undefined) return this.onSendCommand(target, method, params, sessionId);
          return { ok: true };
        },
      };
    }

    this.api = {
      storageLocal: this.local,
      storageSession: this.session,
      tabs,
      windows,
      ...(groups === undefined ? {} : { tabGroups: groups }),
      action,
      scripting: {
        executeScript: async (injection) => {
          this.scriptCalls.push({ injection });
          if (this.onExecuteScript !== undefined) return this.onExecuteScript(injection);
          return [];
        },
      },
      alarms,
      ...(debuggerApi === undefined ? {} : { debugger: debuggerApi }),
      timers: this.timers,
    };
  }

  addWindow(id: number, state = "normal", width = 1000, height = 800): FakeWindow {
    const window: FakeWindow = { id, state, width, height };
    this.windowsMap.set(id, window);
    return window;
  }

  addTab(options: Partial<FakeTab> = {}): number {
    const id = options.id ?? this.nextTabId++;
    this.nextTabId = Math.max(this.nextTabId, id + 1);
    const windowId = options.windowId ?? 1;
    if (!this.windowsMap.has(windowId)) this.addWindow(windowId);
    const active = options.active ?? true;
    if (active) this.deactivateOthers(windowId, id);
    const tab: FakeTab = {
      id,
      windowId,
      url: options.url ?? "https://shop.example/cart",
      title: options.title ?? "Cart",
      active,
      width: options.width ?? 800,
      height: options.height ?? 600,
    };
    this.tabsMap.set(id, tab);
    return id;
  }

  removeTabDirectly(tabId: number): void {
    this.tabsMap.delete(tabId);
    this.tabGroups.delete(tabId);
  }

  setActive(tabId: number): void {
    const tab = this.tabsMap.get(tabId);
    if (tab === undefined) throw new Error("No tab with id " + tabId);
    this.deactivateOthers(tab.windowId, tabId);
    tab.active = true;
  }

  minimize(windowId: number): void {
    const window = this.windowsMap.get(windowId);
    if (window !== undefined) window.state = "minimized";
  }

  restore(windowId: number): void {
    const window = this.windowsMap.get(windowId);
    if (window !== undefined) window.state = "normal";
  }

  setTabSize(tabId: number, width: number, height: number): void {
    const tab = this.tabsMap.get(tabId);
    if (tab !== undefined) {
      tab.width = width;
      tab.height = height;
    }
  }

  private deactivateOthers(windowId: number, keepId: number): void {
    for (const tab of this.tabsMap.values()) {
      if (tab.windowId === windowId && tab.id !== keepId) tab.active = false;
    }
  }

  private queryTabs(query: TabQuery): TabInfo[] {
    const list: TabInfo[] = [];
    for (const tab of this.tabsMap.values()) {
      if (query.active === true && !tab.active) continue;
      if (query.windowId !== undefined && tab.windowId !== query.windowId) continue;
      list.push({ ...tab });
    }
    if (query.active === true && list.length > 1) {
      const chosen = list.filter((tab) => tab.active).toSorted((left, right) => left.id - right.id)[0];
      return chosen === undefined ? [] : [chosen];
    }
    return list;
  }

  private getTab(tabId: number): TabInfo {
    const tab = this.tabsMap.get(tabId);
    if (tab === undefined) throw new Error("No tab with id " + tabId);
    return { ...tab };
  }

  private createTab(options: TabCreateOptions): TabInfo {
    const windowId = options.windowId ?? 1;
    if (!this.windowsMap.has(windowId)) this.addWindow(windowId);
    const id = this.nextTabId++;
    const active = options.active ?? true;
    if (active) this.deactivateOthers(windowId, id);
    const tab: FakeTab = {
      id,
      windowId,
      url: options.url ?? "about:blank",
      title: "",
      active,
      width: 800,
      height: 600,
    };
    this.tabsMap.set(id, tab);
    return { ...tab };
  }

  private updateTab(tabId: number, options: TabUpdateOptions): TabInfo {
    const tab = this.tabsMap.get(tabId);
    if (tab === undefined) throw new Error("No tab with id " + tabId);
    if (options.active === true) {
      this.deactivateOthers(tab.windowId, tabId);
      tab.active = true;
    }
    if (options.url !== undefined) tab.url = options.url;
    return { ...tab };
  }

  private removeTab(tabId: number): void {
    this.tabsMap.delete(tabId);
    this.tabGroups.delete(tabId);
  }

  private getWindow(windowId: number): WindowInfo {
    const window = this.windowsMap.get(windowId);
    if (window === undefined) throw new Error("No window with id " + windowId);
    return { ...window };
  }

  private updateWindow(windowId: number, options: { readonly focused?: boolean; readonly state?: "normal" }): WindowInfo {
    const window = this.windowsMap.get(windowId);
    if (window === undefined) throw new Error("No window with id " + windowId);
    if (options.state !== undefined) window.state = options.state;
    return { ...window };
  }

  private groupTabs(options: TabGroupOptions): number {
    let groupId = options.groupId;
    if (groupId === undefined) {
      groupId = this.nextGroupId++;
      const windowId = options.createProperties?.windowId ?? 1;
      this.groups.set(groupId, { id: groupId, windowId, title: "" });
    }
    for (const tabId of options.tabIds) this.tabGroups.set(tabId, groupId);
    return groupId;
  }

  private ungroupTabs(tabIds: number | number[]): void {
    const list = Array.isArray(tabIds) ? tabIds : [tabIds];
    for (const tabId of list) this.tabGroups.delete(tabId);
    for (const groupId of Array.from(this.groups.keys())) {
      if (!Array.from(this.tabGroups.values()).includes(groupId)) this.groups.delete(groupId);
    }
  }
}

export async function settle(rounds = 8): Promise<void> {
  for (let index = 0; index < rounds; index++) await new Promise<void>((resolve) => setImmediate(resolve));
}

export async function waitFor(predicate: () => boolean, timeoutMs = 4_000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error("Timed out waiting for condition.");
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
}
