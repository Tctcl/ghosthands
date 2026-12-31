/** A small face over the browser APIs the extension uses. Tests fake this. */

export interface StorageArea {
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string[]): Promise<void>;
}

export interface TabInfo {
  readonly id: number;
  readonly windowId: number;
  readonly url?: string | undefined;
  readonly pendingUrl?: string | undefined;
  readonly title?: string | undefined;
  readonly active: boolean;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}

export interface WindowInfo {
  readonly id: number;
  readonly state?: string | undefined;
  readonly width: number;
  readonly height: number;
}

export interface TabQuery {
  readonly active?: boolean;
  readonly currentWindow?: boolean;
  readonly lastFocusedWindow?: boolean;
  readonly windowId?: number;
}

export interface TabCreateOptions {
  readonly url?: string;
  readonly active?: boolean;
  readonly windowId?: number;
}

export interface TabUpdateOptions {
  readonly active?: boolean;
  readonly url?: string;
}

export interface TabGroupOptions {
  readonly tabIds: number[];
  readonly groupId?: number;
  readonly createProperties?: { readonly windowId?: number };
}

export interface TabsApi {
  query(query: TabQuery): Promise<TabInfo[]>;
  get(tabId: number): Promise<TabInfo>;
  create(options: TabCreateOptions): Promise<TabInfo>;
  update(tabId: number, options: TabUpdateOptions): Promise<TabInfo>;
  remove(tabId: number): Promise<void>;
  goBack(tabId: number): Promise<void>;
  captureVisibleTab(windowId: number, options: { readonly format: "jpeg"; readonly quality: number }): Promise<string>;
  sendMessage(tabId: number, message: unknown, options?: { readonly frameId?: number }): Promise<unknown>;
  group?(options: TabGroupOptions): Promise<number>;
  ungroup?(tabIds: number | number[]): Promise<void>;
  /** Injected by the background entry; tests call controller methods directly. */
  onEvent?(kind: "activated" | "removed" | "updated" | "attached" | "detached", listener: (...args: never[]) => void): void;
}

export interface WindowsApi {
  get(windowId: number): Promise<WindowInfo>;
  update(windowId: number, options: { readonly focused?: boolean; readonly state?: "normal" }): Promise<WindowInfo>;
}

export interface TabGroupInfo {
  readonly id: number;
  readonly windowId: number;
  readonly title?: string | undefined;
}

export interface TabGroupsApi {
  query(query: { readonly title?: string; readonly windowId?: number }): Promise<TabGroupInfo[]>;
  update(groupId: number, options: { readonly title?: string; readonly color?: string }): Promise<unknown>;
}

export interface ActionApi {
  setBadgeText(options: { readonly tabId?: number; readonly text: string }): Promise<void>;
  setBadgeBackgroundColor(options: { readonly tabId?: number; readonly color: string }): Promise<void>;
  setBadgeTextColor?(options: { readonly tabId?: number; readonly color: string }): Promise<void>;
}

export interface ScriptTarget {
  readonly tabId: number;
  readonly allFrames?: boolean;
  readonly frameIds?: number[];
}

export interface ScriptInjection {
  readonly target: ScriptTarget;
  readonly files: string[];
  /** Without it the browser waits until the page and its slow ads are nearly loaded. */
  readonly injectImmediately?: boolean;
}

export interface ScriptingApi {
  executeScript(injection: ScriptInjection): Promise<unknown>;
}

export interface AlarmsApi {
  create(name: string, info: { readonly periodInMinutes?: number; readonly delayInMinutes?: number }): Promise<void> | void;
}

export interface DebuggerTarget {
  readonly tabId: number;
}

export interface DebuggerApi {
  attach(target: DebuggerTarget, version: string): Promise<void>;
  detach(target: DebuggerTarget): Promise<void>;
  sendCommand(
    target: DebuggerTarget,
    method: string,
    params?: Record<string, unknown>,
    sessionId?: string,
  ): Promise<unknown>;
}

export interface TimerApi {
  now(): number;
  setTimeout(callback: () => void, milliseconds: number): number;
  clearTimeout(handle: number): void;
  setInterval(callback: () => void, milliseconds: number): number;
  clearInterval(handle: number): void;
}

export interface BrowserApi {
  readonly storageLocal: StorageArea;
  readonly storageSession: StorageArea;
  readonly tabs: TabsApi;
  readonly windows: WindowsApi;
  readonly tabGroups?: TabGroupsApi;
  readonly action: ActionApi;
  readonly scripting: ScriptingApi;
  readonly alarms?: AlarmsApi;
  readonly debugger?: DebuggerApi;
  readonly timers: TimerApi;
}

export const realTimers: TimerApi = {
  now: () => Date.now(),
  setTimeout: (callback, milliseconds) => setTimeout(callback, milliseconds) as unknown as number,
  clearTimeout: (handle) => clearTimeout(handle as unknown as ReturnType<typeof setTimeout>),
  setInterval: (callback, milliseconds) => setInterval(callback, milliseconds) as unknown as number,
  clearInterval: (handle) => clearInterval(handle as unknown as ReturnType<typeof setInterval>),
};
