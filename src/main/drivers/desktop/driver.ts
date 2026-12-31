import { randomUUID } from "node:crypto";
import type { Point, Size } from "../../../shared/geometry.js";
import { changesText, elementOf, fullText, isSecretField, lineOf, valueOf, type Item, namesAround } from "../browser/snapshot.js";
import type { Action, ActionBatch, ActResult, Capabilities, Driver, Observation, ObserveRequest, Session, Step, StepResult, Target } from "../contract.js";
import { appLabel, closedApp, parseDesktopKey, pastes } from "./apps.js";
import { HelperLost, HelperRefused, type CheckedNode, type DesktopHelper, type DesktopNode, type DesktopWindow } from "./helper.js";

const SETTLE_MS = 3_000;
const QUIET_MS = 200;
const KEPT_STATES = 32;
export const FIELDS: ReadonlySet<string> = new Set(["edit", "combobox", "document", "spinner"]);
/** They only hold other things. What is in them is listed by itself. */
const HOLDERS = new Set(["pane", "group", "window", "custom", "titlebar", "scrollbar", "thumb", "separator", "toolbar", "menubar", "tab", "list", "tree", "table", "datagrid", "header", "statusbar"]);

const sleep = (ms: number): Promise<void> => new Promise((resolve) => void setTimeout(resolve, ms));

class Failed extends Error {
  constructor(
    readonly outcome: "stale" | "failed" | "refused",
    message: string,
  ) {
    super(message);
  }
}

interface Seen extends Item {
  readonly key: string;
}
interface State {
  readonly window: string;
  readonly seen: ReadonlyMap<number, Seen>;
  readonly lines: ReadonlyMap<number, string>;
  /** Everything there is in its order, because the words around a button say what it does. */
  readonly all: readonly Seen[];
}

export interface OwnApp {
  readonly exe: string;
  readonly pids: ReadonlySet<number>;
}

/** Whether something is ticked, pressed in or picked, in the words the browser list uses. */
function marksOf(node: DesktopNode, role: string): string[] {
  if (node.toggled === "partly") return ["partly checked"];
  if (node.toggled === "on") return [role === "button" ? "pressed" : "checked"];
  if (node.selected === true) return [role === "radiobutton" ? "checked" : "selected"];
  return [];
}

/** The apps on this computer's desktop. One target is one running app with all its windows, because a dialog is one too. */
export class DesktopDriver implements Driver {
  readonly kind = "desktop";
  readonly capabilities: Capabilities = { actions: ["click", "fill", "press", "scroll", "wait_for"], streams: [], maxTargets: 200 };
  private readonly ids = new Map<number, string>();
  private lastId = 0;

  constructor(
    private readonly helper: () => DesktopHelper,
    private readonly own: () => OwnApp,
  ) {}

  async discover(): Promise<readonly Target[]> {
    return (await this.apps()).map(({ id, windows }) => ({ id, name: appLabel(windows[0]?.exe ?? ""), running: true }));
  }

  /** Every app an agent may ask for. */
  async apps(): Promise<{ readonly id: string; readonly exe: string; readonly windows: readonly DesktopWindow[] }[]> {
    const windows = (await this.helper().list()).filter((window) => closedApp(window, this.own()) === undefined);
    const apps = Map.groupBy(windows, ({ pid }) => pid);
    for (const pid of this.ids.keys()) if (!apps.has(pid)) this.ids.delete(pid);
    return [...apps].map(([pid, mine]) => {
      let id = this.ids.get(pid);
      if (id === undefined) {
        this.lastId += 1;
        id = `app-${this.lastId}`;
        this.ids.set(pid, id);
      }
      return { id, exe: mine[0]?.exe ?? "", windows: mine };
    });
  }

  async open(target: string): Promise<DesktopSession> {
    const app = (await this.apps()).find(({ id }) => id === target);
    const pid = app?.windows[0]?.pid;
    if (app === undefined || pid === undefined) throw new Error(`${target} isn't open any more. Use desktop_apps to see what is.`);
    return new DesktopSession(this.helper(), pid, app.exe, this.own);
  }
}

class DesktopSession implements Session {
  private readonly name = randomUUID();
  private readonly states = new Map<string, State>();
  private readonly refs = new Map<string, number>();
  private lastRef = 0;
  private lastState = 0;
  private alive = true;

  constructor(
    private readonly helper: DesktopHelper,
    private readonly pid: number,
    private readonly exe: string,
    private readonly own: () => OwnApp,
  ) {}

