import { randomUUID } from "node:crypto";
import type { Point } from "../../../shared/geometry.js";
import type {
  Action,
  ActionBatch,
  ActResult,
  Element,
  FrameSink,
  Observation,
  ObserveRequest,
  Session,
  Step,
  StepResult,
  StopStream,
  StreamKind,
} from "../contract.js";
import { blockedPlace, refusedAddress, shortAddress, siteOf } from "./address.js";
import { KEY_NAMES, parseKey } from "./keys.js";
import { VIEW, type RunningBrowser } from "./launch.js";
import { ConnectionLost, type CdpEvent } from "./pipe.js";
import {
  changesText,
  describeAx,
  elementOf,
  FIELDS,
  flatten,
  fullText,
  isSecretField,
  lineOf,
  type AxNode,
  type Item,
} from "./snapshot.js";

/** A page or a frame in it. Frames from other sites run in a process, and so a protocol session, of their own. */
interface FrameInfo {
  readonly id: string;
  readonly parentId: string | undefined;
  readonly sessionId: string;
  readonly loaderId: string;
  readonly url: string;
}

interface CdpFrame {
  readonly id: string;
  readonly parentId?: string;
  readonly loaderId: string;
  readonly url: string;
}
interface CdpFrameTree {
  readonly frame: CdpFrame;
  readonly childFrames?: readonly CdpFrameTree[];
}

interface State {
  readonly id: string;
  readonly loaderId: string;
  /** What the agent has seen, by number. */
  readonly seen: ReadonlyMap<number, Item>;
  /** Every line of the page, to tell what changed. */
  readonly lines: ReadonlyMap<number, string>;
  readonly events: number;
}

/** What is about to be sent, checked and ready. */
interface Prepared {
  readonly step: Omit<Step, "index">;
  /** Runs `sent` right before the first input. */
  readonly send: (sent: () => void, signal: AbortSignal) => Promise<void>;
}

/** An end that is certain: nothing was sent, or it surely didn't work. */
class Failed extends Error {
  constructor(
    readonly outcome: "stale" | "failed" | "refused",
    message: string,
  ) {
    super(message);
  }
}

const QUIET_MS = 120;
const SETTLE_MS = 3_000;
const LOAD_MS = 10_000;
const MAX_WAIT_MS = 30_000;
const KEPT_STATES = 64;
const KEPT_EVENTS = 20;
const AROUND = 10;
const WORLD = "ghosthands";

/**
 * Counts changes that matter, in a world of its own that the page can't see or touch. Styles and classes are
 * left out, because an animation would never come to rest.
 */
const WATCH = `(() => {
  if (globalThis.count === undefined) {
    globalThis.count = 0;
    new MutationObserver((list) => { globalThis.count += list.length; }).observe(document, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ["disabled", "hidden", "open", "href", "src", "value", "aria-hidden", "aria-disabled", "aria-expanded", "aria-label", "aria-busy"],
    });
  }
  return globalThis.count + (document.readyState === "loading" ? " loading" : "");
})()`;

/** Whether pressing at the hit node reaches this element: it is inside it, or its label. */
const REACHES = `function (hit) {
  const wanted = this.nodeType === Node.TEXT_NODE ? this.parentElement : this;
  const labels = wanted?.labels ? [...wanted.labels] : [];
  for (let node = hit; node; node = node.assignedSlot ?? node.parentNode ?? node.host) {
    if (node === wanted || labels.includes(node)) return true;
  }
  return false;
}`;

/** The one action that isn't an input event: input can't reach the list that a <select> opens outside the page. */
const CHOOSE = `function (wanted) {
  if (!(this instanceof HTMLSelectElement)) return { error: "This isn't a simple list. Click it and then the entry." };
  const names = [...this.options].map((option) => option.label.trim());
  const at = [...this.options].findIndex((option, index) => !option.disabled && (names[index] === wanted || option.value === wanted));
  if (at < 0) return { error: "There is no such entry. It has: " + names.slice(0, 30).join(", ") };
  this.options[at].selected = true;
  this.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  this.dispatchEvent(new Event("change", { bubbles: true }));
  return {};
}`;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => void setTimeout(resolve, ms));
/** The page can't be shown to agents. What was done before still counts. */
class NotShown extends Error {}

const quote = (text: unknown): string => JSON.stringify(typeof text === "string" ? text.slice(0, 200) : "");

