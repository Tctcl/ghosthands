import type {
  ActionApi,
  BrowserApi,
  DebuggerApi,
  StorageArea,
  TabGroupOptions,
  TabInfo,
  TabsApi,
  TabGroupsApi,
  WindowInfo,
  WindowsApi,
} from "../core/browser.js";
import { realTimers } from "../core/browser.js";
import { Controller, KEEPALIVE_ALARM, type PopupMessage, type PopupState } from "../core/controller.js";
import { browserKindFromUserAgent } from "../core/crypto.js";
import { webSocketFactory } from "../core/socket.js";
import { getRawExtension, type RawExtensionApi, type RawStorageArea, type RawTab, type RawWindow } from "../web-ext.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function storageArea(area: RawStorageArea): StorageArea {
  return {
    get: (keys) => area.get(keys),
    set: (items) => area.set(items),
    remove: (keys) => area.remove(keys),
  };
}

function toTabInfo(tab: RawTab): TabInfo {
  const id = tab.id;
  if (typeof id !== "number") throw new Error("The browser didn't give the tab an id.");
  const windowId = tab.windowId ?? 0;
  return {
    id,
    windowId,
    active: tab.active === true,
    ...(tab.url === undefined ? {} : { url: tab.url }),
    ...(tab.pendingUrl === undefined ? {} : { pendingUrl: tab.pendingUrl }),
    ...(tab.title === undefined ? {} : { title: tab.title }),
    ...(tab.width === undefined ? {} : { width: tab.width }),
    ...(tab.height === undefined ? {} : { height: tab.height }),
  };
}

function toWindowInfo(window: RawWindow): WindowInfo {
  return {
    id: window.id ?? 0,
    ...(window.state === undefined ? {} : { state: window.state }),
    width: window.width ?? 0,
    height: window.height ?? 0,
  };
}

function createApi(raw: RawExtensionApi): BrowserApi {
  const tabsBase: TabsApi = {
    query: async (query) => (await raw.tabs.query(query)).map(toTabInfo),
    get: async (tabId) => toTabInfo(await raw.tabs.get(tabId)),
    create: async (options) => toTabInfo(await raw.tabs.create(options)),
    update: async (tabId, options) => toTabInfo(await raw.tabs.update(tabId, options)),
    remove: (tabId) => raw.tabs.remove(tabId),
    goBack: (tabId) => raw.tabs.goBack(tabId),
    captureVisibleTab: (windowId, options) => raw.tabs.captureVisibleTab(windowId, options),
    sendMessage: (tabId, message, options) =>
      options === undefined ? raw.tabs.sendMessage(tabId, message) : raw.tabs.sendMessage(tabId, message, { frameId: options.frameId }),
  };
  if (raw.tabs.group !== undefined) {
    const group = raw.tabs.group;
    Object.assign(tabsBase, {
      group: (options: TabGroupOptions) => {
        const { tabIds, groupId, createProperties } = options;
        const request: Record<string, unknown> = { tabIds };
        if (groupId !== undefined) request.groupId = groupId;
        if (createProperties !== undefined) request.createProperties = createProperties;
        return group(request);
      },
    });
  }
  if (raw.tabs.ungroup !== undefined) {
    const ungroup = raw.tabs.ungroup;
    Object.assign(tabsBase, { ungroup: (tabIds: number | number[]) => ungroup(tabIds) });
  }
  const tabs = tabsBase;

  const windows: WindowsApi = {
    get: async (windowId) => toWindowInfo(await raw.windows.get(windowId)),
    update: async (windowId, options) => toWindowInfo(await raw.windows.update(windowId, options)),
  };

  let tabGroups: TabGroupsApi | undefined;
  if (raw.tabGroups !== undefined) {
    const groups = raw.tabGroups;
    tabGroups = {
      query: (query) => groups.query(query),
      update: (groupId, options) => groups.update(groupId, options),
    };
  }

  const action: ActionApi = {
    setBadgeText: (options) => raw.action.setBadgeText(options),
    setBadgeBackgroundColor: (options) => raw.action.setBadgeBackgroundColor(options),
    ...(raw.action.setBadgeTextColor === undefined
      ? {}
      : { setBadgeTextColor: (options: { readonly tabId?: number; readonly color: string }) => raw.action.setBadgeTextColor?.(options) ?? Promise.resolve() }),
  };

  let debuggerApi: DebuggerApi | undefined;
  if (raw.debugger !== undefined) {
    const debug = raw.debugger;
    debuggerApi = {
      attach: (target, version) => debug.attach(target, version),
      detach: (target) => debug.detach(target),
      sendCommand: (target, method, params, sessionId) => debug.sendCommand({ ...target, ...(sessionId === undefined ? {} : { sessionId }) }, method, params),
    };
  }

  const alarms =
    raw.alarms === undefined
      ? undefined
      : {
          create: (name: string, info: { readonly periodInMinutes?: number; readonly delayInMinutes?: number }) =>
            raw.alarms?.create(name, info) ?? Promise.resolve(),
        };

  return {
    storageLocal: storageArea(raw.storage.local),
    storageSession: storageArea(raw.storage.session),
    tabs,
    windows,
    ...(tabGroups === undefined ? {} : { tabGroups }),
    action,
    scripting: {
      executeScript: (injection) => raw.scripting.executeScript({ target: injection.target, files: injection.files }),
    },
    ...(alarms === undefined ? {} : { alarms }),
    ...(debuggerApi === undefined ? {} : { debugger: debuggerApi }),
    timers: realTimers,
  };
}

