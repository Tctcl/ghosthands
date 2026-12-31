import type { BrowserInput, BrowserTab } from "../../../shared/browsers.js";
import type { ReadBatch, ReadResult } from "../../../shared/extract/types.js";
import type { Action, ActionBatch, ActResult, DialogEvent, FrameSink, Observation, ObserveRequest, Session, StepResult, StopStream, StreamKind } from "../contract.js";
import { siteOf } from "./address.js";
import { Downloads } from "./downloads.js";
import type { RunningBrowser } from "./launch.js";
import type { CdpEvent } from "./pipe.js";
import { BrowserSession, type BrowserElementInfo } from "./session.js";

/** More are closed at once, so a page can't open windows without end. */
export const MAX_TABS = 8;
/** How long a tab that a page asked for may take to appear. */
const APPEAR_MS = 1_500;

interface Tab {
  readonly id: number;
  readonly targetId: string;
  readonly session: BrowserSession;
  /** The tab that opened it. It comes back to the front when this one closes, as after a sign-in. */
  readonly openedBy: number | undefined;
}

type TabAction = Extract<Action, { readonly do: "tab" | "close_tab" }>;
const isTabAction = (action: Action): action is TabAction => action.do === "tab" || action.do === "close_tab";
const OTHER_TAB = "Another tab is in front now. Look at the new state.";

/**
 * The tabs of one browser. Only the one in front is shown to the user, so agents can only see and use that one.
 * The others go on running, because a page often waits for the window it opened.
 */
export class BrowserTabs implements Session {
  private readonly tabs = new Map<number, Tab>();
  private front = 0;
  private lastId = 0;
  /** Tabs on their way. */
  private readonly opening = new Map<string, Promise<void>>();
  private asked = 0;
  private came = 0;
  private sink: FrameSink | undefined;
  private stopStream: StopStream | undefined;
  private readonly dialogListeners = new Set<(event: DialogEvent) => void>();
  private readonly tabListeners = new Set<(tabs: readonly BrowserTab[]) => void>();
  private readonly stops: (() => void)[] = [];
  private closing = false;
  private readonly downloads: Downloads;

  private constructor(
    private readonly browser: RunningBrowser,
    private readonly atClose: () => Promise<void>,
  ) {
    this.downloads = new Downloads(browser.cdp, browser.downloads, (frameId, text) =>
      ([...this.tabs.values()].find(({ session }) => session.holds(frameId)) ?? this.tabs.get(this.front))?.session.note(text),
    );
  }

  static async attach(browser: RunningBrowser, targetId: string, atClose: () => Promise<void>): Promise<BrowserTabs> {
    const tabs = new BrowserTabs(browser, atClose);
    await tabs.add(targetId, undefined);
    tabs.stops.push(browser.cdp.onEvent((event) => tabs.handle(event)));
    if (browser.own === undefined) {
      await tabs.downloads.start();
      await browser.cdp.send("Target.setDiscoverTargets", { discover: true });
    }
    return tabs;
  }

  list(): readonly BrowserTab[] {
    return [...this.tabs.values()].map(({ id, session }) => ({ id, site: siteOf(session.address()) ?? "empty page", front: id === this.front }));
  }

  onTabs(listener: (tabs: readonly BrowserTab[]) => void): void {
    this.tabListeners.add(listener);
  }

  connected(): boolean {
    return !this.closing && this.tabs.get(this.front)?.session.connected() === true;
  }

  scope(): string | undefined {
    const tab = this.tabs.get(this.front);
    return tab === undefined ? undefined : siteOf(tab.session.address());
  }

  address(): string | undefined {
    return this.tabs.get(this.front)?.session.address();
  }

  /** The protocol session of the tab in front, for recording its picture in a test take. */
  takeSession(): string {
    return this.current().session.takeSession();
  }

  async observe(request: ObserveRequest): Promise<Observation> {
    await this.arrived();
    return this.withTabs(await this.current().session.observe(request));
  }

  async read(batch: ReadBatch, signal: AbortSignal): Promise<ReadResult> {
    await this.arrived();
    const session = this.current().session;
    if (session.read === undefined) throw new Error("This browser can't read pages.");
    const result = await session.read(batch, signal);
    await this.arrived();
    return result;
  }

