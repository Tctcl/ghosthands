import { randomUUID } from "node:crypto";
import { displayName, isReady } from "../../../shared/devices.js";
import { inside, mapPoint, type Point, type Size } from "../../../shared/geometry.js";
import { AndroidKey, MAIN_DISPLAY, type ScreenInput } from "../../../shared/screen.js";
import { frontPackage } from "../../adapters/maps.js";
import { linePath, plainAsciiLines, scrollGesture, SCROLL_DURATION_MS } from "../../agents/gestures.js";
import { findAgain, type ListedElement } from "../../agents/listed.js";
import { changesText, elementOf, fullText, lineOf, namesAround, type Item } from "../browser/snapshot.js";
import type {
  Action,
  ActionBatch,
  ActResult,
  Capabilities,
  Driver,
  Observation,
  ObserveRequest,
  Session,
  Step,
  StepResult,
  Target,
} from "../contract.js";
import { isInteresting, type UiNode } from "../../ui-tree.js";
import { formatAndroidTarget, parseAndroidTarget, type AndroidDeps, type AndroidDisplay } from "./deps.js";
import { factsOf, itemOf, listedOf, nodeKey, pageSignature, parseAndroidKey, scrollFromBy } from "./nodes.js";

const SETTLE_MS = 300;
const KEPT_STATES = 32;
/** One writer per target, so one finger is enough. Per-agent pointer ids come with the core. */
const POINTER_ID = 0;
const TAP_HOLD_MS = 50;
const DRAG_DURATION_MS = 400;
const WAIT_POLL_MS = 200;
const MAX_WAIT_MS = 30_000;
const MAX_TARGETS = 64;

class Failed extends Error {
  constructor(
    readonly outcome: "stale" | "failed" | "refused",
    message: string,
  ) {
    super(message);
  }
}

interface State {
  readonly listed: readonly ListedElement[];
  readonly positions: ReadonlyMap<number, number>;
  readonly seen: ReadonlyMap<number, Item>;
  readonly lines: ReadonlyMap<number, string>;
  readonly all: readonly Item[];
  readonly scope: string | undefined;
  readonly signature: string;
}

interface Ready {
  readonly snapshot: { readonly size: Size; readonly deviceSize: Size; readonly nodes: readonly UiNode[] };
  readonly items: readonly Item[];
  readonly listed: readonly ListedElement[];
  readonly positions: ReadonlyMap<number, number>;
  readonly byRef: ReadonlyMap<number, Item>;
  readonly scope: string | undefined;
  readonly signature: string;
}

interface Before {
  readonly signature: string;
  readonly scope: string | undefined;
}

interface Acted {
  readonly result: StepResult;
  readonly before?: Before;
}

/** Phones behind the shared device contract. One target is one phone display. */
export class AndroidDriver implements Driver {
  readonly kind = "android";
  readonly capabilities: Capabilities = {
    actions: ["click", "fill", "press", "scroll", "back", "wait_for", "click_at", "drag_at"],
    streams: ["picture"],
    maxTargets: MAX_TARGETS,
  };

  constructor(private readonly deps: AndroidDeps) {}

  async discover(): Promise<readonly Target[]> {
    const devices = await this.deps.listDevices();
    const targets: Target[] = [];
    for (const device of devices) {
      if (!isReady(device)) continue;
      const name = displayName(device);
      targets.push({ id: formatAndroidTarget(device.serial), name, running: true });
      const extras: readonly AndroidDisplay[] =
        this.deps.listDisplays === undefined ? [] : await this.deps.listDisplays(device.serial);
      for (const extra of extras) {
        if (extra.display === "" || extra.display === MAIN_DISPLAY) continue;
        const label = extra.label === undefined || extra.label.trim() === "" ? extra.display : extra.label;
        targets.push({
          id: formatAndroidTarget(device.serial, extra.display),
          name: `${name} ${label}`,
          running: true,
        });
      }
    }
    return targets;
  }