function broadcastPopupChange(raw: RawExtensionApi): void {
  try {
    const result = raw.runtime.sendMessage({ ghosthandsPopupChanged: true });
    if (result !== undefined) void Promise.resolve(result).catch(() => undefined);
  } catch {
    // No popup is open.
  }
}

function handlePopupMessage(
  controller: Controller,
  message: PopupMessage,
  sendResponse: (response?: unknown) => void,
): void {
  const work = (async (): Promise<PopupState> => {
    switch (message.ghosthandsPopup) {
      case "get":
        return controller.popupState();
      case "handOver": {
        if (typeof message.tabId === "number") await controller.handOverTab(message.tabId);
        else await controller.handOverActiveTab();
        return controller.popupState();
      }
      case "takeBack": {
        let tabId = message.tabId;
        if (typeof tabId !== "number") {
          const state = await controller.popupState();
          if (state.activeTab === undefined) throw new Error("There is no active tab to take back.");
          tabId = state.activeTab.tab;
        }
        await controller.takeBackTab(tabId, true);
        return controller.popupState();
      }
      case "pair": {
        if (typeof message.code !== "string") throw new Error("Type the code Ghosthands shows.");
        await controller.pair(message.code);
        return controller.popupState();
      }
      case "setPort": {
        if (typeof message.port !== "number") throw new Error("Use a port from 1 to 65535.");
        await controller.setPort(message.port);
        return controller.popupState();
      }
      case "unpair":
        await controller.unpair();
        return controller.popupState();
    }
  })();
  void work.then(
    (state) => sendResponse(state),
    (error: unknown) => {
      sendResponse({ error: error instanceof Error ? error.message : "Something went wrong." });
    },
  );
}

function isPopupMessage(value: unknown): value is PopupMessage {
  if (!isRecord(value)) return false;
  const kind = value.ghosthandsPopup;
  return (
    kind === "get" ||
    kind === "handOver" ||
    kind === "takeBack" ||
    kind === "pair" ||
    kind === "setPort" ||
    kind === "unpair"
  );
}

const raw = getRawExtension();
// Content scripts never need the pairing.
void Promise.resolve(raw.storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" })).catch(() => undefined);
const api = createApi(raw);
const controller = new Controller({
  api,
  socketFactory: webSocketFactory,
  browser: browserKindFromUserAgent(navigator.userAgent),
  onStateChanged: () => broadcastPopupChange(raw),
});

raw.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Only the extension's own pages may hand over tabs. A content script runs next to a website's code.
  if (isPopupMessage(message)) {
    if (sender.url?.startsWith(raw.runtime.getURL("")) !== true) return undefined;
    handlePopupMessage(controller, message, sendResponse);
    return true;
  }
  if (isRecord(message) && message.ghosthandsInternal === "user" && typeof sender.tab?.id === "number") {
    void controller.handleUserInput(sender.tab.id);
  }
  return undefined;
});

raw.tabs.onActivated.addListener((info) => {
  void controller.handleTabActivated(info.tabId);
});
raw.tabs.onRemoved.addListener((tabId) => {
  void controller.handleTabRemoved(tabId);
});
raw.tabs.onUpdated.addListener((tabId, changeInfo) => {
  void controller.handleTabUpdated(tabId, { status: changeInfo.status, url: changeInfo.url });
});
raw.tabs.onAttached?.addListener((_tabId) => {
  void controller.handleWindowChanged();
});
raw.tabs.onDetached?.addListener((_tabId) => {
  void controller.handleWindowChanged();
});
raw.windows.onFocusChanged.addListener(() => {
  void controller.handleWindowChanged();
});
raw.windows.onBoundsChanged?.addListener(() => {
  void controller.handleWindowChanged();
});
raw.windows.onRemoved?.addListener(() => {
  void controller.handleWindowChanged();
});
raw.debugger?.onEvent.addListener((source, method, params) => {
  if (typeof source.tabId !== "number") return;
  void controller.handleDebuggerEvent({ tabId: source.tabId }, method, params, source.sessionId);
});
raw.debugger?.onDetach.addListener((source, reason) => {
  if (typeof source.tabId !== "number") return;
  void controller.handleDebuggerDetach({ tabId: source.tabId }, reason);
});
raw.alarms?.onAlarm.addListener((alarm) => {
  if (alarm.name === KEEPALIVE_ALARM) void controller.wake();
});
raw.runtime.onInstalled.addListener(() => {
  void controller.wake();
});
raw.runtime.onStartup.addListener(() => {
  void controller.wake();
});

void controller.start().catch(() => undefined);
