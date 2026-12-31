import type { CursorLook } from "../../../src/shared/cursors.js";
import {
  CDP_METHODS,
  type BrowserKind,
  type FromExtension,
  type HandedTab,
  type PageAsk,
  type ToExtension,
} from "../shared/protocol.js";
import type { BrowserApi, TabInfo, TimerApi, WindowInfo } from "./browser.js";
import { webCrypto, type CryptoLike } from "./crypto.js";
import { Link, type LinkStatus } from "./link.js";
import type { SocketFactory } from "./socket.js";
import { HANDED_IDS_KEY, OPENED_IDS_KEY } from "./storage-keys.js";
import { handedTabRefusal, isEmptyPage, handoverRefusal, navigationRefusal } from "./validation.js";

export interface ActiveTabState {
  readonly tab: number;
  readonly title: string;
  readonly address: string;
  readonly handed: boolean;
  readonly canHandOver: boolean;
  readonly refusal?: string;
}

export interface PopupState {
  readonly link: LinkStatus;
  readonly activeTab?: ActiveTabState;
  readonly handed: readonly HandedTab[];
}

export interface ControllerOptions {
  readonly api: BrowserApi;
  readonly socketFactory: SocketFactory;
  readonly browser: BrowserKind;
  readonly crypto?: CryptoLike;
  readonly timers?: TimerApi;
  readonly onStateChanged?: () => void;
}

export interface PopupMessage {
  readonly ghosthandsPopup: "get" | "handOver" | "takeBack" | "pair" | "setPort" | "unpair";
  readonly tabId?: number;
  readonly code?: string;
  readonly port?: number;
}

export class RequestError extends Error {
  readonly lost: boolean;
  readonly stale: boolean;
  constructor(message: string, lost = false, stale = false) {
    super(message);
    this.name = "RequestError";
    this.lost = lost;
    this.stale = stale;
  }
}

const CONTENT_FILE = "content.js";
const PAGE_FILE = "page.js";
export const KEEPALIVE_ALARM = "ghosthands-wake";
const USER_THROTTLE_MS = 200;
const BUSY_TAIL_MS = 150;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOf(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function positiveSize(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const rounded = Math.round(value);
  if (rounded < 1) return 1;
  if (rounded > 20_000) return 20_000;
  return rounded;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) return error.message;
  return "Something went wrong.";
}

export class Controller {
  private readonly api: BrowserApi;
  private readonly timers: TimerApi;
  private readonly browser: BrowserKind;
  private readonly crypto: CryptoLike;
  private readonly onStateChanged: () => void;
  private readonly link: Link;

  /** The cursor of each tab, to put it back when the page changes. */
  private readonly cursors = new Map<number, Readonly<Record<string, unknown>>>();
  private readonly handed = new Set<number>();
  private readonly opened = new Set<number>();
  private readonly attached = new Set<number>();
  private readonly ignoredDetach = new Set<number>();
  private readonly busy = new Map<number, number>();
  private readonly quietUntil = new Map<number, number>();
  private readonly lastUserSent = new Map<number, number>();

  private loaded = false;
  private started = false;
  private lastTabsJson = "";
  private refreshChain: Promise<void> = Promise.resolve();

  constructor(options: ControllerOptions) {
    this.api = options.api;
    this.timers = options.timers ?? options.api.timers;
    this.browser = options.browser;
    this.crypto = options.crypto ?? webCrypto();
    this.onStateChanged = options.onStateChanged ?? (() => undefined);
    this.link = new Link({
      storage: this.api.storageLocal,
      socketFactory: options.socketFactory,
      timers: this.timers,
      browser: this.browser,
      crypto: this.crypto,
      onConnected: () => {
        this.voidRefreshTabs(true);
      },
      onDisconnected: () => {
        void this.onLinkLost();
      },
      onRequest: (message) => {
        void this.processRequest(message);
      },
      onStateChanged: () => this.notify(),
      // Firefox ends a background page after 30 seconds without a call to the browser. An open socket doesn't count.
      onAlive: () => void this.api.tabs.query({ active: true, currentWindow: true }).catch(() => undefined),
    });
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    await this.ensureLoaded();
    await this.reconcileHandedTabs();
    const alarm = this.api.alarms?.create(KEEPALIVE_ALARM, { periodInMinutes: 1 });
    if (alarm !== undefined) await Promise.resolve(alarm).catch(() => undefined);
    await this.link.start();
  }