/** One tab of a browser that Ghosthands started. */
export class BrowserSession implements Session {
  private readonly frames = new Map<string, FrameInfo>();
  private readonly worlds = new Map<string, { readonly loaderId: string; readonly contextId: number }>();
  private readonly states = new Map<string, State>();
  private readonly refs = new Map<string, number>();
  /** Fields that were secret once. "Show password" turns one into a normal text field. */
  private readonly secrets = new Set<string>();
  private readonly events: string[] = [];
  private eventCount = 0;
  /** Two sessions can look at the same page, so its own ids don't tell them apart. */
  private readonly name = randomUUID();
  private lastState = 0;
  private lastRef = 0;
  private loading = false;
  /** Frames that got a process of their own and aren't connected yet. */
  private preparing = 0;
  /** Documents that came from this computer or a link-local address, whatever their name says. */
  private readonly banned = new Set<string>();
  private scrolled = false;
  private alive = true;
  private button: Point | undefined;
  private readonly keys = new Map<string, Readonly<Record<string, unknown>>>();
  private readonly stops: (() => void)[] = [];
  private streaming: FrameSink | undefined;

  private constructor(
    private readonly browser: RunningBrowser,
    private readonly targetId: string,
    private readonly sessionId: string,
    /** Closes the browser too, when this session started it. */
    private readonly atClose: () => Promise<void>,
  ) {}

  static async attach(browser: RunningBrowser, targetId: string, atClose: () => Promise<void>): Promise<BrowserSession> {
    const { sessionId } = await browser.cdp.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
    const session = new BrowserSession(browser, targetId, sessionId, atClose);
    session.stops.push(
      browser.cdp.onEvent((event) => session.handle(event)),
      browser.cdp.onClose(() => {
        session.alive = false;
      }),
    );
    await session.prepareTarget(sessionId);
    await session.page("Emulation.setDeviceMetricsOverride", { ...VIEW, deviceScaleFactor: 1, mobile: false });
    // Nothing may wait for a window that nobody sees.
    await session.page("Page.setInterceptFileChooserDialog", { enabled: true, cancel: true });
    await browser.cdp.send("Browser.setDownloadBehavior", { behavior: "deny", eventsEnabled: true });
    return session;
  }

  connected(): boolean {
    return this.alive && this.browser.cdp.open;
  }

  async observe(request: ObserveRequest): Promise<Observation> {
    const seen = await this.look(request.since, request.find);
    if (request.picture !== true) return seen.observation;
    if (seen.items.some((item) => item.exposed === true)) {
      return { ...seen.observation, events: [...(seen.observation.events ?? []), "No picture, because a secret field on this page shows its value."] };
    }
    if ([...this.frames.values()].some((frame) => this.banned.has(frame.loaderId))) {
      return { ...seen.observation, events: [...(seen.observation.events ?? []), "No picture, because a frame on this page can't be shown to agents."] };
    }
    const { data } = await this.page<{ data: string }>("Page.captureScreenshot", { format: "jpeg", quality: 60 });
    return { ...seen.observation, picture: { data: Buffer.from(data, "base64"), type: "image/jpeg" } };
  }

  async act(batch: ActionBatch, signal: AbortSignal): Promise<ActResult> {
    const state = this.states.get(batch.stateId);
    if (state === undefined) return { steps: [{ outcome: "refused", message: "This browser doesn't know that state." }] };
    const steps: StepResult[] = [];
    let stopped: string | undefined;
    for (const [index, action] of batch.actions.entries()) {
      const before = this.main();
      this.scrolled = false;
      const result = await this.one(state, action, index, batch.onStep, signal);
      steps.push(this.scrolled ? { ...result, scrolled: true } : result);
      if (result.outcome !== "done") break;
      if (index === batch.actions.length - 1 || signal.aborted) break;
      await this.settle(signal);
      stopped = this.moved(before, action);
      if (stopped !== undefined) break;
    }
    if (!this.connected() || signal.aborted || steps.at(-1)?.outcome === "unknown") return { steps };
    const settled = await this.settle(signal);
    const looked = await this.look(batch.stateId).catch((error: unknown) => {
      if (error instanceof NotShown) return error;
      throw error;
    });
    if (looked instanceof NotShown) return { steps, stopped: looked.message };
    const { observation } = looked;
    return { steps, observation: { ...observation, settled }, ...(stopped === undefined ? {} : { stopped }) };
  }

  stream(kind: StreamKind, sink: FrameSink): StopStream {
    if (kind !== "picture") return () => undefined;
    this.streaming = sink;
    void this.page("Page.startScreencast", { format: "jpeg", quality: 70, maxWidth: VIEW.width, maxHeight: VIEW.height }).catch(() => undefined);
    return () => {
      if (this.streaming !== sink) return;
      this.streaming = undefined;
      if (this.connected()) void this.page("Page.stopScreencast").catch(() => undefined);
    };
  }