  async act(batch: ActionBatch, signal: AbortSignal): Promise<ActResult> {
    const tab = [...this.tabs.values()].find(({ session }) => session.knows(batch.stateId));
    if (tab === undefined) return { steps: [{ outcome: "refused", message: "This browser doesn't know that state, or its tab is closed. Look again." }] };
    if (tab.id !== this.front) return { steps: [{ outcome: "stale", message: OTHER_TAB }], observation: await this.observe({}) };

    const at = batch.actions.findIndex(isTabAction);
    const before = at < 0 ? batch.actions : batch.actions.slice(0, at);
    const result: ActResult = before.length === 0 ? { steps: [] } : await tab.session.act({ ...batch, actions: before }, signal);
    await this.arrived();
    await this.downloads.rest(APPEAR_MS);
    const finished = result.steps.length === before.length && result.steps.every(({ outcome }) => outcome === "done") && result.stopped === undefined;
    const action = batch.actions[at];
    if (action !== undefined && isTabAction(action) && finished && tab.id === this.front && !signal.aborted) {
      const step = await this.turn(action, at, batch.onStep, signal);
      batch.onResult?.(at, step);
      const steps = [...result.steps, step];
      if (!this.connected() || signal.aborted) return { steps };
      const rest = at < batch.actions.length - 1 && step.outcome === "done" ? { stopped: "Another tab is in front, so the rest was not done." } : {};
      return { steps, ...(await this.lookAtFront(signal)), ...rest };
    }
    if (tab.id === this.front) {
      if (result.observation === undefined) return result;
      const events = [...(result.observation.events ?? []), ...tab.session.newsAfter(result.observation.stateId)];
      return { ...result, observation: this.withTabs(events.length === 0 ? result.observation : { ...result.observation, events }) };
    }
    if (!this.connected() || signal.aborted || result.steps.at(-1)?.outcome === "unknown") return { steps: result.steps };
    const left = batch.actions.length > result.steps.length && result.steps.every(({ outcome }) => outcome === "done");
    return { steps: result.steps, ...(await this.lookAtFront(signal)), ...(left ? { stopped: "Another tab came to the front, so the rest was not done." } : {}) };
  }

  stream(kind: StreamKind, sink: FrameSink): StopStream {
    if (kind !== "picture") return () => undefined;
    this.sink = sink;
    this.restream();
    return () => {
      if (this.sink !== sink) return;
      this.sink = undefined;
      this.restream();
    };
  }

  async releaseAll(): Promise<void> {
    await Promise.all([...this.tabs.values()].map(({ session }) => session.releaseAll()));
  }

  onDialog(listener: (event: DialogEvent) => void): void {
    this.dialogListeners.add(listener);
  }

  async cancelDialog(by: "paused" | "left"): Promise<void> {
    await this.tabs.get(this.front)?.session.cancelDialog(by);
  }

  async input(input: BrowserInput): Promise<void> {
    if (input.kind !== "tab") return this.tabs.get(this.front)?.session.input(input);
    if (!this.tabs.has(input.tab)) return;
    if (input.action === "show") await this.show(input.tab);
    else if (this.tabs.size > 1) await this.end(input.tab);
  }

  async selected(): Promise<string> {
    return (await this.tabs.get(this.front)?.session.selected()) ?? "";
  }

  async describeAt(point: { readonly x: number; readonly y: number }): Promise<BrowserElementInfo | undefined> {
    return this.tabs.get(this.front)?.session.describeAt(point);
  }

  async describeFocused(): Promise<BrowserElementInfo | undefined> {
    return this.tabs.get(this.front)?.session.describeFocused();
  }

  async close(): Promise<void> {
    this.closing = true;
    this.sink = undefined;
    for (const stop of this.stops) stop();
    await Promise.allSettled([this.downloads.stop(), ...this.opening.values()]);
    await Promise.allSettled([...this.tabs.values()].map(({ session }) => session.close()));
    this.tabs.clear();
    await this.atClose();
  }

  private current(): Tab {
    const tab = this.tabs.get(this.front);
    if (tab === undefined) throw new Error("The browser has no open tab.");
    return tab;
  }

  private withTabs(seen: Observation): Observation {
    return this.tabs.size < 2 ? seen : { ...seen, tabs: this.list() };
  }

  private async lookAtFront(signal: AbortSignal): Promise<Pick<ActResult, "observation">> {
    const { session } = this.current();
    const settled = await session.rest(signal);
    // Without a picture of what came to the front, the agent looks by itself.
    const observation = await session.observe({}).catch(() => undefined);
    return observation === undefined ? {} : { observation: this.withTabs({ ...observation, settled }) };
  }

  private async turn(action: TabAction, index: number, onStep: ActionBatch["onStep"], signal: AbortSignal): Promise<StepResult> {
    const tab = this.tabs.get(action.tab);
    if (tab === undefined) return { outcome: "stale", message: `There is no tab ${action.tab} any more. Look at the new state.` };
    if (action.do === "close_tab" && this.tabs.size === 1) return { outcome: "refused", message: "This is the last tab. Use browser_close to close the browser." };
    const place = (): string | undefined => siteOf(tab.session.address());
    const scope = place();
    try {
      await onStep({ index, ...(scope === undefined ? {} : { scope }) });
    } catch (error) {
      return { outcome: "refused", message: error instanceof Error ? error.message : "Not allowed." };
    }
    if (signal.aborted) return { outcome: "held" };
    // The user may have taken a minute to answer, and the tab didn't wait.
    if (!this.tabs.has(tab.id) || place() !== scope) return { outcome: "stale", message: "That tab changed or is gone. Look at the new state." };
    if (action.do === "tab") await this.show(tab.id);
    else await this.end(tab.id);
    return { outcome: "done" };
  }