  async open(target: string, how: "attach" | "start", signal: AbortSignal): Promise<Session> {
    if (signal.aborted) throw new Error("Stopped.");
    const parsed = parseAndroidTarget(target);
    if (parsed === undefined) throw new Error(`Unknown Android target ${target}.`);
    const devices = await this.deps.listDevices();
    const device = devices.find((candidate) => candidate.serial === parsed.serial);
    if (device === undefined) throw new Error(`The phone ${parsed.serial} isn't connected any more.`);
    if (!isReady(device)) throw new Error(`${displayName(device)} is ${device.state}, not ready.`);
    // A phone runs already, so attaching and starting are the same.
    void how;
    return new AndroidSession(this.deps, parsed.serial, parsed.display);
  }
}

class AndroidSession implements Session {
  private readonly name = randomUUID();
  private readonly states = new Map<string, State>();
  private readonly refs = new Map<string, number>();
  /** Fields that were secret once never show their value again, even after Show password. */
  private readonly secrets = new Set<string>();
  /** Fingers that are down, at their last video point. Lifting is always allowed. */
  private readonly fingers = new Map<number, Point>();
  private lastRef = 0;
  private lastState = 0;
  private alive = true;
  private gone = false;

  constructor(
    private readonly deps: AndroidDeps,
    private readonly serial: string,
    private readonly display: string,
  ) {}

  connected(): boolean {
    return this.alive && !this.gone && this.deps.screenSize(this.serial, this.display) !== undefined;
  }

  async observe(request: ObserveRequest, signal: AbortSignal): Promise<Observation> {
    if (!this.alive || this.gone) throw new Error("The phone is not connected any more. Open the target again.");
    const read = await this.readReady();
    if (signal.aborted) throw new Error("Stopped.");
    const { observation } = this.lookFrom(read, request);
    if (request.picture !== true) return observation;
    if (read.items.some((item) => item.exposed === true)) {
      return { ...observation, events: ["No picture, because a secret field shows its value."] };
    }
    const data = await this.deps.takePicture(this.serial, this.display, read.snapshot.size);
    return { ...observation, picture: { data, type: "image/jpeg" } };
  }

  async act(batch: ActionBatch, signal: AbortSignal): Promise<ActResult> {
    const state = this.states.get(batch.stateId);
    if (state === undefined) return { steps: [{ outcome: "refused", message: "This session doesn't know that state id. Look again." }] };
    const steps: StepResult[] = [];
    let stopped: string | undefined;
    for (const [index, action] of batch.actions.entries()) {
      if (signal.aborted) {
        steps.push({ outcome: "held" });
        break;
      }
      const acted = await this.one(state, action, index, batch.onStep, signal);
      steps.push(acted.result);
      if (acted.result.outcome !== "done") break;
      batch.onResult?.(index, acted.result);
      if (!this.connected() && !signal.aborted) {
        steps[steps.length - 1] = { outcome: "unknown" };
        break;
      }
      if (index === batch.actions.length - 1 || signal.aborted) break;
      const after = await this.settle(signal);
      if (after === undefined) break;
      if (acted.before !== undefined) {
        const changed = after.signature !== acted.before.signature || after.scope !== acted.before.scope;
        if (changed && action.expect !== "navigation") {
          stopped = "The app changed, so the rest was not done.";
          break;
        }
      }
    }
    if (!this.connected() || signal.aborted || steps.at(-1)?.outcome === "unknown") return { steps };
    const after = await this.settle(signal);
    if (after === undefined) return { steps };
    const { observation } = this.lookFrom(after, { since: batch.stateId });
    return { steps, observation, ...(stopped === undefined ? {} : { stopped }) };
  }

  async releaseAll(): Promise<void> {
    this.liftAll();
  }

  async close(): Promise<void> {
    if (!this.alive) return;
    this.alive = false;
    this.states.clear();
    // The phone keeps running; only what the driver held down is let go.
    this.liftAll();
  }

  // ---- Looking ----

