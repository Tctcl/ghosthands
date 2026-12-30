import { describe, expect, it } from "vitest";
import type { BrowserKind, HandedTab, ToExtension } from "../shared/protocol.js";
import { Controller } from "./controller.js";
import { FakeApp, FakeBrowser, settle, socketPair, waitFor, type FakeBrowserOptions, type SocketPair } from "../testing/fakes.js";
import type { SocketFactory } from "./socket.js";
import { HANDED_IDS_KEY, ID_KEY, OPENED_IDS_KEY, SECRET_KEY } from "./storage-keys.js";

interface HarnessOptions {
  readonly browserKind?: BrowserKind;
  readonly paired?: boolean;
  readonly app?: FakeApp;
  readonly browser?: FakeBrowser;
  readonly browserOptions?: FakeBrowserOptions;
}

function makeHarness(options: HarnessOptions = {}) {
  const browser = options.browser ?? new FakeBrowser(options.browserOptions);
  const app = options.app ?? new FakeApp();
  const paired = options.paired !== false;
  if (paired) {
    browser.local.data.set(SECRET_KEY, app.secret);
    browser.local.data.set(ID_KEY, app.id);
  }
  const pairs: SocketPair[] = [];
  let changes = 0;
  const socketFactory: SocketFactory = () => {
    const pair = socketPair();
    pairs.push(pair);
    app.attach(pair.app);
    pair.markOpen();
    return pair.link;
  };
  const controller = new Controller({
    api: browser.api,
    socketFactory,
    browser: options.browserKind ?? "chrome",
    timers: browser.timers,
    onStateChanged: () => {
      changes++;
    },
  });
  return { browser, app, controller, pairs, changes: () => changes };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function startConnected(harness: ReturnType<typeof makeHarness>): Promise<void> {
  await harness.controller.start();
  await waitFor(() => harness.controller.status().connected);
  await settle();
}

async function sendRequest(harness: ReturnType<typeof makeHarness>, request: ToExtension): Promise<Record<string, unknown>> {
  harness.app.send(request);
  await waitFor(() =>
    harness.app.received.some(
      (entry) => isRecord(entry) && (entry.kind === "answer" || entry.kind === "error") && entry.id === request.id,
    ),
  );
  const found = harness.app.received
    .toReversed()
    .find((entry) => isRecord(entry) && (entry.kind === "answer" || entry.kind === "error") && entry.id === request.id);
  if (!isRecord(found)) throw new Error("No answer from extension.");
  return found;
}

function tabMessages(harness: ReturnType<typeof makeHarness>): HandedTab[][] {
  return harness.app.received
    .filter((entry): entry is Record<string, unknown> => isRecord(entry) && entry.kind === "tabs")
    .map((entry) => entry.tabs as HandedTab[]);
}

function lastTabs(harness: ReturnType<typeof makeHarness>): HandedTab[] {
  const lists = tabMessages(harness);
  const last = lists[lists.length - 1];
  return last ?? [];
}

function sentMessages(harness: ReturnType<typeof makeHarness>): unknown[] {
  return harness.app.received.filter((entry) => isRecord(entry));
}

describe("handing over tabs", () => {
  it("shows pairing and connection state, hands over an active tab, groups it and badges it", async () => {
    const harness = makeHarness({ paired: false, app: new FakeApp({ code: "CODE-1" }) });
    harness.browser.addTab({ id: 1, url: "https://shop.example/cart", title: "Cart", active: true });
    await harness.controller.start();
    await settle();
    let state = await harness.controller.popupState();
    expect(state.link.paired).toBe(false);
    expect(state.link.connected).toBe(false);
    expect(state.activeTab?.tab).toBe(1);
    expect(state.activeTab?.canHandOver).toBe(true);

    await harness.controller.pair("CODE-1");
    await waitFor(() => harness.controller.status().connected);
    await settle();
    state = await harness.controller.popupState();
    expect(state.link).toEqual({ paired: true, connected: true, port: 47110 });
    expect(state.activeTab?.handed).toBe(false);

    const handed = await harness.controller.handOverTab(1);
    await settle();
    expect(handed).toMatchObject({ tab: 1, address: "https://shop.example/cart", title: "Cart", visible: true, width: 800, height: 600 });
    expect(harness.browser.badges.get(1)).toBe("on");
    expect(harness.browser.tabGroups.get(1)).toBeDefined();
    const group = [...harness.browser.groups.values()].find((entry) => entry.title === "Ghosthands");
    expect(group).toBeDefined();
    expect(harness.browser.tabGroups.get(1)).toBe(group?.id);
    expect(harness.browser.scriptCalls.some((call) => call.injection.files.includes("content.js"))).toBe(true);
    expect(harness.browser.session.data.get(HANDED_IDS_KEY)).toEqual([1]);

    await waitFor(() => tabMessages(harness).length > 0);
    expect(lastTabs(harness)).toEqual([handed]);
    state = await harness.controller.popupState();
    expect(state.activeTab?.handed).toBe(true);
    expect(state.handed).toEqual([handed]);
    harness.controller.stop();
  });

  it("refuses non-http pages and web stores, and refuses tabs that are not handed over", async () => {
    const harness = makeHarness();
    await startConnected(harness);
    const refusedUrls: { id: number; url: string }[] = [
      { id: 1, url: "chrome://settings" },
      { id: 2, url: "file:///C:/Windows/win.ini" },
      { id: 3, url: "https://chromewebstore.google.com/detail/x" },
      { id: 4, url: "https://chrome.google.com/webstore/category" },
      { id: 5, url: "https://microsoftedge.microsoft.com/addons/detail/x" },
      { id: 6, url: "https://addons.mozilla.org/en-US/firefox/" },
      { id: 7, url: "data:text/html,hi" },
    ];
    for (const item of refusedUrls) {
      harness.browser.addTab({ id: item.id, url: item.url, active: item.id === 1 });
      await expect(harness.controller.handOverTab(item.id)).rejects.toThrow(/only http and https|store/i);
      expect(harness.browser.badges.has(item.id)).toBe(false);
      expect(harness.browser.session.data.has(HANDED_IDS_KEY)).toBe(false);
    }

    const response = await sendRequest(harness, { kind: "cdp", id: 1, tab: 99, method: "Runtime.evaluate", params: {} });
    expect(response.kind).toBe("error");
    expect(String(response.message)).toContain("isn't handed over");
    expect(harness.browser.debuggerCalls.attach).toHaveLength(0);

    harness.browser.addTab({ id: 10, url: "http://127.0.0.1:8080/page", title: "Local", active: true });
    await harness.controller.handOverTab(10);
    await settle();
    const notAllowed = await sendRequest(harness, { kind: "cdp", id: 2, tab: 10, method: "Network.getCookies", params: {} });
    expect(notAllowed.kind).toBe("error");
    expect(String(notAllowed.message)).toContain("not allowed");
    expect(harness.browser.debuggerCalls.attach).toHaveLength(0);
    harness.controller.stop();
  });

  it("opens an agent tab, allows closing only tabs Ghosthands opened, and takes tabs back", async () => {
    const harness = makeHarness();
    harness.browser.addTab({ id: 1, url: "https://example.com/", title: "Example", active: true });
    await startConnected(harness);

    const opened = await sendRequest(harness, { kind: "open", id: 20 });
    expect(opened.kind).toBe("answer");
    const openedTab = opened.result as HandedTab;
    expect(openedTab.tab).toBeGreaterThan(1);
    expect(openedTab.address).toBe("about:blank");
    expect(harness.browser.session.data.get(OPENED_IDS_KEY)).toEqual([openedTab.tab]);
    expect(harness.browser.badges.get(openedTab.tab)).toBe("on");

    await harness.controller.handOverTab(1);
    await settle();
    const refusedClose = await sendRequest(harness, { kind: "close", id: 21, tab: 1 });
    expect(refusedClose.kind).toBe("error");
    expect(String(refusedClose.message)).toContain("didn't open");
    expect(harness.browser.tabsMap.has(1)).toBe(true);

    const closed = await sendRequest(harness, { kind: "close", id: 22, tab: openedTab.tab });
    expect(closed.kind).toBe("answer");
    expect(harness.browser.tabsMap.has(openedTab.tab)).toBe(false);
    expect(harness.browser.badges.has(openedTab.tab)).toBe(false);

    await sendRequest(harness, { kind: "cdp", id: 23, tab: 1, method: "Runtime.evaluate", params: { expression: "1" } });
    expect(harness.browser.attachedTabs.has(1)).toBe(true);
    await harness.controller.takeBackTab(1, true);
    await settle();
    expect(harness.browser.attachedTabs.has(1)).toBe(false);
    expect(harness.browser.badges.has(1)).toBe(false);
    expect(harness.browser.tabGroups.has(1)).toBe(false);
    expect(harness.browser.session.data.get(HANDED_IDS_KEY)).toEqual([]);
    expect(sentMessages(harness).some((entry) => isRecord(entry) && entry.kind === "detached" && entry.tab === 1)).toBe(true);
    const afterTakeBack = await sendRequest(harness, { kind: "cdp", id: 24, tab: 1, method: "Runtime.evaluate", params: {} });
    expect(afterTakeBack.kind).toBe("error");
    harness.controller.stop();
  });
});

describe("CDP over chrome.debugger", () => {
  it("attaches once, passes allowed methods and session ids through, and includes file inputs", async () => {
    const harness = makeHarness();
    harness.browser.addTab({ id: 1, url: "https://example.com/", title: "Example", active: true });
    await startConnected(harness);
    await harness.controller.handOverTab(1);
    await settle();

    const first = await sendRequest(harness, {
      kind: "cdp",
      id: 1,
      tab: 1,
      method: "Runtime.evaluate",
      params: { expression: "1 + 1" },
    });
    expect(first.kind).toBe("answer");
    expect(harness.browser.debuggerCalls.attach).toHaveLength(1);
    expect(harness.browser.debuggerCalls.commands[0]?.method).toBe("Runtime.evaluate");

    const second = await sendRequest(harness, {
      kind: "cdp",
      id: 2,
      tab: 1,
      method: "DOM.setFileInputFiles",
      params: { files: ["C:\\tmp\\photo.png"], nodeId: 12 },
      sessionId: "child-session-7",
    });
    expect(second.kind).toBe("answer");
    expect(harness.browser.debuggerCalls.attach).toHaveLength(1);
    const command = harness.browser.debuggerCalls.commands[1];
    expect(command?.method).toBe("DOM.setFileInputFiles");
    expect(command?.params).toEqual({ files: ["C:\\tmp\\photo.png"], nodeId: 12 });
    expect(command?.sessionId).toBe("child-session-7");

    const badNav = await sendRequest(harness, {
      kind: "cdp",
      id: 3,
      tab: 1,
      method: "Page.navigate",
      params: { url: "file:///C:/Windows/win.ini" },
    });
    expect(badNav.kind).toBe("error");
    expect(harness.browser.debuggerCalls.commands).toHaveLength(2);
    harness.controller.stop();
  });

  it("forwards debugger events only for handed-over tabs, and reports when Chrome ends a session", async () => {
    const harness = makeHarness();
    harness.browser.addTab({ id: 1, url: "https://example.com/", title: "Example", active: true });
    harness.browser.addTab({ id: 2, url: "https://example.org/", title: "Other", active: false });
    await startConnected(harness);
    await harness.controller.handOverTab(1);
    await settle();

    await harness.controller.handleDebuggerEvent({ tabId: 1 }, "Page.frameNavigated", { frame: { id: "1" } }, "session-1");
    await harness.controller.handleDebuggerEvent({ tabId: 2 }, "Page.frameNavigated", { frame: { id: "2" } });
    await settle();
    const events = sentMessages(harness).filter((entry): entry is Record<string, unknown> => isRecord(entry) && entry.kind === "event");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: "event", tab: 1, method: "Page.frameNavigated", sessionId: "session-1" });

    await harness.controller.handleDebuggerDetach({ tabId: 1 }, "canceled_by_user");
    await settle();
    expect(sentMessages(harness).some((entry) => isRecord(entry) && entry.kind === "detached" && entry.tab === 1)).toBe(true);
    expect(harness.browser.session.data.get(HANDED_IDS_KEY)).toEqual([]);
    expect(harness.browser.badges.has(1)).toBe(false);
    expect(harness.browser.tabGroups.has(1)).toBe(false);
    harness.controller.stop();
  });

  it("detaches on release, on close and when the link is lost, keeping the tab handed over", async () => {
    const harness = makeHarness();
    harness.browser.addTab({ id: 1, url: "https://example.com/", title: "Example", active: true });
    await startConnected(harness);
    await harness.controller.handOverTab(1);
    await sendRequest(harness, { kind: "cdp", id: 1, tab: 1, method: "Runtime.evaluate", params: { expression: "1" } });
    expect(harness.browser.attachedTabs.has(1)).toBe(true);

    harness.pairs[0]?.linkTest.close();
    await waitFor(() => !harness.browser.attachedTabs.has(1));
    expect(harness.controller.status().connected).toBe(false);
    expect(harness.browser.session.data.get(HANDED_IDS_KEY)).toEqual([1]);
    expect(harness.browser.badges.get(1)).toBe("on");

    harness.browser.timers.advance(1_000);
    await waitFor(() => harness.controller.status().connected);
    await settle();
    const released = await sendRequest(harness, { kind: "release", id: 2, tab: 1 });
    expect(released.kind).toBe("answer");
    expect(harness.browser.session.data.get(HANDED_IDS_KEY)).toEqual([]);
    harness.controller.stop();
  });

  it("shows a handed tab and its window", async () => {
    const harness = makeHarness();
    harness.browser.addTab({ id: 1, url: "https://example.com/", title: "Example", active: true });
    harness.browser.addTab({ id: 2, url: "https://example.org/", title: "Other", active: false });
    await startConnected(harness);
    await harness.controller.handOverTab(1);
    await harness.controller.handOverTab(2);
    harness.browser.minimize(1);
    harness.browser.setActive(1);
    const shown = await sendRequest(harness, { kind: "show", id: 5, tab: 2 });
    expect(shown.kind).toBe("answer");
    expect(harness.browser.tabsMap.get(2)?.active).toBe(true);
    expect(harness.browser.windowsMap.get(1)?.state).toBe("normal");
    harness.controller.stop();
  });
});