  async wake(): Promise<void> {
    if (!this.started) {
      await this.start();
      return;
    }
    await this.ensureLoaded();
    this.link.ensureConnected();
  }

  async stop(): Promise<void> {
    this.started = false;
    this.link.stop();
  }

  status(): LinkStatus {
    return this.link.status();
  }

  async pair(code: string): Promise<void> {
    await this.link.pair(code);
  }

  async setPort(port: number): Promise<void> {
    await this.link.setPort(port);
  }

  async unpair(): Promise<void> {
    await this.link.unpair();
  }

  async popupState(): Promise<PopupState> {
    await this.ensureLoaded();
    const status = this.link.status();
    const active = await this.activeTab();
    const handed = await this.buildHandedTabs();
    const result: PopupState = {
      link: status,
      handed,
      ...(active === undefined ? {} : { activeTab: active }),
    };
    return result;
  }

  private async activeTab(): Promise<ActiveTabState | undefined> {
    let tab: TabInfo | undefined;
    try {
      const tabs = await this.api.tabs.query({ active: true, lastFocusedWindow: true });
      tab = tabs[0];
    } catch {
      tab = undefined;
    }
    if (tab === undefined) {
      try {
        const tabs = await this.api.tabs.query({ active: true, currentWindow: true });
        tab = tabs[0];
      } catch {
        tab = undefined;
      }
    }
    if (tab === undefined) return undefined;
    const address = textOf(tab.url ?? tab.pendingUrl, 4_000);
    const title = textOf(tab.title, 500);
    const handed = this.handed.has(tab.id);
    if (handed) return { tab: tab.id, title, address, handed: true, canHandOver: false };
    const refusal = handoverRefusal(address);
    const base = { tab: tab.id, title, address, handed: false, canHandOver: refusal === undefined };
    return refusal === undefined ? base : { ...base, refusal };
  }

  async handOverActiveTab(): Promise<HandedTab> {
    const active = await this.activeTab();
    if (active === undefined) throw new RequestError("There is no active tab to hand over.");
    return this.handOverTab(active.tab);
  }

  async handOverTab(tabId: number): Promise<HandedTab> {
    await this.ensureLoaded();
    if (this.handed.has(tabId)) throw new RequestError("That tab is already handed over.");
    let tab: TabInfo;
    try {
      tab = await this.api.tabs.get(tabId);
    } catch {
      throw new RequestError("That tab is no longer open.");
    }
    const address = tab.url ?? tab.pendingUrl;
    const refusal = handoverRefusal(address);
    if (refusal !== undefined) throw new RequestError(refusal);
    this.handed.add(tabId);
    this.opened.delete(tabId);
    this.ignoredDetach.delete(tabId);
    await this.persistHanded();
    await this.ensureGroupAndBadge(tabId);
    await this.injectContent(tabId);
    await this.voidRefreshTabs(false);
    await this.notifyAsync();
    return this.buildHandedTab(tab);
  }

  async takeBackTab(tabId: number, byUser = true): Promise<void> {
    await this.ensureLoaded();
    if (!this.handed.has(tabId)) throw new RequestError("That tab isn't handed over.");
    await this.removeHandover(tabId, { detach: true, sendDetached: byUser, ungroup: true, clearCursor: true });
    await this.voidRefreshTabs(false);
  }