  connected(): boolean {
    return this.alive && this.helper.open;
  }

  scope(): string {
    return this.exe;
  }

  async observe(request: ObserveRequest): Promise<Observation> {
    const window = await this.window();
    const { observation, items } = await this.look(window, request);
    if (request.picture !== true) return observation;
    if (items.some((item) => item.exposed === true)) return { ...observation, events: ["No picture, because a secret field in this window shows its value."] };
    return { ...observation, picture: { data: await this.helper.picture(window), type: "image/jpeg" } };
  }

  async act(batch: ActionBatch, signal: AbortSignal): Promise<ActResult> {
    const state = this.states.get(batch.stateId);
    if (state === undefined) return { steps: [{ outcome: "refused", message: "This app doesn't know that state. Look again." }] };
    const steps: StepResult[] = [];
    let stopped: string | undefined;
    for (const [index, action] of batch.actions.entries()) {
      const result = await this.one(state, action, index, batch.onStep, signal);
      steps.push(result);
      if (result.outcome !== "done" || signal.aborted) break;
      if (index === batch.actions.length - 1) break;
      await this.settle(signal);
      const now = await this.window().catch(() => undefined);
      if (now === undefined) stopped = "The window closed, so the rest was not done.";
      else if (now.window !== state.window) stopped = "Another window of this app is in front, so the rest was not done.";
      if (stopped !== undefined) break;
    }
    if (!this.connected() || signal.aborted || steps.at(-1)?.outcome === "unknown") return { steps };
    const settled = await this.settle(signal);
    const observation = await this.window()
      .then((window) => this.look(window, { since: batch.stateId }))
      .then(({ observation: seen }) => ({ ...seen, settled }))
      .catch(() => undefined);
    return { steps, ...(observation === undefined ? {} : { observation }), ...(stopped === undefined ? {} : { stopped }) };
  }

  async releaseAll(): Promise<void> {
    if (this.helper.open) await this.helper.release().catch(() => undefined);
  }

  async close(): Promise<void> {
    if (!this.alive) return;
    this.alive = false;
    this.states.clear();
    await this.releaseAll();
  }

  /** The window of this app that is on top. A dialog comes before what is behind it. */
  private async window(): Promise<DesktopWindow> {
    const windows = (await this.helper.list()).filter(({ pid }) => pid === this.pid);
    const window = windows.find(({ front }) => front) ?? windows.find(({ minimized }) => !minimized) ?? windows[0];
    if (window === undefined) {
      this.alive = false;
      throw new Error("This app has no window any more.");
    }
    // The number of a process can be used again, and an app can start again as administrator.
    const no = window.exe === this.exe ? closedApp(window, this.own()) : "This is another app now.";
    if (no !== undefined) {
      this.alive = false;
      throw new Error(no);
    }
    return window;
  }

  private items({ window }: DesktopWindow, nodes: readonly DesktopNode[]): Seen[] {
    return nodes
      .filter((node) => !node.offscreen && node.width > 0 && node.height > 0)
      .filter((node) => !HOLDERS.has(node.role.toLowerCase()) && (node.name.trim() !== "" || FIELDS.has(node.role.toLowerCase()) || node.role.toLowerCase() === "button"))
      .map((node) => {
        const key = `${window} ${node.key}`;
        let ref = this.refs.get(key);
        if (ref === undefined) {
          this.lastRef += 1;
          ref = this.lastRef;
          this.refs.set(key, ref);
        }
        const role = node.role.toLowerCase();
        const secret = node.password || (FIELDS.has(role) && isSecretField({}, node.name));
        const value = node.value ?? "";
        return {
          ref,
          key: node.key,
          role,
          name: tidy(node.name),
          states: [...(node.enabled ? [] : ["disabled"]), ...marksOf(node, role), ...(node.focused ? ["focused"] : [])],
          ...(secret ? { secret: true, ...(node.password || value === "" ? {} : { exposed: true }) } : value === "" || value === node.name ? {} : valueOf(value)),
          frameId: "",
          loaderId: "",
          node: 0,
        };
      });
  }