  private async readReady(): Promise<Ready> {
    const snapshot = await this.deps.readUiTree(this.serial, this.display);
    const items: Item[] = [];
    const listed: ListedElement[] = [];
    const positions = new Map<number, number>();
    const byRef = new Map<number, Item>();
    const occurrences = new Map<string, number>();
    for (const node of snapshot.nodes) {
      if (!isInteresting(node, snapshot.deviceSize)) continue;
      const base = nodeKey(node);
      const count = occurrences.get(base) ?? 0;
      occurrences.set(base, count + 1);
      const key = `${base}\u0000${count}`;
      const known = this.refs.get(key);
      const ref = known ?? this.lastRef + 1;
      if (known === undefined) {
        this.lastRef = ref;
        this.refs.set(key, ref);
      }
      const facts = factsOf(node);
      const secret = facts.secret || this.secrets.has(key);
      if (secret) this.secrets.add(key);
      const item = itemOf(ref, facts, secret);
      const center = mapPoint(
        { x: (node.bounds.left + node.bounds.right) / 2, y: (node.bounds.top + node.bounds.bottom) / 2 },
        snapshot.deviceSize,
        snapshot.size,
      );
      items.push(item);
      listed.push(listedOf(node, center));
      positions.set(ref, listed.length);
      byRef.set(ref, item);
    }
    return {
      snapshot: { size: snapshot.size, deviceSize: snapshot.deviceSize, nodes: snapshot.nodes },
      items,
      listed,
      positions,
      byRef,
      scope: frontPackage(snapshot.nodes),
      signature: pageSignature(snapshot.nodes),
    };
  }

  private lookFrom(ready: Ready, request: ObserveRequest): { readonly observation: Observation; readonly ready: Ready } {
    const before = request.since === undefined ? undefined : this.states.get(request.since);
    const whole = request.all === true;
    let listed = fullText(ready.items, whole);
    let changes = false;
    if (request.find !== undefined) {
      const wanted = request.find.toLowerCase();
      const matches = ready.items.filter((item) => lineOf(item).toLowerCase().includes(wanted));
      listed =
        matches.length === 0
          ? { text: "Nothing on this screen matches.", shown: [], length: 0 }
          : fullText(matches, whole);
    } else if (before !== undefined) {
      const changed = changesText(before.lines, ready.items, whole);
      if (changed.length < listed.length) {
        listed = changed;
        changes = true;
      }
    }
    const seen = new Map<number, Item>();
    for (const element of listed.shown) {
      const live = ready.byRef.get(element.ref);
      if (live !== undefined) seen.set(element.ref, live);
    }
    for (const ref of before?.seen.keys() ?? []) {
      if (ready.byRef.has(ref) && !seen.has(ref)) {
        const live = ready.byRef.get(ref);
        if (live !== undefined) seen.set(ref, live);
      }
    }
    this.lastState += 1;
    const stateId = `${this.name}.${this.lastState}`;
    this.states.set(stateId, {
      listed: ready.listed,
      positions: ready.positions,
      seen,
      lines: new Map(ready.items.map((item) => [item.ref, lineOf(item)])),
      signature: ready.signature,
      all: ready.items,
      scope: ready.scope,
    });
    for (const id of [...this.states.keys()].slice(0, -KEPT_STATES)) this.states.delete(id);
    const observation: Observation = {
      stateId,
      ...(changes && request.since !== undefined ? { since: request.since } : {}),
      elements: listed.shown.map(elementOf),
      text: `${ready.scope ?? "Android"}\n${listed.text}`,
      ...(ready.scope === undefined ? {} : { scope: ready.scope }),
    };
    return { observation, ready };
  }

  private async settle(signal: AbortSignal): Promise<Ready | undefined> {
    if (!this.connected() || signal.aborted) return undefined;
    let last: Ready;
    try {
      last = await this.readReady();
    } catch {
      return undefined;
    }
    for (let round = 0; round < 3; round += 1) {
      if (signal.aborted || !this.connected()) return undefined;
      await this.deps.sleep(SETTLE_MS);
      if (signal.aborted || !this.connected()) return undefined;
      let next: Ready;
      try {
        next = await this.readReady();
      } catch {
        return undefined;
      }
      if (next.signature === last.signature && next.scope === last.scope) return next;
      last = next;
    }
    return last;
  }