describe("tab list changes", () => {
  it("keeps visible, title, address and sizes right when tabs, windows and sizes change", async () => {
    const harness = makeHarness();
    harness.browser.addTab({ id: 1, url: "https://one.example/", title: "One", active: true, width: 800, height: 600 });
    harness.browser.addTab({ id: 2, url: "https://two.example/", title: "Two", active: false, width: 800, height: 600 });
    await startConnected(harness);
    await harness.controller.handOverTab(1);
    await harness.controller.handOverTab(2);
    await settle();
    expect(lastTabs(harness)).toMatchObject([
      { tab: 1, visible: true, width: 800, height: 600 },
      { tab: 2, visible: false },
    ]);

    harness.browser.setActive(2);
    await harness.controller.handleTabActivated(2);
    await settle();
    expect(lastTabs(harness)).toMatchObject([
      { tab: 1, visible: false },
      { tab: 2, visible: true },
    ]);

    harness.browser.minimize(1);
    await harness.controller.handleWindowChanged();
    await settle();
    expect(lastTabs(harness).every((tab) => !tab.visible)).toBe(true);

    harness.browser.restore(1);
    harness.browser.setTabSize(2, 1024, 768);
    harness.browser.addTab({ id: 3, url: "https://three.example/", title: "Three", active: false, width: 400, height: 300 });
    await harness.controller.handleWindowChanged();
    await settle();
    expect(lastTabs(harness)).toMatchObject([
      { tab: 1, visible: false },
      { tab: 2, visible: true, width: 1024, height: 768 },
    ]);

    const tab = harness.browser.tabsMap.get(2);
    if (tab !== undefined) {
      tab.title = "Two changed";
      tab.url = "https://two.example/next";
    }
    await harness.controller.handleTabUpdated(2, { status: "complete" });
    await settle();
    expect(lastTabs(harness)[1]).toMatchObject({ tab: 2, title: "Two changed", address: "https://two.example/next" });
    harness.controller.stop();
  });

  it("drops a handed tab that navigates to a blocked page", async () => {
    const harness = makeHarness();
    harness.browser.addTab({ id: 1, url: "https://example.com/", title: "Example", active: true });
    await startConnected(harness);
    await harness.controller.handOverTab(1);
    await settle();
    const tab = harness.browser.tabsMap.get(1);
    if (tab !== undefined) tab.url = "chrome://settings";
    await harness.controller.handleTabUpdated(1, { url: "chrome://settings" });
    await settle();
    expect(harness.browser.session.data.get(HANDED_IDS_KEY)).toEqual([]);
    expect(harness.browser.badges.has(1)).toBe(false);
    expect(harness.browser.tabGroups.has(1)).toBe(false);
    expect(lastTabs(harness)).toEqual([]);
    harness.controller.stop();
  });
});

