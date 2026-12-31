/** Minimal typings for the WebExtension API so the extension builds without extra packages. */

export interface RawEvent<Args extends unknown[]> {
  addListener(listener: (...args: Args) => void): void;
}

export interface RawStorageArea {
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string[]): Promise<void>;
  setAccessLevel?(options: unknown): Promise<void>;
}

export interface RawTab {
  readonly id?: number | undefined;
  readonly windowId?: number | undefined;
  readonly url?: string | undefined;
  readonly pendingUrl?: string | undefined;
  readonly title?: string | undefined;
  readonly active?: boolean | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly status?: string | undefined;
}

export interface RawWindow {
  readonly id?: number | undefined;
  readonly state?: string | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}

export interface RawSender {
  readonly url?: string | undefined;
  readonly tab?: RawTab | undefined;
  readonly frameId?: number | undefined;
}

export interface RawTabChangeInfo {
  readonly status?: string | undefined;
  readonly url?: string | undefined;
}

export interface RawTabGroup {
  readonly id: number;
  readonly windowId: number;
  readonly title?: string | undefined;
}

export interface RawDebuggee {
  readonly tabId?: number | undefined;
}

export interface RawAlarm {
  readonly name: string;
}

export interface RawExtensionApi {
  readonly runtime: {
    readonly id?: string;
    getURL(path: string): string;
    readonly onMessage: RawEvent<
      [unknown, RawSender, (response?: unknown) => void]
    >;
    readonly onInstalled: RawEvent<[]>;
    readonly onStartup: RawEvent<[]>;
    sendMessage(message: unknown): Promise<unknown>;
  };
  readonly storage: {
    readonly local: RawStorageArea;
    readonly session: RawStorageArea;
  };
  readonly tabs: {
    query(query: unknown): Promise<RawTab[]>;
    get(tabId: number): Promise<RawTab>;
    create(options: unknown): Promise<RawTab>;
    update(tabId: number, options: unknown): Promise<RawTab>;
    remove(tabId: number): Promise<void>;
    goBack(tabId: number): Promise<void>;
    captureVisibleTab(windowId: number, options: unknown): Promise<string>;
    sendMessage(tabId: number, message: unknown, options?: unknown): Promise<unknown>;
    group?(options: unknown): Promise<number>;
    ungroup?(tabIds: number | number[]): Promise<void>;
    readonly onActivated: RawEvent<[{ tabId: number }]>;
    readonly onRemoved: RawEvent<[number]>;
    readonly onUpdated: RawEvent<[number, RawTabChangeInfo, RawTab]>;
    readonly onAttached?: RawEvent<[number, { newWindowId: number; newPosition: number }]>;
    readonly onDetached?: RawEvent<[number, { oldWindowId: number; oldPosition: number }]>;
  };
  readonly windows: {
    get(windowId: number): Promise<RawWindow>;
    update(windowId: number, options: unknown): Promise<RawWindow>;
    readonly onFocusChanged: RawEvent<[number]>;
    readonly onBoundsChanged?: RawEvent<[{ windowId?: number }]>;
    readonly onRemoved?: RawEvent<[number]>;
  };
  readonly tabGroups?: {
    query(query: unknown): Promise<RawTabGroup[]>;
    update(groupId: number, options: unknown): Promise<unknown>;
  };
  readonly action: {
    setBadgeText(options: unknown): Promise<void>;
    setBadgeBackgroundColor(options: unknown): Promise<void>;
    setBadgeTextColor?(options: unknown): Promise<void>;
  };
  readonly scripting: {
    executeScript(injection: unknown): Promise<unknown>;
  };
  readonly alarms?: {
    create(name: string, info: unknown): Promise<void> | void;
    readonly onAlarm: RawEvent<[RawAlarm]>;
  };
  readonly debugger?: {
    attach(target: { tabId: number }, version: string): Promise<void>;
    detach(target: { tabId: number }): Promise<void>;
    sendCommand(target: { tabId: number; sessionId?: string }, method: string, params?: Record<string, unknown>): Promise<unknown>;
    readonly onEvent: RawEvent<[RawDebuggee & { readonly sessionId?: string }, string, unknown]>;
    readonly onDetach: RawEvent<[RawDebuggee, string]>;
  };
}

interface ExtensionGlobals {
  readonly chrome?: RawExtensionApi;
  readonly browser?: RawExtensionApi;
}

export function getRawExtension(): RawExtensionApi {
  const globals = globalThis as unknown as ExtensionGlobals;
  // A page can put an element with the id "browser" there, which a content script would find.
  const raw = [globals.browser, globals.chrome].find((api) => typeof api?.runtime?.id === "string");
  if (raw === undefined) throw new Error("Browser extension APIs are not available on this page.");
  return raw;
}