  private async look(window: DesktopWindow, { since, find, all }: ObserveRequest): Promise<{ readonly observation: Observation; readonly items: readonly Seen[] }> {
    if (window.minimized) throw new Error("This window is minimised. Ask the user to open it, or use another app.");
    const { nodes, cut } = await this.helper.tree(window);
    const items = this.items(window, nodes);
    const known = since === undefined ? undefined : this.states.get(since);
    const before = known?.window === window.window ? known : undefined;
    let listed = fullText(items, all);
    let changes = false;
    if (find !== undefined) {
      const matches = items.filter((item) => lineOf(item).toLowerCase().includes(find.toLowerCase()));
      listed = matches.length === 0 ? { text: "Nothing in this window matches.", shown: [], length: 0 } : fullText(matches, all);
    } else if (before !== undefined) {
      const changed = changesText(before.lines, items, all);
      if (changed.length < listed.length) {
        listed = changed;
        changes = true;
      }
    }
    const live = new Map(items.map((item) => [item.ref, item]));
    const seen = new Map(listed.shown.flatMap(({ ref }) => (live.has(ref) ? [[ref, live.get(ref) as Seen] as const] : [])));
    const earlier = before ?? [...this.states.values()].findLast((state) => state.window === window.window);
    for (const [ref, item] of earlier?.seen ?? []) if (live.has(ref) && !seen.has(ref)) seen.set(ref, item);
    this.lastState += 1;
    const stateId = `${this.name}.${this.lastState}`;
    this.states.set(stateId, { window: window.window, seen, lines: new Map(items.map((item) => [item.ref, lineOf(item)])), all: items });
    for (const id of [...this.states.keys()].slice(0, -KEPT_STATES)) this.states.delete(id);
    return {
      items,
      observation: {
        stateId,
        ...(changes && since !== undefined ? { since } : {}),
        elements: listed.shown.map(elementOf),
        text: `${appLabel(this.exe)} ${JSON.stringify(tidy(window.title))}\n${listed.text}`,
        scope: this.exe,
        ...(cut ? { events: ["This window has more than 2,000 elements. The rest is not listed."] } : {}),
      },
    };
  }

  private async settle(signal: AbortSignal): Promise<boolean> {
    const end = Date.now() + SETTLE_MS;
    let last = "";
    while (Date.now() < end && !signal.aborted && this.connected()) {
      const now = await this.window()
        .then(async (window) => `${window.window} ${JSON.stringify((await this.helper.tree(window)).nodes.map(({ key, name, value, enabled }) => [key, name, value, enabled]))}`)
        .catch(() => "none");
      if (now === last) return true;
      last = now;
      await sleep(QUIET_MS);
    }
    return false;
  }

  // ---- Acting ----

  private async one(state: State, action: Action, index: number, onStep: ActionBatch["onStep"], signal: AbortSignal): Promise<StepResult> {
    let sent = false;
    const allow = async (step: Omit<Step, "index">): Promise<void> => {
      try {
        await onStep({ index, scope: this.exe, ...step });
      } catch (error) {
        throw new Failed("refused", error instanceof Error ? error.message : "Not allowed.");
      }
    };
    const same = async (): Promise<DesktopWindow> => {
      const window = await this.window();
      if (window.window !== state.window) throw new Failed("stale", "Another window of this app is in front now. Look again.");
      return window;
    };
    /** Right before an input: the user may have taken a minute to answer, and the window didn't wait. */
    const go = async (): Promise<DesktopWindow> => {
      if (signal.aborted) throw new Failed("stale", "Stopped.");
      const window = await same();
      if (!window.front) await this.helper.front(window);
      return window;
    };
    try {
      if (signal.aborted) return { outcome: "held" };
      switch (action.do) {
        case "wait_for":
          await allow({});
          return await this.waitFor(action.text, action.timeoutMs, signal);
        case "press": {
          const key = parseDesktopKey(action.key);
          if (key === undefined) throw new Failed("failed", "That key can't be pressed. Use a letter, a digit, F1 to F12, Enter, Tab, Escape and similar, with Ctrl+, Alt+ or Shift+ before it.");
          if ("refused" in key) throw new Failed("refused", key.refused);
          await same();
          const focused = await this.focused(state);
          if (focused !== undefined && !FIELDS.has(focused.role) && pastes(focused.name)) throw new Failed("refused", "That would paste the user's clipboard. Use fill with the text.");
          await allow({ ...(focused === undefined ? {} : { element: elementOf(focused) }), around: namesAround(state.all, focused?.ref) });
          const window = await go();
          // A key goes to whatever has the focus, so that must still be what the user was asked about.
          if ((await this.focused(state))?.ref !== focused?.ref) throw new Failed("stale", "Something else has the focus now. Look again.");
          sent = true;
          await this.helper.key(window, key.key, key.modifiers);
          return { outcome: "done" };
        }
        case "click":
        case "fill":
        case "scroll": {
          if (action.element === undefined) throw new Failed("refused", "Say which element to scroll.");
          const item = typeof action.element === "number" ? state.seen.get(action.element) : undefined;
          if (item === undefined) throw new Failed("stale", `Number ${action.element} isn't in the state you named. Look again.`);
          if (action.do === "click" && !FIELDS.has(item.role) && pastes(item.name)) throw new Failed("refused", "That would paste the user's clipboard. Use fill with the text.");
          if (action.do === "fill" && !FIELDS.has(item.role)) throw new Failed("failed", "Nothing can be typed here.");
          const window = await same();
          const first = await this.same(window, item);
          await allow({ element: elementOf(item), around: namesAround(state.all, item.ref), ...(first.at == null ? {} : { at: first.at }), size: sizeOf(window) });
          const front = await go();
          const now = await this.same(front, item);
          if (!now.reachable || now.at == null) throw new Failed("stale", `Something covers number ${item.ref}, or it can't be seen. Nothing was sent.`);
          if (!now.enabled) throw new Failed("failed", "This is disabled right now.");
          if (signal.aborted) return { outcome: "held" };
          sent = true;
          if (action.do === "scroll") await this.helper.scroll(front, now.at, action.by);
          else if (action.do === "click") await this.helper.click(front, now.at, action.how === "right" ? "right" : "left", action.how === "double" ? 2 : 1);
          else await this.type(front, item, now.at, action.text, signal);
          return { outcome: signal.aborted ? "unknown" : "done" };
        }
        default:
          throw new Failed("refused", "The desktop can't do that.");
      }
    } catch (error) {
      if (error instanceof Failed) return { outcome: signal.aborted && !sent ? "held" : error.outcome, message: error.message };
      // The helper checks once more in the same moment, and sends nothing when the window isn't in front.
      if (error instanceof HelperRefused && error.code !== "failed") return { outcome: "stale", message: `${error.message} Nothing was sent. Look again.` };
      if (sent) return { outcome: "unknown" };
      if (error instanceof HelperLost) return { outcome: "failed", message: "The desktop helper stopped. Nothing was sent. Look again." };
      return { outcome: "stale", message: error instanceof Error ? error.message : "The window changed. Look again." };
    }
  }