  private videoSize(): Size {
    const size = this.deps.screenSize(this.serial, this.display);
    if (size === undefined) throw new Failed("failed", "The screen isn't running. Nothing was sent. Open it and try again.");
    return size;
  }

  private locate(state: State, item: Item, ready: Ready): { readonly nowItem: Item; readonly at: Point } {
    if (state.scope !== ready.scope) throw new Failed("stale", "The app in front changed. Look again.");
    const position = state.positions.get(item.ref);
    if (position === undefined) throw new Failed("stale", `Number ${item.ref} isn't on this screen. Look again.`);
    const at = findAgain(state.listed, position, ready.listed);
    if (at === undefined) {
      throw new Failed("stale", "The screen changed since you last looked, so nothing was sent. Look at the new state.");
    }
    const nowItem = ready.byRef.get(item.ref);
    if (nowItem === undefined) throw new Failed("stale", `Number ${item.ref} changed. Look again.`);
    return { nowItem, at };
  }

  private async allow(onStep: ActionBatch["onStep"], step: Step): Promise<void> {
    try {
      await onStep(step);
    } catch (error) {
      throw new Failed("refused", error instanceof Error ? error.message : "Not allowed to do this.");
    }
  }

  // ---- Acting ----

  private async one(
    state: State,
    action: Action,
    index: number,
    onStep: ActionBatch["onStep"],
    signal: AbortSignal,
  ): Promise<Acted> {
    let sent = false;
    try {
      if (signal.aborted) return { result: { outcome: "held" } };
      switch (action.do) {
        case "wait_for": {
          const first = await this.readReady();
          const scope = first.scope;
          const around = namesAround(first.items, undefined);
          await this.allow(onStep, {
            index,
            ...(scope === undefined ? {} : { scope }),
            around,
          });
          const result = await this.waitFor(action.text, action.timeoutMs, signal);
          return { result };
        }
        case "click":
        case "fill":
        case "scroll": {
          if (action.do === "click" && action.how !== undefined) {
            throw new Failed("refused", "The phone has no right click or double click. Tap twice instead.");
          }
          const ref = action.element;
          if (action.do === "scroll" && ref === undefined) {
            const first = await this.readReady();
            const shot = first.snapshot.size;
            const at = { x: Math.round(shot.width / 2), y: Math.round(shot.height / 2) };
            const around = namesAround(first.items, undefined);
            await this.allow(onStep, {
              index,
              at,
              size: shot,
              ...(first.scope === undefined ? {} : { scope: first.scope }),
              around,
            });
            if (signal.aborted) return { result: { outcome: "held" } };
            const second = await this.readReady();
            if (second.scope !== first.scope) throw new Failed("stale", "The app in front changed. Look again.");
            if (signal.aborted) return { result: { outcome: "held" } };
            const video = this.videoSize();
            const shotNow = second.snapshot.size;
            const middle = { x: Math.round(shotNow.width / 2), y: Math.round(shotNow.height / 2) };
            const { direction, amount } = scrollFromBy(action.by, shotNow);
            const swipe = scrollGesture(direction, amount, shotNow, middle);
            const from = mapPoint(swipe.from, shotNow, video);
            const to = mapPoint(swipe.to, shotNow, video);
            const before: Before = { signature: second.signature, scope: second.scope };
            sent = true;
            const done = await this.swipe(from, to, SCROLL_DURATION_MS, signal);
            return { result: { outcome: done && !signal.aborted ? "done" : "unknown" }, before };
          }
          if (ref === undefined) throw new Failed("stale", "Say which element. Look again.");
          const item = state.seen.get(ref);
          if (item === undefined) throw new Failed("stale", `Number ${ref} isn't in the state you named. Look again.`);
          if (action.do === "fill" && item.role !== "textbox") {
            throw new Failed("failed", "Nothing can be typed here.");
          }
          if (action.do === "fill" && plainAsciiLines(action.text) === undefined && this.deps.pasteText === undefined) {
            throw new Failed("failed", "This text isn't plain ASCII, and pasting it isn't available.");
          }
          const first = await this.readReady();
          const firstAt = this.locate(state, item, first);
          const around = namesAround(state.all, item.ref);
          await this.allow(onStep, {
            index,
            element: elementOf(item),
            at: firstAt.at,
            size: first.snapshot.size,
            ...(first.scope === undefined ? {} : { scope: first.scope }),
            around,
          });
          if (signal.aborted) return { result: { outcome: "held" } };
          const second = await this.readReady();
          const secondAt = this.locate(state, item, second);
          if (secondAt.nowItem.states.includes("disabled")) throw new Failed("failed", "This is disabled right now.");
          if (signal.aborted) return { result: { outcome: "held" } };
          const video = this.videoSize();
          const before: Before = { signature: second.signature, scope: second.scope };
          const point = mapPoint(secondAt.at, second.snapshot.size, video);
          sent = true;
          if (action.do === "click") {
            const done = await this.tap(point, signal);
            return { result: { outcome: done && !signal.aborted ? "done" : "unknown" }, before };
          }
          if (action.do === "fill") {
            const done = await this.fill(point, action.text, signal);
            return { result: { outcome: done && !signal.aborted ? "done" : "unknown" }, before };
          }
          const shot = second.snapshot.size;
          const { direction, amount } = scrollFromBy(action.by, shot);
          const swipe = scrollGesture(direction, amount, shot, secondAt.at);
          const from = mapPoint(swipe.from, shot, video);
          const to = mapPoint(swipe.to, shot, video);
          const done = await this.swipe(from, to, SCROLL_DURATION_MS, signal);
          return { result: { outcome: done && !signal.aborted ? "done" : "unknown" }, before };
        }
        case "press": {
          const keycode = parseAndroidKey(action.key);
          if (keycode === undefined) {
            throw new Failed("failed", "That key can't be pressed. Use Enter, Escape, Tab, Backspace, Back, Home, Recents or an arrow key.");
          }
          const first = await this.readReady();
          const focused = first.items.find((item) => item.states.includes("focused"));
          const around = namesAround(first.items, focused?.ref);
          await this.allow(onStep, {
            index,
            ...(focused === undefined ? {} : { element: elementOf(focused) }),
            ...(first.scope === undefined ? {} : { scope: first.scope }),
            around,
          });
          if (signal.aborted) return { result: { outcome: "held" } };
          const second = await this.readReady();
          if (second.scope !== first.scope) throw new Failed("stale", "The app in front changed. Look again.");
          const again = second.items.find((item) => item.states.includes("focused"));
          if (again?.ref !== focused?.ref) throw new Failed("stale", "Something else has the focus now. Look again.");
          if (signal.aborted) return { result: { outcome: "held" } };
          const before: Before = { signature: second.signature, scope: second.scope };
          sent = true;
          this.send({ kind: "key", keycode, ctrl: false });
          return { result: { outcome: signal.aborted ? "unknown" : "done" }, before };
        }
        case "back": {
          const first = await this.readReady();
          const around = namesAround(first.items, undefined);
          await this.allow(onStep, {
            index,
            ...(first.scope === undefined ? {} : { scope: first.scope }),
            around,
          });
          if (signal.aborted) return { result: { outcome: "held" } };
          const second = await this.readReady();
          if (second.scope !== first.scope) throw new Failed("stale", "The app in front changed. Look again.");
          if (signal.aborted) return { result: { outcome: "held" } };
          const before: Before = { signature: second.signature, scope: second.scope };
          sent = true;
          this.send({ kind: "key", keycode: AndroidKey.back, ctrl: false });
          return { result: { outcome: signal.aborted ? "unknown" : "done" }, before };
        }
        case "click_at": {
          const first = await this.readReady();
          const shot = first.snapshot.size;
          if (!inside(action.at, shot)) {
            throw new Failed("failed", `(${action.at.x}, ${action.at.y}) is outside the screen, which is ${shot.width}x${shot.height} in screenshot pixels.`);
          }
          const around = namesAround(first.items, undefined);
          await this.allow(onStep, {
            index,
            at: action.at,
            size: shot,
            ...(first.scope === undefined ? {} : { scope: first.scope }),
            around,
          });
          if (signal.aborted) return { result: { outcome: "held" } };
          const second = await this.readReady();
          if (second.scope !== first.scope) throw new Failed("stale", "The app in front changed. Look again.");
          if (!inside(action.at, second.snapshot.size)) throw new Failed("stale", "The screen size changed. Look again.");
          if (signal.aborted) return { result: { outcome: "held" } };
          const video = this.videoSize();
          const point = mapPoint(action.at, second.snapshot.size, video);
          const before: Before = { signature: second.signature, scope: second.scope };
          sent = true;
          const done = await this.tap(point, signal);
          return { result: { outcome: done && !signal.aborted ? "done" : "unknown" }, before };
        }
        case "drag_at": {
          const first = await this.readReady();
          const shot = first.snapshot.size;
          if (!inside(action.from, shot) || !inside(action.to, shot)) {
            throw new Failed("failed", `The drag has a point outside the screen, which is ${shot.width}x${shot.height} in screenshot pixels.`);
          }
          const around = namesAround(first.items, undefined);
          await this.allow(onStep, {
            index,
            at: action.from,
            size: shot,
            ...(first.scope === undefined ? {} : { scope: first.scope }),
            around,
          });
          if (signal.aborted) return { result: { outcome: "held" } };
          const second = await this.readReady();
          if (second.scope !== first.scope) throw new Failed("stale", "The app in front changed. Look again.");
          if (!inside(action.from, second.snapshot.size) || !inside(action.to, second.snapshot.size)) {
            throw new Failed("stale", "The screen size changed. Look again.");
          }
          if (signal.aborted) return { result: { outcome: "held" } };
          const video = this.videoSize();
          const from = mapPoint(action.from, second.snapshot.size, video);
          const to = mapPoint(action.to, second.snapshot.size, video);
          const before: Before = { signature: second.signature, scope: second.scope };
          sent = true;
          const done = await this.swipe(from, to, DRAG_DURATION_MS, signal);
          return { result: { outcome: done && !signal.aborted ? "done" : "unknown" }, before };
        }
        default:
          throw new Failed("refused", "The phone can't do that.");
      }
    } catch (error) {
      if (signal.aborted && !sent) return { result: { outcome: "held" } };
      if (sent) {
        this.liftAll();
        return { result: { outcome: "unknown" } };
      }
      if (error instanceof Failed) return { result: { outcome: error.outcome, message: error.message } };
      return {
        result: {
          outcome: "failed",
          message: error instanceof Error ? error.message : "The screen changed. Nothing was sent. Look again.",
        },
      };
    }
  }