  async releaseAll(): Promise<void> {
    const { button } = this;
    this.button = undefined;
    const keys = [...this.keys.values()];
    this.keys.clear();
    // Outside the page, so letting go doesn't finish the click.
    if (button !== undefined) await this.mouse("mouseReleased", { x: -1, y: -1 }, { button: "left", clickCount: 1 });
    for (const key of keys) await this.page("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
  }

  async close(): Promise<void> {
    this.streaming = undefined;
    for (const stop of this.stops) stop();
    if (this.connected()) {
      this.alive = false;
      await this.browser.cdp.send("Target.detachFromTarget", { sessionId: this.sessionId }).catch(() => undefined);
    }
    this.alive = false;
    this.states.clear();
    await this.atClose();
  }

  /** Something the agent should hear about with the next look. */
  note(event: string): void {
    this.eventCount += 1;
    this.events.push(event);
    if (this.events.length > KEPT_EVENTS) this.events.shift();
  }

  // ---- The page and its frames ----

  private page<T = unknown>(method: string, params: Readonly<Record<string, unknown>> = {}): Promise<T> {
    return this.browser.cdp.send<T>(method, params, this.sessionId);
  }

  private main(): FrameInfo {
    const main = this.frames.get(this.targetId);
    if (main === undefined) throw new ConnectionLost("The page is gone.");
    return main;
  }

  private async prepareTarget(sessionId: string): Promise<void> {
    const { cdp } = this.browser;
    await cdp.send("Page.enable", {}, sessionId);
    // Only to learn where a document really came from. Contents aren't kept.
    await cdp.send("Network.enable", { maxTotalBufferSize: 0, maxResourceBufferSize: 0 }, sessionId);
    await cdp.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId);
    const { frameTree } = await cdp.send<{ frameTree: CdpFrameTree }>("Page.getFrameTree", {}, sessionId);
    const add = ({ frame, childFrames }: CdpFrameTree): void => {
      this.addFrame(frame, sessionId);
      for (const child of childFrames ?? []) add(child);
    };
    add(frameTree);
  }

  private dropInside(id: string): void {
    for (const frame of this.frames.values()) {
      if (frame.parentId !== id) continue;
      this.frames.delete(frame.id);
      this.dropInside(frame.id);
    }
  }

  private addFrame(frame: CdpFrame, sessionId: string): void {
    // A frame from another site doesn't know its parent. The page around it does.
    const parentId = frame.parentId ?? this.frames.get(frame.id)?.parentId;
    this.frames.set(frame.id, { id: frame.id, parentId, sessionId, loaderId: frame.loaderId, url: frame.url });
  }

  private handle({ method, params, sessionId }: CdpEvent): void {
    if (method === "Target.detachedFromTarget") {
      if (params["sessionId"] === this.sessionId) this.alive = false;
      for (const [id, frame] of this.frames) if (frame.sessionId === params["sessionId"]) this.frames.delete(id);
      return;
    }
    if (method === "Browser.downloadWillBegin") {
      this.loading = false;
      this.note(`A download was blocked: ${quote(params["suggestedFilename"])}.`);
      return;
    }
    if (sessionId === undefined || !this.ownSession(sessionId)) return;
    const main = params["frameId"] === this.targetId;
    switch (method) {
      case "Target.attachedToTarget": {
        const info = params["targetInfo"] as { readonly type: string };
        if (info.type !== "iframe") return;
        this.preparing += 1;
        void this.prepareTarget(params["sessionId"] as string)
          .catch(() => undefined)
          .finally(() => {
            this.preparing -= 1;
          });
        return;
      }
      case "Page.frameAttached": {
        const id = params["frameId"] as string;
        this.frames.set(id, { id, parentId: params["parentFrameId"] as string, sessionId, loaderId: "", url: "" });
        return;
      }
      case "Network.responseReceived": {
        if (params["type"] !== "Document" || this.browser.thisComputer) return;
        const { url, remoteIPAddress, remotePort } = params["response"] as { url: string; remoteIPAddress?: string; remotePort?: number };
        // With a proxy on this computer the port is the proxy's, not the one in the address.
        if (remoteIPAddress !== undefined && remotePort === portOf(url) && blockedPlace(remoteIPAddress)) this.banned.add(params["loaderId"] as string);
        return;
      }
      case "Page.frameNavigated":
        // The frames of the document before are gone, and Chrome doesn't say so for each.
        this.dropInside((params["frame"] as CdpFrame).id);
        this.addFrame(params["frame"] as CdpFrame, sessionId);
        return;
      case "Page.navigatedWithinDocument": {
        const frame = this.frames.get(params["frameId"] as string);
        if (frame !== undefined) this.frames.set(frame.id, { ...frame, url: params["url"] as string });
        return;
      }
      case "Page.frameDetached":
        // "swap" means it moved to a process of its own and comes back from there.
        if (params["reason"] !== "swap") this.frames.delete(params["frameId"] as string);
        return;
      case "Page.frameStartedLoading":
      case "Page.frameRequestedNavigation":
        if (main) this.loading = true;
        return;
      case "Page.frameStoppedLoading":
        if (main) this.loading = false;
        return;
      case "Page.domContentEventFired":
        if (sessionId === this.sessionId) this.loading = false;
        return;
      case "Page.javascriptDialogOpening": {
        // An open dialog stops the whole page. Only what changes nothing is accepted.
        const kind = params["type"] as string;
        const accept = kind === "alert" || kind === "beforeunload";
        void this.browser.cdp.send("Page.handleJavaScriptDialog", { accept }, sessionId).catch(() => undefined);
        this.note(`The page showed ${kind === "alert" ? "a message" : `a ${kind} dialog`}: ${quote(params["message"])}. It was ${accept ? "closed" : "answered with Cancel"}.`);
        return;
      }
      case "Page.windowOpen":
        this.note(`A new tab was not opened: ${quote(params["url"])}. Use goto to open it here.`);
        return;
      case "Page.fileChooserOpened":
        this.note("The page asked for a file. Files can't be chosen yet.");
        return;
      case "Inspector.targetCrashed":
        this.alive = false;
        this.browser.kill();
        return;
      case "Page.screencastFrame": {
        void this.page("Page.screencastFrameAck", { sessionId: params["sessionId"] }).catch(() => undefined);
        this.streaming?.({ data: Buffer.from(params["data"] as string, "base64"), type: "image/jpeg" });
      }
    }
  }