  /** The element the agent saw, if it is still that one. */
  private async same(window: DesktopWindow, item: Seen): Promise<CheckedNode> {
    const now = await this.helper.check(window, item.key);
    if (now.role.toLowerCase() !== item.role || tidy(now.name) !== item.name) throw new Failed("stale", `Number ${item.ref} changed. Look again.`);
    return now;
  }

  private async type(window: DesktopWindow, item: Seen, at: Point, text: string, signal: AbortSignal): Promise<void> {
    await this.helper.click(window, at, "left", 1);
    if (signal.aborted) return;
    // Only what was asked about may get the text, not a window that opened meanwhile.
    if (!(await this.helper.check(window, item.key)).focused) throw new Failed("failed", "The field didn't take the focus, so nothing was typed.");
    // Classic Windows fields do nothing on Ctrl+A.
    await this.helper.key(window, "Home", ["ctrl"]);
    if (signal.aborted) return;
    await this.helper.key(window, "End", ["ctrl", "shift"]);
    if (signal.aborted) return;
    if (text === "") await this.helper.key(window, "Delete", []);
    else await this.helper.text(window, text);
  }

  private async focused(state: State): Promise<Seen | undefined> {
    const window = await this.window();
    const node = (await this.helper.tree(window)).nodes.find(({ focused }) => focused);
    if (node === undefined) return undefined;
    return [...state.seen.values()].find(({ key }) => key === node.key) ?? this.items(window, [node])[0];
  }

  private async waitFor(text: string, timeoutMs: number, signal: AbortSignal): Promise<StepResult> {
    const end = Date.now() + Math.min(timeoutMs, 30_000);
    const wanted = text.toLowerCase();
    for (;;) {
      if (signal.aborted) return { outcome: "held" };
      const window = await this.window();
      const items = this.items(window, (await this.helper.tree(window)).nodes);
      if (items.some((item) => item.name.toLowerCase().includes(wanted) || item.value?.toLowerCase().includes(wanted) === true)) return { outcome: "done" };
      if (Date.now() > end) return { outcome: "failed", message: "The text didn't show up in time." };
      await sleep(250);
    }
  }
}

const tidy = (text: string): string => text.replaceAll(/\s+/gu, " ").trim().slice(0, 200);
const sizeOf = ({ width, height }: DesktopWindow): Size => ({ width, height });