  private async waitFor(text: string, timeoutMs: number, signal: AbortSignal): Promise<StepResult> {
    const end = this.deps.now().getTime() + Math.min(Math.max(timeoutMs, 0), MAX_WAIT_MS);
    const wanted = text.toLowerCase();
    for (;;) {
      if (signal.aborted) return { outcome: "held" };
      if (!this.connected()) return { outcome: "failed", message: "The connection to the phone is gone. Nothing was sent." };
      let ready: Ready;
      try {
        ready = await this.readReady();
      } catch (error) {
        return {
          outcome: "failed",
          message: error instanceof Error ? error.message : "The screen couldn't be read. Nothing was sent.",
        };
      }
      if (ready.items.some((item) => item.name.toLowerCase().includes(wanted) || item.value?.toLowerCase().includes(wanted) === true)) {
        return { outcome: "done" };
      }
      const remaining = end - this.deps.now().getTime();
      if (remaining <= 0) return { outcome: "failed", message: "The text didn't show up in time." };
      await this.deps.sleep(Math.min(WAIT_POLL_MS, remaining));
    }
  }

  private send(input: ScreenInput): void {
    try {
      this.deps.sendInput(this.serial, this.display, input);
    } catch (error) {
      this.gone = true;
      throw error;
    }
  }