describe("restoring and user input", () => {
  it("restores the tabs the user handed over after the worker stops, but not the agent's own", async () => {
    const browser = new FakeBrowser();
    const app = new FakeApp();
    browser.local.data.set(SECRET_KEY, app.secret);
    browser.local.data.set(ID_KEY, app.id);
    browser.session.data.set(HANDED_IDS_KEY, [1, 2, 99]);
    browser.session.data.set(OPENED_IDS_KEY, [2, 99]);
    browser.addTab({ id: 1, url: "https://one.example/", title: "One", active: true });
    browser.addTab({ id: 2, url: "https://two.example/", title: "Two", active: false });
    const harness = makeHarness({ browser, app });
    await startConnected(harness);
    await waitFor(() => tabMessages(harness).length > 0);
    expect(harness.browser.session.data.get(HANDED_IDS_KEY)).toEqual([1]);
    expect(harness.browser.session.data.get(OPENED_IDS_KEY)).toEqual([]);
    expect(lastTabs(harness).map((tab) => tab.tab)).toEqual([1]);
    expect(harness.browser.badges.get(1)).toBe("on");
    expect(harness.browser.badges.get(2)).not.toBe("on");
    expect(harness.browser.scriptCalls.filter((call) => call.injection.files.includes("content.js")).length).toBeGreaterThanOrEqual(1);
    harness.controller.stop();
  });

  it("reports trusted user activity at most every 200 ms and drops it during and 150 ms after a request", async () => {
    const harness = makeHarness();
    harness.browser.addTab({ id: 1, url: "https://example.com/", title: "Example", active: true });
    await startConnected(harness);
    await harness.controller.handOverTab(1);
    await settle();
    const userCount = (): number =>
      harness.app.received.filter((entry) => isRecord(entry) && entry.kind === "user" && entry.tab === 1).length;

    await harness.controller.handleUserInput(1);
    await settle();
    expect(userCount()).toBe(1);
    await harness.controller.handleUserInput(1);
    await settle();
    expect(userCount()).toBe(1);
    harness.browser.timers.advance(200);
    await harness.controller.handleUserInput(1);
    await settle();
    expect(userCount()).toBe(2);

    harness.browser.timers.advance(200);
    let releaseCommand: (() => void) | undefined;
    harness.browser.onSendCommand = () =>
      new Promise((resolve) => {
        releaseCommand = () => resolve({ ok: true });
      });
    const requestPromise = sendRequest(harness, {
      kind: "cdp",
      id: 50,
      tab: 1,
      method: "Input.insertText",
      params: { text: "1" },
    });
    await waitFor(() => harness.browser.debuggerCalls.commands.length > 0 && releaseCommand !== undefined);
    await harness.controller.handleUserInput(1);
    await settle();
    expect(userCount()).toBe(2);
    releaseCommand?.();
    await requestPromise;
    await settle();

    harness.browser.timers.advance(149);
    await harness.controller.handleUserInput(1);
    await settle();
    expect(userCount()).toBe(2);
    harness.browser.timers.advance(1);
    await harness.controller.handleUserInput(1);
    await settle();
    expect(userCount()).toBe(3);
    harness.controller.stop();
  });
});