  private ownSession(sessionId: string): boolean {
    return sessionId === this.sessionId || [...this.frames.values()].some((frame) => frame.sessionId === sessionId);
  }

  /** The world where Ghosthands runs its few own lines in a frame. */
  private async world(frame: FrameInfo): Promise<number> {
    const known = this.worlds.get(frame.id);
    if (known?.loaderId === frame.loaderId) return known.contextId;
    const { executionContextId } = await this.browser.cdp.send<{ executionContextId: number }>(
      "Page.createIsolatedWorld",
      { frameId: frame.id, worldName: WORLD },
      frame.sessionId,
    );
    this.worlds.set(frame.id, { loaderId: frame.loaderId, contextId: executionContextId });
    return executionContextId;
  }

  /** How many changes there were in all frames, and whether a frame is still on its way. Changes with every navigation too. */
  private async changes(): Promise<{ readonly count: string; readonly busy: boolean }> {
    let busy = this.preparing > 0;
    const counts = [...this.frames.values()].map(async (frame) => {
      try {
        const contextId = await this.world(frame);
        const { result } = await this.browser.cdp.send<{ result: { value?: unknown } }>(
          "Runtime.evaluate",
          { expression: WATCH, contextId, returnByValue: true },
          frame.sessionId,
        );
        if (String(result.value).endsWith("loading")) busy = true;
        return `${frame.loaderId}:${String(result.value)}`;
      } catch {
        this.worlds.delete(frame.id);
        busy = true;
        return `${frame.id}?`;
      }
    });
    const count = (await Promise.all(counts)).join(",");
    return { count, busy };
  }

  /** Waits until nothing loads and nothing relevant changes. False when the time ran out first. */
  private async settle(signal: AbortSignal): Promise<boolean> {
    const start = Date.now();
    let last = "";
    let quietSince = start;
    while (this.connected() && !signal.aborted) {
      const { count, busy } = await this.changes();
      const time = Date.now();
      if (this.loading || busy || count !== last) {
        last = count;
        quietSince = time;
      } else if (time - quietSince >= QUIET_MS) return true;
      if (time - start > (this.loading ? LOAD_MS : SETTLE_MS)) return false;
      await sleep(30);
    }
    return false;
  }

  /** Why the rest of a batch must not run after the page moved, or undefined. */
  private moved(before: FrameInfo, action: Action): string | undefined {
    const now = this.main();
    const site = siteOf(now.url);
    const asked = action.do === "goto" ? siteOf(action.address) : siteOf(before.url);
    if (site !== siteOf(before.url) && site !== asked) return `The page moved to another site, ${site ?? "an empty page"}, so the rest was not done.`;
    const expected = action.expect === "navigation" || action.do === "goto" || action.do === "back";
    if (now.loaderId !== before.loaderId && !expected) return "The page changed, so the rest was not done.";
    return undefined;
  }

  // ---- Looking ----

  private async items(): Promise<Item[]> {
    const read = async (frame: FrameInfo): Promise<Item[]> => {
      if (this.banned.has(frame.loaderId)) return [];
      const { nodes } = await this.browser.cdp.send<{ nodes: readonly AxNode[] }>("Accessibility.getFullAXTree", { frameId: frame.id }, frame.sessionId);
      const parts = flatten(nodes).map(async (found): Promise<readonly Item[]> => {
        if (found.frame === true) {
          const child = await this.frameIn(frame, found.node);
          return child === undefined ? [] : read(child).catch(() => []);
        }
        const key = `${frame.id} ${frame.loaderId} ${found.node}`;
        let ref = this.refs.get(key);
        if (ref === undefined) {
          this.lastRef += 1;
          ref = this.lastRef;
          this.refs.set(key, ref);
        }
        const secret = FIELDS.has(found.role) ? await this.secret(frame, key, found.node, found.name) : undefined;
        const { value, ...rest } = found;
        return [
          {
            ...rest,
            ref,
            frameId: frame.id,
            loaderId: frame.loaderId,
            ...(secret === undefined
              ? value === undefined ? {} : { value }
              : { secret: true, ...(value !== undefined && secret === "readable" ? { exposed: true } : {}) }),
          },
        ];
      });
      return (await Promise.all(parts)).flat();
    };
    return read(this.main());
  }