  private paste(text: string): void {
    const paste = this.deps.pasteText;
    if (paste === undefined) throw new Error("This text isn't plain ASCII, and pasting it isn't available.");
    try {
      paste.call(this.deps, this.serial, this.display, text);
    } catch (error) {
      this.gone = true;
      throw error;
    }
  }

  private liftAll(): void {
    for (const [pointerId, at] of this.fingers) this.liftAt(pointerId, at);
  }

  private lift(pointerId: number): void {
    const at = this.fingers.get(pointerId);
    if (at !== undefined) this.liftAt(pointerId, at);
  }

  private liftAt(pointerId: number, at: Point): void {
    if (!this.fingers.delete(pointerId)) return;
    try {
      this.deps.sendInput(this.serial, this.display, { kind: "touch", action: "up", x: at.x, y: at.y, pointerId });
    } catch {
      // Lifting is best effort; the error that stopped the gesture stays the one reported.
    }
  }

  private async tap(point: Point, signal: AbortSignal): Promise<boolean> {
    const pointerId = POINTER_ID;
    this.fingers.set(pointerId, point);
    try {
      this.send({ kind: "touch", action: "down", x: point.x, y: point.y, pointerId });
      await this.deps.sleep(TAP_HOLD_MS);
      if (signal.aborted || !this.fingers.has(pointerId)) {
        this.lift(pointerId);
        return false;
      }
      this.fingers.set(pointerId, point);
      this.send({ kind: "touch", action: "up", x: point.x, y: point.y, pointerId });
      this.fingers.delete(pointerId);
      return true;
    } catch (error) {
      this.lift(pointerId);
      throw error;
    }
  }