  private async removeHandover(
    tabId: number,
    options: { readonly detach: boolean; readonly sendDetached: boolean; readonly ungroup: boolean; readonly clearCursor: boolean },
  ): Promise<void> {
    const wasConnected = this.link.status().connected;
    this.handed.delete(tabId);
    this.opened.delete(tabId);
    this.busy.delete(tabId);
    this.quietUntil.delete(tabId);
    this.lastUserSent.delete(tabId);
    this.cursors.delete(tabId);
    await this.persistHanded();
    if (options.detach) await this.detachTab(tabId);
    else this.attached.delete(tabId);
    if (options.ungroup) await this.removeFromGroup(tabId);
    await this.clearBadge(tabId);
    if (options.clearCursor) await this.clearCursor(tabId);
    if (options.sendDetached && wasConnected) this.link.send({ kind: "detached", tab: tabId });
  }

  // --- Link callbacks -------------------------------------------------------

  private async onLinkLost(): Promise<void> {
    const tabs = [...this.attached];
    this.attached.clear();
    for (const tab of tabs) {
      this.ignoredDetach.add(tab);
      const debuggerApi = this.api.debugger;
      if (debuggerApi !== undefined) {
        try {
          await debuggerApi.detach({ tabId: tab });
        } catch {
          // Already gone.
        }
      }
    }
    // The agent that opened them is gone, and the user never chose to hand them over.
    for (const tab of this.opened) {
      await this.removeHandover(tab, { detach: true, sendDetached: false, ungroup: true, clearCursor: true });
    }
    const handed = [...this.handed];
    for (const tab of handed) await this.clearCursor(tab);
    this.lastTabsJson = "";
  }

  // --- Requests from the app ------------------------------------------------

  private async processRequest(request: ToExtension): Promise<void> {
    const tab = "tab" in request ? request.tab : undefined;
    // Input of the debugger looks like the user's own to the page. Nothing else that is asked for does.
    const suppress = request.kind === "cdp" && request.method.startsWith("Input.");
    if (suppress && tab !== undefined) this.beginBusy(tab);
    let outcome: { readonly ok: true; readonly result: unknown } | { readonly ok: false; readonly message: string; readonly lost: boolean; readonly stale: boolean };
    try {
      const result = await this.dispatch(request);
      outcome = { ok: true, result: result === undefined ? null : result };
    } catch (error) {
      const lost = error instanceof RequestError ? error.lost : false;
      outcome = { ok: false, message: errorMessage(error), lost, stale: error instanceof RequestError && error.stale };
    } finally {
      if (suppress && tab !== undefined) this.endBusy(tab);
    }
    if (outcome.ok) {
      this.link.send({ kind: "answer", id: request.id, result: outcome.result });
    } else {
      const message = outcome.message.slice(0, 1_000);
      if (outcome.lost) this.link.send({ kind: "error", id: request.id, message, lost: true });
      else if (outcome.stale) this.link.send({ kind: "error", id: request.id, message, stale: true });
      else this.link.send({ kind: "error", id: request.id, message });
    }
  }

  private async dispatch(request: ToExtension): Promise<unknown> {
    switch (request.kind) {
      case "open":
        return this.requestOpen();
      case "close":
        return this.requestClose(request.tab);
      case "show":
        return this.requestShow(request.tab);
      case "release":
        return this.requestRelease(request.tab);
      case "cdp":
        return this.requestCdp(request.tab, request.method, request.params, request.sessionId);
      case "page":
        return this.requestPage(request.tab, request.ask);
      case "go":
        return this.requestGo(request.tab, request.address);
      case "picture":
        return this.requestPicture(request.tab);
      case "cursor":
        return this.requestCursor(request.tab, request.at, request.label, request.color, request.look);
    }
  }

  private async requireHanded(tabId: number): Promise<void> {
    await this.ensureLoaded();
    if (!this.handed.has(tabId)) throw new RequestError("That tab isn't handed over.");
  }