describe("Firefox page requests and agent cursor", () => {
  it("puts page.js in the top frame only when nobody answers there, and asks that frame, answering with its result", async () => {
    const harness = makeHarness({
      browserKind: "firefox",
      browserOptions: { withDebugger: false, withTabGroups: false },
    });
    harness.browser.addTab({ id: 1, url: "https://example.com/", title: "Example", active: true });
    await startConnected(harness);
    await harness.controller.handOverTab(1);
    await settle();
    expect(harness.browser.tabGroups.has(1)).toBe(false);
    expect(harness.browser.badges.get(1)).toBe("on");

    const asked: unknown[] = [];
    harness.browser.onSendMessage = (_tabId, message, _options) => {
      if (!isRecord(message) || !isRecord(message.ghosthands)) return { ok: true, result: null };
      if (!harness.browser.scriptCalls.some((call) => call.injection.files.includes("page.js"))) return undefined;
      asked.push(message.ghosthands.do);
      if (message.ghosthands.do === "click") return undefined;
      if (isRecord(message) && isRecord(message.ghosthands) && message.ghosthands.do === "look") {
        return { ok: true, result: { document: "d1", changes: 0, loading: false, title: "Example", nodes: [] } };
      }
      if (isRecord(message) && isRecord(message.ghosthands) && message.ghosthands.do === "state") {
        return { ok: false, stale: true, message: "gone" };
      }
      return { ok: true, result: null };
    };
    const looked = await sendRequest(harness, { kind: "page", id: 30, tab: 1, ask: { do: "look" } });
    expect(looked.kind).toBe("answer");
    expect(looked.result).toMatchObject({ document: "d1", nodes: [] });
    expect(harness.browser.scriptCalls.some((call) => call.injection.files.includes("page.js") && call.injection.target.frameIds?.join() === "0" && call.injection.injectImmediately === true)).toBe(true);
    const pageMessage = harness.browser.sentTabMessages.find(
      (entry) => isRecord(entry.message) && "ghosthands" in entry.message,
    );
    expect(pageMessage?.tabId).toBe(1);
    expect(pageMessage?.options).toEqual({ frameId: 0 });

    const stale = await sendRequest(harness, { kind: "page", id: 31, tab: 1, ask: { do: "state" } });
    expect(stale.kind).toBe("error");
    expect(stale).toMatchObject({ message: "gone", stale: true });
    expect(harness.browser.scriptCalls.filter((call) => call.injection.files.includes("page.js"))).toHaveLength(1);

    // Nobody knows whether a click without an answer ran, so it is never sent again.
    asked.length = 0;
    const click = await sendRequest(harness, { kind: "page", id: 32, tab: 1, ask: { do: "click", document: "d1", key: 1, role: "button", name: "Go" } });
    expect(click).toMatchObject({ kind: "error", lost: true });
    expect(asked).toEqual(["state", "click"]);

    const chromeHarness = makeHarness();
    chromeHarness.browser.addTab({ id: 1, url: "https://example.com/", title: "Example", active: true });
    await startConnected(chromeHarness);
    await chromeHarness.controller.handOverTab(1);
    const refused = await sendRequest(chromeHarness, { kind: "page", id: 32, tab: 1, ask: { do: "look" } });
    expect(refused.kind).toBe("error");
    expect(String(refused.message)).toContain("only for Firefox");
    chromeHarness.controller.stop();
    harness.controller.stop();
  });

  it("sends the cursor to the top frame and removes it without a place", async () => {
    const harness = makeHarness();
    harness.browser.addTab({ id: 1, url: "https://example.com/", title: "Example", active: true });
    await startConnected(harness);
    await harness.controller.handOverTab(1);
    await settle();

    const shown = await sendRequest(harness, {
      kind: "cursor",
      id: 40,
      tab: 1,
      at: { x: 12.4, y: 34.6 },
      label: "agent-1",
      color: "#7cf2c4",
    });
    expect(shown.kind).toBe("answer");
    const cursorSend = harness.browser.sentTabMessages.find(
      (entry) => isRecord(entry.message) && entry.message.ghosthandsInternal === "cursor" && !("clear" in entry.message),
    );
    expect(cursorSend?.options).toEqual({ frameId: 0 });
    expect(cursorSend?.message).toMatchObject({
      ghosthandsInternal: "cursor",
      at: { x: 12.4, y: 34.6 },
      label: "agent-1",
      color: "#7cf2c4",
    });

    const dressed = await sendRequest(harness, {
      kind: "cursor",
      id: 42,
      tab: 1,
      at: { x: 1, y: 2 },
      label: "agent-1",
      color: "#ffc65c",
      look: { hat: "crown", face: "happy" },
    });
    expect(dressed.kind).toBe("answer");
    const dressedSend = harness.browser.sentTabMessages
      .toReversed()
      .find((entry) => isRecord(entry.message) && entry.message.ghosthandsInternal === "cursor" && "at" in entry.message);
    expect(dressedSend?.message).toMatchObject({ look: { hat: "crown", face: "happy" } });

    const hidden = await sendRequest(harness, { kind: "cursor", id: 41, tab: 1, label: "agent-1", color: "#7cf2c4" });
    expect(hidden.kind).toBe("answer");
    const clearSend = harness.browser.sentTabMessages
      .toReversed()
      .find((entry) => isRecord(entry.message) && entry.message.ghosthandsInternal === "cursor" && !("at" in entry.message));
    expect(clearSend?.message).not.toHaveProperty("at");
    harness.controller.stop();
  });
});