  private async secret(frame: FrameInfo, key: string, node: number, name: string): Promise<"hidden" | "readable" | undefined> {
    const { node: described } = await this.browser.cdp.send<{ node: { attributes?: readonly string[] } }>(
      "DOM.describeNode",
      { backendNodeId: node },
      frame.sessionId,
    );
    const list = described.attributes ?? [];
    const attributes = Object.fromEntries(list.flatMap((text, index) => (index % 2 === 0 ? [[text, list[index + 1] ?? ""]] : [])));
    if (isSecretField(attributes, name)) this.secrets.add(key);
    if (!this.secrets.has(key)) return undefined;
    return attributes["type"]?.toLowerCase() === "password" ? "hidden" : "readable";
  }

  private async frameIn(parent: FrameInfo, node: number): Promise<FrameInfo | undefined> {
    const { node: described } = await this.browser.cdp.send<{ node: { frameId?: string } }>("DOM.describeNode", { backendNodeId: node }, parent.sessionId);
    return described.frameId === undefined ? undefined : this.frames.get(described.frameId);
  }

  private async look(since?: string, find?: string): Promise<{ readonly observation: Observation; readonly items: readonly Item[] }> {
    const main = this.main();
    const refused = refusedAddress(main.url, this.browser.thisComputer) !== undefined && !main.url.startsWith("chrome-error:");
    if (refused || this.banned.has(main.loaderId)) {
      throw new NotShown("This page can't be shown to agents. Use goto to open a website.");
    }
    const items = await this.items();
    const now = this.main();
    if (now.loaderId !== main.loaderId) return this.look(since, find);
    const known = since === undefined ? undefined : this.states.get(since);
    // On another page everything is new.
    const before = known?.loaderId === main.loaderId ? known : undefined;
    const all = fullText(items);
    let { text, shown } = all;
    let onlyChanges = false;
    if (find !== undefined) {
      const matches = items.filter((item) => lineOf(item).toLowerCase().includes(find.toLowerCase()));
      const found = fullText(matches);
      ({ shown } = found);
      text = matches.length === 0 ? "Nothing on this page matches." : found.text;
    } else if (before !== undefined) {
      const changes = changesText(before.lines, items);
      if (changes.text.length < all.text.length) {
        ({ text, shown } = changes);
        onlyChanges = true;
      }
    }
    const live = new Map(items.map((item) => [item.ref, item]));
    const seen = new Map(shown.map((item) => [item.ref, item]));
    // What the agent saw earlier still counts, as long as it is there and unchanged.
    for (const [ref, item] of before?.seen ?? []) if (live.has(ref) && !seen.has(ref)) seen.set(ref, item);
    this.lastState += 1;
    const state: State = {
      id: `${this.name}.${main.loaderId}.${this.lastState}`,
      loaderId: main.loaderId,
      seen,
      lines: new Map(items.map((item) => [item.ref, lineOf(item)])),
      events: this.eventCount,
    };
    this.states.set(state.id, state);
    for (const id of [...this.states.keys()].slice(0, -KEPT_STATES)) this.states.delete(id);
    const news = Math.min(this.eventCount - (known?.events ?? 0), this.events.length);
    const site = siteOf(main.url);
    const title = main.url.startsWith("chrome-error:") ? "This page couldn't be loaded." : await this.title();
    return {
      items,
      observation: {
        stateId: state.id,
        ...(onlyChanges && since !== undefined ? { since } : {}),
        elements: shown.map(elementOf),
        text: `${shortAddress(main.url)}${title === "" ? "" : ` ${quote(title)}`}\n${text}`,
        ...(site === undefined ? {} : { scope: site }),
        ...(news === 0 ? {} : { events: this.events.slice(-news) }),
      },
    };
  }

  private async title(): Promise<string> {
    const { targetInfo } = await this.browser.cdp.send<{ targetInfo: { title: string } }>("Target.getTargetInfo", { targetId: this.targetId });
    return targetInfo.title;
  }

  // ---- Acting ----