  private async requestOpen(): Promise<HandedTab> {
    await this.ensureLoaded();
    const tab = await this.api.tabs.create({ url: "about:blank", active: true });
    this.handed.add(tab.id);
    this.opened.add(tab.id);
    this.ignoredDetach.delete(tab.id);
    await this.persistHanded();
    await this.ensureGroupAndBadge(tab.id);
    await this.injectContent(tab.id);
    await this.voidRefreshTabs(false);
    this.notify();
    let latest = tab;
    try {
      latest = await this.api.tabs.get(tab.id);
    } catch {
      latest = tab;
    }
    return this.buildHandedTab(latest);
  }

  private async requestClose(tabId: number): Promise<null> {
    await this.requireHanded(tabId);
    if (!this.opened.has(tabId)) throw new RequestError("Ghosthands didn't open that tab. Give it back instead.");
    await this.removeHandover(tabId, { detach: true, sendDetached: false, ungroup: false, clearCursor: false });
    try {
      await this.api.tabs.remove(tabId);
    } catch {
      // Already closed.
    }
    await this.voidRefreshTabs(false);
    await this.notifyAsync();
    return null;
  }

  private async requestShow(tabId: number): Promise<null> {
    await this.requireHanded(tabId);
    let tab: TabInfo;
    try {
      tab = await this.api.tabs.get(tabId);
    } catch {
      throw new RequestError("That tab is no longer open.");
    }
    await this.api.tabs.update(tabId, { active: true });
    let windowInfo: WindowInfo | undefined;
    try {
      windowInfo = await this.api.windows.get(tab.windowId);
    } catch {
      windowInfo = undefined;
    }
    if (windowInfo?.state === "minimized") {
      try {
        await this.api.windows.update(tab.windowId, { state: "normal" });
      } catch {
        // The window may have gone away.
      }
    }
    try {
      await this.api.windows.update(tab.windowId, { focused: true });
    } catch {
      // Some window managers refuse focus; the tab is still selected.
    }
    await this.voidRefreshTabs(false);
    return null;
  }

  private async requestRelease(tabId: number): Promise<null> {
    await this.requireHanded(tabId);
    await this.removeHandover(tabId, { detach: true, sendDetached: false, ungroup: true, clearCursor: true });
    await this.voidRefreshTabs(false);
    return null;
  }