  // ---- Coming and going ----

  /** Waits for tabs that a page has just asked for or closed. */
  private async arrived(): Promise<void> {
    const end = Date.now() + APPEAR_MS;
    // A tab that closed itself makes room for the one behind it.
    while (this.tabs.size > 1 && !this.connected() && Date.now() < end) await new Promise((resolve) => void setTimeout(resolve, 20));
    while (this.asked > this.came && Date.now() < end) await new Promise((resolve) => void setTimeout(resolve, 20));
    this.asked = this.came;
    while (this.opening.size > 0) await Promise.allSettled(this.opening.values());
  }

  private handle(event: CdpEvent): void {
    this.downloads.handle(event);
    const { method, params } = event;
    if (method === "Target.targetDestroyed") {
      const tab = [...this.tabs.values()].find(({ targetId }) => targetId === params["targetId"]);
      if (tab !== undefined) this.gone(tab);
      return;
    }
    if (method === "Target.targetInfoChanged") return this.tell();
    if (method !== "Target.targetCreated") return;
    const { targetId, type, openerId } = params["targetInfo"] as { readonly targetId: string; readonly type: string; readonly openerId?: string };
    const known = [...this.tabs.values()].some((tab) => tab.targetId === targetId);
    if (type !== "page" || known || this.opening.has(targetId)) return;
    this.came += 1;
    const opener = [...this.tabs.values()].find((tab) => tab.targetId === openerId);
    if (this.closing || this.tabs.size + this.opening.size >= MAX_TABS) {
      (opener ?? this.tabs.get(this.front))?.session.note(`A new tab was closed at once, because ${MAX_TABS} are open.`);
      void this.browser.cdp.send("Target.closeTarget", { targetId }).catch(() => undefined);
      return;
    }
    const coming = this.add(targetId, opener?.id)
      // It closed again before it could be used.
      .catch(() => void this.browser.cdp.send("Target.closeTarget", { targetId }).catch(() => undefined))
      .finally(() => this.opening.delete(targetId));
    this.opening.set(targetId, coming);
  }

  private async add(targetId: string, openedBy: number | undefined): Promise<void> {
    const session = await BrowserSession.attach(this.browser, targetId, {
      atClose: () => Promise.resolve(),
      onWindow: () => void (this.asked += 1),
    });
    if (this.closing) return session.close();
    this.lastId += 1;
    const id = this.lastId;
    session.onDialog((event) => {
      if (id === this.front) for (const listener of this.dialogListeners) listener(event);
    });
    this.tabs.set(id, { id, targetId, session, openedBy });
    // Only the page the user sees may bring up another one. A tab in the background stays there.
    if (openedBy === undefined ? this.tabs.size === 1 : openedBy === this.front) await this.show(id);
    else {
      session.setFront(false);
      this.tell();
    }
  }

  private async show(id: number): Promise<void> {
    if (id === this.front) return;
    const before = this.tabs.get(this.front);
    const next = this.tabs.get(id);
    if (next === undefined) return;
    // Its dialog can't be seen any more. While it is open, the tab would hang.
    if (before !== undefined) {
      await before.session.cancelDialog("left").catch(() => undefined);
      await before.session.releaseAll().catch(() => undefined);
      if (!this.tabs.has(id)) return;
      before.session.setFront(false);
    }
    this.front = id;
    next.session.setFront(true);
    this.restream();
    this.tell();
    await next.session.toFront().catch(() => undefined);
  }

  private async end(id: number): Promise<void> {
    const tab = this.tabs.get(id);
    if (tab === undefined) return;
    await tab.session.cancelDialog("left").catch(() => undefined);
    await this.browser.cdp.send("Target.closeTarget", { targetId: tab.targetId }).catch(() => undefined);
    this.gone(tab);
  }

  private gone(tab: Tab): void {
    if (!this.tabs.delete(tab.id)) return;
    void tab.session.close().catch(() => undefined);
    if (tab.id === this.front) {
      const next = this.tabs.get(tab.openedBy ?? 0) ?? [...this.tabs.values()].at(-1);
      if (next !== undefined) {
        next.session.note("The tab in front closed. This one is in front now.");
        void this.show(next.id);
      }
    }
    this.tell();
  }

  private restream(): void {
    this.stopStream?.();
    this.stopStream = undefined;
    if (this.sink !== undefined) this.stopStream = this.tabs.get(this.front)?.session.stream("picture", this.sink);
  }

  private tell(): void {
    for (const listener of this.tabListeners) listener(this.list());
  }
}