  private async one(state: State, action: Action, index: number, onStep: ActionBatch["onStep"], signal: AbortSignal): Promise<StepResult> {
    let sent = false;
    try {
      if (signal.aborted) return { outcome: "held" };
      if (action.do === "wait_for") {
        await this.allow(onStep, { index, ...this.scope() });
        return await this.waitFor(action.text, action.timeoutMs, signal);
      }
      const first = await this.prepare(state, action);
      await this.allow(onStep, { ...first.step, index });
      if (signal.aborted) return { outcome: "held" };
      // The user may have taken a minute to answer, and the page didn't wait.
      const again = await this.prepare(state, action);
      if (signal.aborted) return { outcome: "held" };
      if (again.step.scope !== first.step.scope) return { outcome: "stale", message: "The page moved to another site. Look again." };
      await again.send(() => {
        sent = true;
      }, signal);
      return signal.aborted ? { outcome: "unknown" } : { outcome: "done" };
    } catch (error) {
      if (error instanceof Failed) return { outcome: error.outcome, message: error.message };
      if (sent) return { outcome: "unknown" };
      if (error instanceof ConnectionLost) return { outcome: "failed", message: "The connection to the browser is gone. Nothing was sent. Look again." };
      return { outcome: "stale", message: "The page changed while this was checked. Nothing was sent. Look at the new state." };
    }
  }

  private async allow(onStep: ActionBatch["onStep"], step: Step): Promise<void> {
    try {
      await onStep(step);
    } catch (error) {
      throw new Failed("refused", error instanceof Error ? error.message : "Not allowed.");
    }
  }

  private scope(): { readonly scope?: string } {
    const site = siteOf(this.main().url);
    return site === undefined ? {} : { scope: site };
  }

  private async prepare(state: State, action: Action): Promise<Prepared> {
    switch (action.do) {
      case "goto": {
        const refused = refusedAddress(action.address, this.browser.thisComputer);
        if (refused !== undefined) throw new Failed("refused", refused);
        const site = siteOf(action.address);
        return {
          step: site === undefined ? {} : { scope: site },
          send: async (sent) => {
            sent();
            this.loading = true;
            const { errorText } = await this.page<{ errorText?: string }>("Page.navigate", { url: action.address });
            if (errorText === undefined || errorText === "net::ERR_ABORTED") return;
            this.loading = false;
            throw new Failed("failed", `The page couldn't be loaded (${errorText}).`);
          },
        };
      }
      case "back": {
        const { currentIndex, entries } = await this.page<{ currentIndex: number; entries: readonly { id: number; url: string }[] }>("Page.getNavigationHistory");
        const entry = entries[currentIndex - 1];
        if (entry === undefined || refusedAddress(entry.url, this.browser.thisComputer) !== undefined) throw new Failed("failed", "There is no page to go back to.");
        const site = siteOf(entry.url);
        return {
          step: site === undefined ? {} : { scope: site },
          send: async (sent) => {
            sent();
            await this.page("Page.navigateToHistoryEntry", { entryId: entry.id });
          },
        };
      }
      case "press": {
        const key = parseKey(action.key);
        if (key === undefined) throw new Failed("failed", `That key can't be pressed. Use one character, ${KEY_NAMES.join(", ")}, or Shift+ with one of them.`);
        const element = await this.focused();
        return {
          step: { ...this.scope(), ...(element === undefined ? {} : { element }), around: this.around(state, element?.ref) },
          send: async (sent, signal) => {
            sent();
            await this.press(key, signal);
          },
        };
      }
      case "scroll": {
        const at = action.element === undefined ? { x: VIEW.width / 2, y: VIEW.height / 2 } : (await this.reach(state, action.element)).at;
        return {
          step: { ...this.scope(), at, size: VIEW, ...(action.element === undefined ? {} : { element: elementOf(this.seen(state, action.element)) }) },
          send: async (sent) => {
            sent();
            await this.mouse("mouseWheel", at, { deltaX: action.by.x, deltaY: action.by.y });
          },
        };
      }
      case "click":
      case "fill":
      case "select": {
        const { item, at, objectId, frame } = await this.reach(state, action.element);
        if (item.states.includes("disabled")) throw new Failed("failed", "This is disabled right now.");
        if (action.do === "fill" && (!FIELDS.has(item.role) || item.states.includes("readonly"))) {
          throw new Failed("failed", "Nothing can be typed here.");
        }
        return {
          step: { ...this.scope(), at, size: VIEW, element: elementOf(item), around: this.around(state, item.ref) },
          send: async (sent, signal) => {
            sent();
            if (action.do === "select") {
              const { result } = await this.browser.cdp.send<{ result: { value?: { error?: string } } }>(
                "Runtime.callFunctionOn",
                { functionDeclaration: CHOOSE, objectId, arguments: [{ value: action.option }], returnByValue: true },
                frame.sessionId,
              );
              if (result.value?.error !== undefined) throw new Failed("failed", result.value.error);
              return;
            }
            await this.click(at, signal);
            if (action.do === "fill" && !signal.aborted) await this.type(action.text);
          },
        };
      }
      default:
        throw new Failed("refused", "The browser can't do that.");
    }
  }