  private async requestCdp(
    tabId: number,
    method: string,
    params: Readonly<Record<string, unknown>>,
    sessionId: string | undefined,
  ): Promise<unknown> {
    await this.requireHanded(tabId);
    if (!CDP_METHODS.has(method)) throw new RequestError(`The protocol method ${method} is not allowed.`);
    if (method === "Page.navigate") {
      const refusal = navigationRefusal(params.url);
      if (refusal !== undefined) throw new RequestError(refusal);
    }
    const debuggerApi = this.api.debugger;
    if (debuggerApi === undefined) throw new RequestError("Chrome DevTools commands are only available in Chrome and Edge.");
    if (!this.attached.has(tabId)) {
      this.ignoredDetach.delete(tabId);
      try {
        await debuggerApi.attach({ tabId }, "1.3");
      } catch (error) {
        throw new RequestError(`Couldn't attach the debugger to the tab: ${errorMessage(error)}`);
      }
      this.attached.add(tabId);
    }
    const commandParams: Record<string, unknown> = { ...params };
    let result: unknown;
    try {
      result =
        sessionId === undefined
          ? await debuggerApi.sendCommand({ tabId }, method, commandParams)
          : await debuggerApi.sendCommand({ tabId }, method, commandParams, sessionId);
    } catch (error) {
      const message = errorMessage(error);
      // An answer of the protocol is JSON with a code: it certainly didn't run. Everything else means that nobody knows.
      const definite = /^\{.*"code":-?\d+/.test(message);
      throw new RequestError(`The tab couldn't run ${method}: ${message}`, !definite);
    }
    return result === undefined ? null : result;
  }

  /** Answers with undefined, or not at all, where the page script isn't there yet. */
  private askScript(tabId: number, ask: PageAsk): Promise<unknown> {
    return this.api.tabs.sendMessage(tabId, { ghosthands: ask }, { frameId: 0 });
  }

  private async requestPage(tabId: number, ask: PageAsk): Promise<unknown> {
    await this.requireHanded(tabId);
    if (this.browser !== "firefox") throw new RequestError("Page requests are only for Firefox. Use cdp instead.");
    const reads = ask.do === "look" || ask.do === "state" || ask.do === "extract";
    let response = await this.askScript(tabId, reads ? ask : { do: "state" }).catch(() => undefined);
    if (response === undefined) {
      try {
        // Only the page itself is asked. It reads the frames that belong to it.
        await this.api.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: [PAGE_FILE], injectImmediately: true });
      } catch (error) {
        throw new RequestError(`The page can't be read: ${errorMessage(error)}`);
      }
      void this.restoreCursor(tabId);
    }
    // An action is only ever sent once: nobody could tell whether the first one ran.
    if (!reads || response === undefined) {
      try {
        response = await this.askScript(tabId, ask);
      } catch (error) {
        // The page may have gone while it acted.
        throw new RequestError(`The page script didn't answer: ${errorMessage(error)}`, true);
      }
    }
    if (!isRecord(response) || typeof response.ok !== "boolean") {
      throw new RequestError("The page script didn't answer.", !reads);
    }
    if (response.ok) return response.result === undefined ? null : response.result;
    if (response.stale === true) throw new RequestError(typeof response.message === "string" ? response.message : "The page changed.", false, true);
    throw new RequestError(typeof response.message === "string" && response.message.length > 0 ? response.message : "The page script failed.");
  }

  private async requestGo(tabId: number, address: string | undefined): Promise<null> {
    await this.requireHanded(tabId);
    if (address === undefined) {
      await this.api.tabs.goBack(tabId);
      return null;
    }
    const refusal = navigationRefusal(address);
    if (refusal !== undefined) throw new RequestError(refusal);
    await this.api.tabs.update(tabId, { url: address });
    return null;
  }

  private async requestPicture(tabId: number): Promise<{ readonly jpeg: string }> {
    await this.requireHanded(tabId);
    const tab = await this.api.tabs.get(tabId);
    if (!tab.active) throw new RequestError("This tab isn't visible, so there is no picture.");
    const data = await this.api.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 60 });
    // It takes the picture of whatever tab is in front by then.
    if (!(await this.api.tabs.get(tabId)).active || !this.handed.has(tabId)) throw new RequestError("Another tab came to the front, so there is no picture.");
    return { jpeg: data.replace(/^data:image\/jpeg;base64,/, "") };
  }

  private async requestCursor(
    tabId: number,
    at: { readonly x: number; readonly y: number } | undefined,
    label: string,
    color: string,
    look?: CursorLook,
  ): Promise<null> {
    await this.requireHanded(tabId);
    const message: Record<string, unknown> = { ghosthandsInternal: "cursor", label, color };
    if (at !== undefined) message.at = at;
    if (look !== undefined) message.look = look;
    if (at === undefined) this.cursors.delete(tabId);
    else this.cursors.set(tabId, message);
    try {
      await this.api.tabs.sendMessage(tabId, message, { frameId: 0 });
    } catch {
      // The page itself first, so nobody waits for its ads to see the cursor.
      await this.injectCursor(tabId);
      await this.api.tabs.sendMessage(tabId, message, { frameId: 0 }).catch(() => undefined);
    }
    return null;
  }

  // --- Debugger (Chrome and Edge) -------------------------------------------

  async handleDebuggerEvent(source: { readonly tabId: number }, method: string, params: unknown, sessionId?: string): Promise<void> {
    await this.ensureLoaded();
    if (!this.handed.has(source.tabId)) return;
    const record: Record<string, unknown> = isRecord(params) ? params : {};
    const message: FromExtension =
      sessionId === undefined
        ? { kind: "event", tab: source.tabId, method, params: record }
        : { kind: "event", tab: source.tabId, method, params: record, sessionId };
    this.link.send(message);
    if (method === "Page.frameNavigated" && sessionId === undefined && isRecord(record.frame) && record.frame.parentId === undefined) void this.restoreCursor(source.tabId);
  }

  async handleDebuggerDetach(source: { readonly tabId: number }, _reason: string): Promise<void> {
    await this.ensureLoaded();
    this.attached.delete(source.tabId);
    if (this.ignoredDetach.has(source.tabId)) {
      this.ignoredDetach.delete(source.tabId);
      return;
    }
    if (!this.handed.has(source.tabId)) return;
    await this.removeHandover(source.tabId, { detach: false, sendDetached: true, ungroup: true, clearCursor: true });
    await this.voidRefreshTabs(false);
  }

  private async detachTab(tabId: number): Promise<void> {
    if (!this.attached.has(tabId)) return;
    this.attached.delete(tabId);
    const debuggerApi = this.api.debugger;
    if (debuggerApi === undefined) return;
    this.ignoredDetach.add(tabId);
    try {
      await debuggerApi.detach({ tabId });
    } catch {
      // Already detached.
    }
  }

  // --- User input -----------------------------------------------------------

  async handleUserInput(tabId: number): Promise<void> {
    await this.ensureLoaded();
    if (!this.handed.has(tabId)) return;
    if (!this.link.status().connected) return;
    const now = this.timers.now();
    if ((this.busy.get(tabId) ?? 0) > 0) return;
    const quiet = this.quietUntil.get(tabId);
    if (quiet !== undefined && now < quiet) return;
    const last = this.lastUserSent.get(tabId);
    if (last !== undefined && now - last < USER_THROTTLE_MS) return;
    this.lastUserSent.set(tabId, now);
    this.link.send({ kind: "user", tab: tabId });
  }

  private beginBusy(tabId: number): void {
    this.busy.set(tabId, (this.busy.get(tabId) ?? 0) + 1);
  }

  private endBusy(tabId: number): void {
    const count = (this.busy.get(tabId) ?? 1) - 1;
    if (count <= 0) {
      this.busy.delete(tabId);
      this.quietUntil.set(tabId, this.timers.now() + BUSY_TAIL_MS);
    } else {
      this.busy.set(tabId, count);
    }
  }

  // --- Tab and window changes ----------------------------------------------

  async handleTabActivated(_tabId: number): Promise<void> {
    await this.ensureLoaded();
    // Another tab became active: every handed tab's `visible` may have changed.
    await this.voidRefreshTabs(false);
  }

  async handleTabRemoved(tabId: number): Promise<void> {
    await this.ensureLoaded();
    const wasHanded = this.handed.has(tabId);
    if (wasHanded) {
      this.link.send({ kind: "detached", tab: tabId });
    }
    if (this.handed.delete(tabId)) {
      this.opened.delete(tabId);
      await this.persistHanded();
    }
    this.attached.delete(tabId);
    this.ignoredDetach.delete(tabId);
    this.busy.delete(tabId);
    this.quietUntil.delete(tabId);
    this.lastUserSent.delete(tabId);
    await this.voidRefreshTabs(false);
  }

  async handleTabUpdated(tabId: number, changeInfo?: { readonly status?: string | undefined; readonly url?: string | undefined }): Promise<void> {
    await this.ensureLoaded();
    if (!this.handed.has(tabId)) return;
    let tab: TabInfo;
    try {
      tab = await this.api.tabs.get(tabId);
    } catch {
      return;
    }
    const address = tab.url ?? tab.pendingUrl;
    const refusal = handedTabRefusal(address, this.opened.has(tabId));
    // Firefox shows an empty tab for a moment on the way to some pages. Where it really leads is known at the end.
    const onItsWay = isEmptyPage(address) && changeInfo?.status !== "complete";
    if (refusal !== undefined && !onItsWay) {
      await this.removeHandover(tabId, { detach: true, sendDetached: true, ungroup: true, clearCursor: true });
      await this.voidRefreshTabs(false);
      return;
    }
    if (changeInfo?.status === "loading") void this.followCursor(tabId);
    if (changeInfo?.status === "complete" || changeInfo?.url !== undefined) {
      await this.injectContent(tabId);
    }
    await this.voidRefreshTabs(false);
  }

  async handleWindowChanged(): Promise<void> {
    await this.ensureLoaded();
    await this.voidRefreshTabs(false);
  }

  // --- Handed tabs and messages --------------------------------------------

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    const stored = await this.api.storageSession.get([HANDED_IDS_KEY, OPENED_IDS_KEY]);
    const handedRaw = stored[HANDED_IDS_KEY];
    const openedRaw = stored[OPENED_IDS_KEY];
    if (Array.isArray(handedRaw)) {
      for (const value of handedRaw) {
        if (typeof value === "number" && Number.isInteger(value) && value >= 0) this.handed.add(value);
      }
    }
    if (Array.isArray(openedRaw)) {
      for (const value of openedRaw) {
        if (typeof value === "number" && Number.isInteger(value) && value >= 0 && this.handed.has(value)) this.opened.add(value);
      }
    }
    this.loaded = true;
  }

  private async persistHanded(): Promise<void> {
    await this.api.storageSession.set({
      [HANDED_IDS_KEY]: [...this.handed],
      [OPENED_IDS_KEY]: [...this.opened].filter((id) => this.handed.has(id)),
    });
  }

  private async reconcileHandedTabs(): Promise<void> {
    let changed = false;
    for (const tabId of Array.from(this.handed)) {
      try {
        const tab = await this.api.tabs.get(tabId);
        const refusal = handedTabRefusal(tab.url ?? tab.pendingUrl, this.opened.has(tabId));
        if (refusal !== undefined || this.opened.has(tabId)) {
          this.handed.delete(tabId);
          this.opened.delete(tabId);
          changed = true;
          await this.clearBadge(tabId);
          await this.removeFromGroup(tabId);
          continue;
        }
      } catch {
        this.handed.delete(tabId);
        this.opened.delete(tabId);
        changed = true;
        continue;
      }
      await this.ensureGroupAndBadge(tabId);
      await this.injectContent(tabId);
    }
    if (changed) await this.persistHanded();
  }

  private async buildHandedTabs(): Promise<HandedTab[]> {
    const tabs: HandedTab[] = [];
    let changed = false;
    for (const tabId of Array.from(this.handed)) {
      try {
        const tab = await this.api.tabs.get(tabId);
        tabs.push(await this.buildHandedTab(tab));
      } catch {
        this.handed.delete(tabId);
        this.opened.delete(tabId);
        this.attached.delete(tabId);
        changed = true;
      }
    }
    if (changed) await this.persistHanded();
    tabs.sort((left, right) => left.tab - right.tab);
    return tabs;
  }

  private async buildHandedTab(tab: TabInfo): Promise<HandedTab> {
    let windowInfo: WindowInfo | undefined;
    try {
      windowInfo = await this.api.windows.get(tab.windowId);
    } catch {
      windowInfo = undefined;
    }
    const visible = tab.active && windowInfo?.state !== "minimized";
    const width = positiveSize(tab.width ?? windowInfo?.width, 1);
    const height = positiveSize(tab.height ?? windowInfo?.height, 1);
    const fallbackAddress = this.opened.has(tab.id) ? "about:blank" : "";
    return {
      tab: tab.id,
      address: textOf(tab.url ?? tab.pendingUrl ?? fallbackAddress, 4_000),
      title: textOf(tab.title, 500),
      visible,
      width,
      height,
    };
  }

  private voidRefreshTabs(force: boolean): Promise<void> {
    this.refreshChain = this.refreshChain.then(() => this.refreshTabs(force)).catch(() => undefined);
    return this.refreshChain;
  }

  private async refreshTabs(force: boolean): Promise<void> {
    if (!this.link.status().connected) return;
    const tabs = await this.buildHandedTabs();
    const json = JSON.stringify(tabs);
    if (!force && json === this.lastTabsJson) return;
    this.lastTabsJson = json;
    this.link.send({ kind: "tabs", tabs });
  }

  private async notifyAsync(): Promise<void> {
    this.notify();
  }

  private notify(): void {
    try {
      this.onStateChanged();
    } catch {
      // A closed popup must not break the background.
    }
  }

  // --- Tab helpers ----------------------------------------------------------

  private async ensureGroupAndBadge(tabId: number): Promise<void> {
    try {
      await this.api.action.setBadgeText({ tabId, text: "on" });
    } catch {
      // The tab may have gone away.
    }
    try {
      await this.api.action.setBadgeBackgroundColor({ tabId, color: "#7cf2c4" });
      if (this.api.action.setBadgeTextColor !== undefined) {
        await this.api.action.setBadgeTextColor({ tabId, color: "#0f1115" });
      }
    } catch {
      // Styling is optional.
    }
    const groups = this.api.tabGroups;
    const group = this.api.tabs.group;
    if (groups === undefined || group === undefined) return;
    try {
      const tab = await this.api.tabs.get(tabId);
      let groupId: number | undefined;
      try {
        const existing = await groups.query({ title: "Ghosthands", windowId: tab.windowId });
        groupId = existing[0]?.id;
      } catch {
        groupId = undefined;
      }
      if (groupId === undefined) {
        groupId = await group({ tabIds: [tabId], createProperties: { windowId: tab.windowId } });
      } else {
        await group({ tabIds: [tabId], groupId });
      }
      await groups.update(groupId, { title: "Ghosthands", color: "cyan" });
    } catch {
      // Tab groups are optional.
    }
  }

  private async removeFromGroup(tabId: number): Promise<void> {
    const ungroup = this.api.tabs.ungroup;
    if (ungroup === undefined) return;
    try {
      await ungroup(tabId);
    } catch {
      // The tab may be gone or not in a group.
    }
  }

  private async clearBadge(tabId: number): Promise<void> {
    try {
      await this.api.action.setBadgeText({ tabId, text: "" });
    } catch {
      // The tab may have gone away.
    }
  }

  private async injectContent(tabId: number): Promise<void> {
    try {
      await this.api.scripting.executeScript({ target: { tabId, allFrames: true }, files: [CONTENT_FILE] });
    } catch {
      // Restricted pages and blank tabs can't run content scripts.
    }
  }

  private async injectCursor(tabId: number): Promise<void> {
    await this.api.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: [CONTENT_FILE], injectImmediately: true }).catch(() => undefined);
  }

  /** On a new page the cursor is there again before the page is drawn, in the place it had. */
  private async restoreCursor(tabId: number): Promise<void> {
    const message = this.cursors.get(tabId);
    if (message === undefined) return;
    const put = () => this.api.tabs.sendMessage(tabId, { ...message, still: true }, { frameId: 0 });
    const there = await put().catch(() => undefined);
    if (there !== undefined) return;
    await this.injectCursor(tabId);
    // The agent may have been done meanwhile, or gone on.
    if (this.cursors.get(tabId) === message) await put().catch(() => undefined);
  }

  /** The browser says that a page is loading while the one before is still there, so this looks more than once. */
  private async followCursor(tabId: number): Promise<void> {
    for (const wait of [0, 40, 40, 80, 80, 160, 300, 600]) {
      if (!this.cursors.has(tabId)) return;
      if (wait > 0) await new Promise<void>((resolve) => void this.timers.setTimeout(resolve, wait));
      await this.restoreCursor(tabId);
    }
  }

  private async clearCursor(tabId: number): Promise<void> {
    this.cursors.delete(tabId);
    try {
      await this.api.tabs.sendMessage(tabId, { ghosthandsInternal: "cursor", clear: true }, { frameId: 0 });
    } catch {
      // No content script there.
    }
  }
}