  private async fill(point: Point, text: string, signal: AbortSignal): Promise<boolean> {
    const tapped = await this.tap(point, signal);
    if (!tapped || signal.aborted) return false;
    this.send({ kind: "key", keycode: AndroidKey.a, ctrl: true });
    if (signal.aborted) return false;
    this.send({ kind: "key", keycode: AndroidKey.del, ctrl: false });
    if (signal.aborted) return false;
    this.typeText(text, signal);
    return !signal.aborted;
  }

  private typeText(text: string, signal: AbortSignal): void {
    const lines = plainAsciiLines(text);
    if (lines === undefined) {
      this.paste(text);
      return;
    }
    for (const [index, line] of lines.entries()) {
      if (signal.aborted) return;
      if (index > 0) this.send({ kind: "key", keycode: AndroidKey.enter, ctrl: false });
      if (signal.aborted) return;
      if (line !== "") this.send({ kind: "text", text: line });
    }
  }

  private async swipe(start: Point, end: Point, durationMs: number, signal: AbortSignal): Promise<boolean> {
    const path = linePath(start, end, durationMs);
    const pointerId = POINTER_ID;
    let elapsed = 0;
    try {
      for (const [index, point] of path.entries()) {
        const wait = point.at - elapsed;
        if (wait > 0) await this.deps.sleep(wait);
        elapsed = point.at;
        if (signal.aborted || (index > 0 && !this.fingers.has(pointerId))) {
          this.lift(pointerId);
          return false;
        }
        const action = index === 0 ? "down" : index === path.length - 1 ? "up" : "move";
        this.fingers.set(pointerId, { x: point.x, y: point.y });
        this.send({ kind: "touch", action, x: point.x, y: point.y, pointerId });
        if (action === "up") this.fingers.delete(pointerId);
      }
      return true;
    } catch (error) {
      this.lift(pointerId);
      throw error;
    }
  }
}