  private seen(state: State, ref: number): Item {
    const item = state.seen.get(ref);
    if (item === undefined) throw new Failed("stale", `Number ${ref} isn't in the state you named. Look again.`);
    return item;
  }

  /** The element the agent saw, if it is certain that it is still the same one and a click would reach it. */
  private async reach(state: State, ref: number): Promise<{ readonly item: Item; readonly at: Point; readonly objectId: string; readonly frame: FrameInfo }> {
    const item = this.seen(state, ref);
    const frame = this.frames.get(item.frameId);
    if (frame === undefined || frame.loaderId !== item.loaderId) throw new Failed("stale", "The page changed. Look at the new state.");
    const send = <T>(method: string, params: Readonly<Record<string, unknown>>): Promise<T> => this.browser.cdp.send<T>(method, params, frame.sessionId);
    const gone = new Failed("stale", `Number ${ref} changed or is gone. Look at the new state.`);
    const { nodes } = await send<{ nodes: readonly AxNode[] }>("Accessibility.getPartialAXTree", { backendNodeId: item.node, fetchRelatives: false });
    const node = nodes.find((other) => other.backendDOMNodeId === item.node);
    if (node === undefined || node.ignored === true) throw gone;
    const now = describeAx(node);
    if (now.role.toLowerCase() !== item.role.toLowerCase() || now.name !== item.name) throw gone;

    const place = () => send<{ quads: readonly (readonly number[])[] }>("DOM.getContentQuads", { backendNodeId: item.node });
    const before = await place().catch(() => undefined);
    await send("DOM.scrollIntoViewIfNeeded", { backendNodeId: item.node });
    const { quads } = await place();
    if (JSON.stringify(before?.quads) !== JSON.stringify(quads)) this.scrolled = true;
    const local = quads.map(middleOf).find((point) => point !== undefined);
    if (local === undefined) throw new Failed("stale", `Number ${ref} isn't visible. Look at the new state.`);

    const contextId = await this.world(frame);
    const { object } = await send<{ object: { objectId: string } }>("DOM.resolveNode", { backendNodeId: item.node, executionContextId: contextId });
    const hit = await this.hit(frame, local);
    const covered = new Failed("stale", `Something covers number ${ref}, so it wasn't used. Look at the new state.`);
    const over = await send<{ object: { objectId: string } }>("DOM.resolveNode", { backendNodeId: hit, executionContextId: contextId }).catch(() => undefined);
    if (over === undefined) throw covered;
    const { result } = await send<{ result: { value?: unknown } }>("Runtime.callFunctionOn", {
      functionDeclaration: REACHES,
      objectId: object.objectId,
      arguments: [{ objectId: over.object.objectId }],
      returnByValue: true,
    });
    if (result.value !== true) throw covered;
    const at = await this.onPage(frame, local, covered);
    if (at.x < 0 || at.y < 0 || at.x >= VIEW.width || at.y >= VIEW.height) throw new Failed("stale", `Number ${ref} can't be scrolled into view.`);
    return { item: { ...item, ...now, role: item.role, ref: item.ref }, at, objectId: object.objectId, frame };
  }

  private async hit(frame: FrameInfo, at: Point): Promise<number> {
    const { cssVisualViewport: view } = await this.browser.cdp.send<{ cssVisualViewport: { pageX: number; pageY: number } }>(
      "Page.getLayoutMetrics",
      {},
      frame.sessionId,
    );
    const { backendNodeId } = await this.browser.cdp.send<{ backendNodeId: number }>(
      "DOM.getNodeForLocation",
      { x: Math.floor(at.x + view.pageX), y: Math.floor(at.y + view.pageY) },
      frame.sessionId,
    );
    return backendNodeId;
  }

  /** From a frame with a process of its own to the page around it, checking that nothing covers the frame there. */
  private async onPage(frame: FrameInfo, at: Point, covered: Failed): Promise<Point> {
    let point = at;
    let sessionId = frame.sessionId;
    while (sessionId !== this.sessionId) {
      const root = [...this.frames.values()].find(
        (other) => other.sessionId === sessionId && this.frames.get(other.parentId ?? "")?.sessionId !== sessionId,
      );
      const parent = this.frames.get(root?.parentId ?? "");
      if (root === undefined || parent === undefined) throw covered;
      const { backendNodeId: owner } = await this.browser.cdp.send<{ backendNodeId: number }>("DOM.getFrameOwner", { frameId: root.id }, parent.sessionId);
      const { model } = await this.browser.cdp.send<{ model: { content: readonly number[] } }>("DOM.getBoxModel", { backendNodeId: owner }, parent.sessionId);
      point = { x: point.x + (model.content[0] ?? 0), y: point.y + (model.content[1] ?? 0) };
      if ((await this.hit(parent, point)) !== owner) throw covered;
      ({ sessionId } = parent);
    }
    return point;
  }

  /** The element that has the focus, because a key goes there. */
  private async focused(): Promise<Element | undefined> {
    const main = this.main();
    const { result } = await this.page<{ result: { objectId?: string; subtype?: string } }>("Runtime.evaluate", {
      expression: "document.activeElement === document.body ? null : document.activeElement",
      contextId: await this.world(main),
    });
    if (result.objectId === undefined || result.subtype === "null") return undefined;
    const { nodes } = await this.page<{ nodes: readonly AxNode[] }>("Accessibility.getPartialAXTree", { objectId: result.objectId, fetchRelatives: false });
    const node = nodes[0];
    if (node?.backendDOMNodeId === undefined) return undefined;
    const { role, name } = describeAx(node);
    return { ref: this.refs.get(`${main.id} ${main.loaderId} ${node.backendDOMNodeId}`) ?? 0, role, name };
  }

  /** The nearest other texts, never what is in a field. */
  private around(state: State, ref: number | undefined): string[] {
    const items = [...state.seen.values()].toSorted((a, b) => a.ref - b.ref);
    const at = Math.max(0, items.findIndex((item) => item.ref === ref));
    return items
      .slice(Math.max(0, at - AROUND), at + AROUND + 1)
      .filter((item) => item.ref !== ref && item.name !== "")
      .map((item) => item.name);
  }

  private mouse(type: string, at: Point, more: Readonly<Record<string, unknown>> = {}): Promise<unknown> {
    return this.page("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, ...more });
  }

  private async click(at: Point, signal: AbortSignal): Promise<void> {
    await this.mouse("mouseMoved", at);
    if (signal.aborted) return;
    this.button = at;
    await this.mouse("mousePressed", at, { button: "left", clickCount: 1 });
    // A pause has already let go, away from the button.
    if (this.button === undefined) return;
    this.button = undefined;
    await this.mouse("mouseReleased", at, { button: "left", clickCount: 1 });
  }

  /** Replaces what is in the field that was just clicked. */
  private async type(text: string): Promise<void> {
    const all = { key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2 };
    await this.page("Input.dispatchKeyEvent", { ...all, type: "rawKeyDown", commands: ["selectAll"] });
    await this.page("Input.dispatchKeyEvent", { ...all, type: "keyUp" });
    if (text !== "") {
      await this.page("Input.insertText", { text });
      return;
    }
    const erase = { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 };
    await this.page("Input.dispatchKeyEvent", { ...erase, type: "rawKeyDown" });
    await this.page("Input.dispatchKeyEvent", { ...erase, type: "keyUp" });
  }

  private async press(key: NonNullable<ReturnType<typeof parseKey>>, signal: AbortSignal): Promise<void> {
    const event = { key: key.key, code: key.code, windowsVirtualKeyCode: key.keyCode, modifiers: key.shift ? 8 : 0 };
    if (signal.aborted) return;
    this.keys.set(key.key, event);
    await this.page("Input.dispatchKeyEvent", { ...event, type: key.text === undefined ? "rawKeyDown" : "keyDown", ...(key.text === undefined ? {} : { text: key.text }) });
    if (!this.keys.delete(key.key)) return;
    await this.page("Input.dispatchKeyEvent", { ...event, type: "keyUp" });
  }

  private async waitFor(text: string, timeoutMs: number, signal: AbortSignal): Promise<StepResult> {
    const end = Date.now() + Math.min(Math.max(timeoutMs, 0), MAX_WAIT_MS);
    const wanted = text.toLowerCase();
    for (;;) {
      if (signal.aborted) return { outcome: "held" };
      const items = await this.items().catch((error: unknown) => {
        if (!this.connected()) throw error;
        return [];
      });
      if (items.some((item) => item.name.toLowerCase().includes(wanted) || item.value?.toLowerCase().includes(wanted) === true)) return { outcome: "done" };
      if (Date.now() > end) return { outcome: "failed", message: "The text didn't show up in time." };
      await sleep(200);
    }
  }
}

function portOf(address: string): number | undefined {
  if (!URL.canParse(address)) return undefined;
  const { port, protocol } = new URL(address);
  return port === "" ? (protocol === "https:" ? 443 : 80) : Number(port);
}

/** The middle of a shape's visible part, for the first line of a link that wraps. */
function middleOf(quad: readonly number[]): Point | undefined {
  const xs = quad.filter((_value, index) => index % 2 === 0);
  const ys = quad.filter((_value, index) => index % 2 === 1);
  const [left, right] = [Math.max(0, Math.min(...xs)), Math.min(VIEW.width, Math.max(...xs))];
  const [top, bottom] = [Math.max(0, Math.min(...ys)), Math.min(VIEW.height, Math.max(...ys))];
  return right - left < 1 || bottom - top < 1 ? undefined : { x: (left + right) / 2, y: (top + bottom) / 2 };
}
