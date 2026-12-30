import { evaluate, parseExpression, type AdapterValue, type Expression, type ExpressionScope } from "../../shared/adapters/expression.js";
import { readBar, readColor, readPicture, readShapes, sameCrop, textValue, type Crop, type KnownPicture, type KnownShape } from "../../shared/adapters/readers.js";
import { cropSize, type Adapter, type AdapterMark, type Area, type BoxReader } from "../../shared/adapters/schema.js";
import type { Size } from "../../shared/geometry.js";
import { findElement, type ScreenElements } from "./elements.js";

/** Ten looks a second. */
export const WATCH_INTERVAL_MS = 100;
/** In fast mode, looks are at least this far apart, so there are never more than 60 a second. */
export const FAST_LOOK_GAP_MS = Math.ceil(1000 / 60);
/** How long "what happened" can look back. */
const HISTORY_MS = 60_000;
const MAX_HISTORY = 300;
/** A value counts after two equal readings, and is unknown again after this many failed ones. */
const FORGET_AFTER = 5;
/** After this many looks in a row, what is still unknown is not on the screen. */
export const SETTLED_LOOKS = 4;
/** Checks which app is in front this often. It costs an adb call. */
const FOREGROUND_MS = 2000;
/** Below this, a letter in a text could be another one. */
const TEXT_CERTAINTY = 0.6;

/** A bar that keeps moving never reads the same twice, so readings this close agree. In percent. */
const BAR_STEP = 6;

function agrees(a: AdapterValue, b: AdapterValue | undefined, slack: number): boolean {
  return typeof a === "number" && typeof b === "number" ? Math.abs(a - b) <= slack : a === b;
}

export interface LookArea {
  readonly area: Area;
  readonly width: number;
  readonly height: number;
  /** Averages all pixels when shrinking, so thin lines stay. */
  readonly smooth?: boolean;
}

export interface WatchedScreen {
  /** The app in front, or undefined when the phone didn't say. */
  foreground(): Promise<string | undefined>;
  /** Cuts boxes out of the live picture. */
  look(areas: readonly LookArea[]): Promise<readonly Crop[]>;
  size(): Size | undefined;
  /** The line of text in a box. */
  text?(crop: Crop): Promise<{ readonly text: string; readonly certainty: number } | undefined>;
  /** The elements of a normal app. Only asked for when the adapter uses them. */
  elements(): Promise<ScreenElements | undefined>;
  /** Calls the listener with each new frame's arrival time. Returns a function that stops it. */
  onFrame?(listener: (at: number) => void): () => void;
}

export interface SampleBox {
  readonly area: Area;
  readonly crop: Crop;
}

/** What one look saw, kept while rules run so changed rules can be replayed later. */
export interface AdapterSample {
  /** When the look finished, in milliseconds. */
  readonly at: number;
  /** When the newest frame used by this look arrived, in milliseconds. */
  readonly frameAt: number;
  /** When the look started, in milliseconds. */
  readonly lookStartedAt: number;
  readonly screen: string | undefined;
  readonly stop: boolean;
  readonly values: Readonly<Record<string, AdapterValue | undefined>>;
  readonly boxes: Readonly<Record<string, SampleBox>>;
  readonly size: Size | undefined;
}

export interface AdapterChange {
  readonly at: number;
  readonly name: string;
  readonly from: AdapterValue | undefined;
  readonly to: AdapterValue | undefined;
}

export interface AdapterState {
  /** The recognised screen, or undefined when it isn't one the adapter knows. */
  readonly screen: string | undefined;
  readonly stop: boolean;
  /** undefined means it couldn't be read for certain. */
  readonly values: Readonly<Record<string, AdapterValue | undefined>>;
}

interface Tracked {
  value: AdapterValue | undefined;
  candidate: AdapterValue | undefined;
  misses: number;
}

function known(adapter: Adapter, name: string, kind: "shapes"): readonly KnownShape[];
function known(adapter: Adapter, name: string, kind: "pictures"): readonly KnownPicture[];
function known(adapter: Adapter, name: string, kind: "shapes" | "pictures"): readonly (KnownShape | KnownPicture)[] {
  const set = adapter.sets[name];
  return set?.kind === kind ? set.items : [];
}

/** Reads one value from its box. undefined means not certain. */
export function readValue(adapter: Adapter, reader: Exclude<BoxReader, { readonly read: "text" }>, crop: Crop): AdapterValue | undefined {
  switch (reader.read) {
    case "shapes": {
      const text = readShapes(crop, known(adapter, reader.set, "shapes"), reader.ink);
      if (text === undefined || text === "") return undefined;
      return textValue(text, reader.range);
    }
    case "picture":
      return readPicture(crop, known(adapter, reader.set, "pictures"));
    case "color":
      return readColor(crop, reader.color, reader.tolerance);
    case "bar":
      return readBar(crop, reader.color, reader.tolerance, reader.upright);
  }
}

function markSeen(adapter: Adapter, mark: Exclude<AdapterMark, { readonly element: unknown }>, crop: Crop): boolean {
  if ("color" in mark) return readColor(crop, mark.color, mark.tolerance);
  return readPicture(crop, known(adapter, mark.set, "pictures")) === mark.label;
}

/** The names a condition can use: this screen's values, "screen", the adapter's tables, and any extra names. */
export function scopeOf(adapter: Adapter, state: AdapterState, extra: Readonly<Record<string, string>> = {}): ExpressionScope {
  return {
    value: (name) => {
      if (name === "screen") return state.screen ?? "unknown";
      const given = extra[name];
      // cost[slot] with slot = card1 means the card in card1.
      if (given !== undefined) return Object.hasOwn(state.values, given) ? state.values[given] : given;
      return Object.hasOwn(state.values, name) ? state.values[name] : undefined;
    },
    table: (name, key) => {
      const table = adapter.tables[name];
      return table !== undefined && Object.hasOwn(table, key) ? table[key] : undefined;
    },
  };
}

export function holds(expression: Expression, scope: ExpressionScope): boolean {
  return evaluate(expression, scope) === true;
}

/** Watches one screen through an adapter for as long as someone needs it. */
export class AdapterWatcher {
  private current: AdapterState = { screen: undefined, stop: false, values: {} };
  private readonly tracked = new Map<string, Tracked>();
  private readonly changes: AdapterChange[] = [];
  /** The last box and text of each text value. A box that didn't change isn't read again. */
  private readonly texts = new Map<string, { readonly crop: Crop; readonly value: AdapterValue | undefined }>();
  private screenCandidate: string | undefined;
  private frontCheckedAt = -Infinity;
  private frontCheck: Promise<void> | undefined;
  private inFront = true;
  private users = 0;
  private rulesUsers = 0;
  private loop: Promise<void> | undefined;
  private readonly listeners = new Set<(state: AdapterState, sample: AdapterSample | undefined) => void>();
  private readonly failureListeners = new Set<(error: Error) => void>();
  private failure: Error | undefined;
  /** Counts finished looks, so a waiter can ask for a look that started after its call. */
  private looks = 0;
  /** Looks since watching started without a break. */
  private inARow = 0;
  private lookedAt = -Infinity;
  /** The newest frame's arrival time and count, for fast mode and timing. */
  private latestFrameAt: number | undefined;
  private frameSeq = 0;
  private lookedSeq = 0;
  private lastFastLookAt = -Infinity;
  private readonly frameWaiters = new Set<() => void>();
  private latestSample: AdapterSample | undefined;

  constructor(
    public adapter: Adapter,
    private readonly target: WatchedScreen,
    private readonly now: () => number,
    private readonly sleep: (ms: number) => Promise<void>,
    /** Watching started, moved to another screen, or stopped. */
    private readonly onView: (watching: boolean) => void = () => undefined,
  ) {}

  state(): AdapterState {
    return this.current;
  }

  /** True while someone else keeps this going, so what it knows is as new as another look. */
  upToDate(): boolean {
    return this.users > 0 && this.inFront && this.inARow >= SETTLED_LOOKS && this.now() - this.lookedAt < WATCH_INTERVAL_MS * 3;
  }

  /** The phone was just asked and has this app in front, so there's no need to ask again. */
  confirmFront(): void {
    this.frontCheckedAt = this.now();
    this.inFront = true;
  }

  /** What changed in the last ms, oldest first. */
  history(ms: number): readonly AdapterChange[] {
    const from = this.now() - ms;
    return this.changes.filter((change) => change.at >= from);
  }

  /** Keeps watching until the returned function is called. With rules, values with looks 1 count at once and fast adapters look on frames. */
  use(listener?: (state: AdapterState, sample: AdapterSample | undefined) => void, options?: { readonly rules?: boolean }): () => void {
    this.users++;
    if (options?.rules === true) this.rulesUsers++;
    if (listener !== undefined) this.listeners.add(listener);
    this.loop ??= this.run();
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.users--;
      if (options?.rules === true) this.rulesUsers--;
      if (listener !== undefined) this.listeners.delete(listener);
      if (this.users === 0 || options?.rules === true) this.wake();
    };
  }

  /** Calls the listener when watching stopped because reading failed too often. Returns a function that stops it. */
  onFailure(listener: (error: Error) => void): () => void {
    this.failureListeners.add(listener);
    return () => this.failureListeners.delete(listener);
  }

  /**
   * Waits until the condition is true, or time runs out. check runs on every look and throws
   * when the agent has to stop. Looks from before this call don't count.
   */
  async until(met: (state: AdapterState, looks: number) => boolean, timeoutMs: number, check: () => void): Promise<boolean> {
    const release = this.use();
    const started = this.now();
    const from = this.looks;
    try {
      for (;;) {
        check();
        if (this.failure !== undefined) throw this.failure;
        // Two looks, because a value counts only after two equal readings.
        if (this.looks >= from + 2 && met(this.current, this.looks - from)) return true;
        if (this.now() - started >= timeoutMs) return false;
        await this.sleep(WATCH_INTERVAL_MS / 4);
      }
    } finally {
      release();
    }
  }

  private isFast(): boolean {
    return this.rulesUsers > 0 && this.adapter.fast && this.target.onFrame !== undefined;
  }

  private startFrontCheck(): Promise<void> {
    if (this.frontCheck !== undefined) return this.frontCheck;
    const packageName = this.adapter.package;
    const work = (async () => {
      try {
        const front = await this.target.foreground();
        this.inFront = front === undefined || front === packageName;
        // Stop acting at once when another app is in front.
        if (!this.inFront) this.forget();
      } finally {
        this.frontCheckedAt = this.now();
        this.frontCheck = undefined;
      }
    })();
    this.frontCheck = work;
    return work;
  }

  private async run(): Promise<void> {
    this.failure = undefined;
    this.inARow = 0;
    this.onView(true);
    const stopFrames = this.target.onFrame?.((at) => this.noteFrame(at));
    let failures = 0;
    let first = true;
    try {
      while (this.users > 0) {
        const started = this.now();
        if (this.isFast() && !first) {
          const ready = await this.waitForFastFrame();
          if (this.users <= 0) break;
          if (!ready) {
            await this.sleep(Math.max(10, WATCH_INTERVAL_MS - (this.now() - started)));
            if (this.users <= 0) break;
          }
        }
        const lookStarted = this.now();
        this.lastFastLookAt = lookStarted;
        try {
          await this.lookOnce();
          failures = 0;
          this.looks++;
          this.inARow++;
          this.lookedAt = this.now();
          for (const listener of this.listeners) listener(this.current, this.latestSample);
        } catch (error) {
          // One lost picture is fine, for example while the screen turns.
          if (++failures >= 5) {
            this.failure = error instanceof Error ? error : new Error(String(error));
            this.forget();
            for (const listener of this.failureListeners) listener(this.failure);
            break;
          }
        }
        first = false;
        if (this.users <= 0) break;
        if (!this.isFast()) {
          await this.sleep(Math.max(10, WATCH_INTERVAL_MS - (this.now() - started)));
        }
      }
    } finally {
      stopFrames?.();
    }
    this.loop = undefined;
    // Someone may have started waiting while the last look was running.
    if (this.users > 0 && this.failure === undefined) this.loop = this.run();
    else this.onView(false);
  }

  private noteFrame(at: number): void {
    this.frameSeq++;
    this.latestFrameAt = at;
    this.wake();
  }

  private wake(): void {
    const waiters = [...this.frameWaiters];
    this.frameWaiters.clear();
    for (const waiter of waiters) waiter();
  }

  private waitForSignal(): Promise<void> {
    return new Promise((resolve) => this.frameWaiters.add(resolve));
  }

  /** Waits until a new frame is ready and the 60 a second limit allows another look. */
  private async waitForFastFrame(): Promise<boolean> {
    const gap = FAST_LOOK_GAP_MS - (this.now() - this.lastFastLookAt);
    if (gap > 0 && Number.isFinite(gap)) await this.sleep(gap);
    while (this.users > 0 && this.isFast()) {
      if (this.frameSeq > this.lookedSeq) return true;
      await this.waitForSignal();
    }
    return false;
  }

  /** One look: which screen is this, and what do its boxes say? */
  async lookOnce(): Promise<void> {
    const lookStartedAt = this.now();
    this.lookedSeq = this.frameSeq;
    const frameAt = Math.min(this.latestFrameAt ?? lookStartedAt, lookStartedAt);
    const due = lookStartedAt - this.frontCheckedAt >= FOREGROUND_MS;
    if (this.isFast()) {
      // Next to the looks: the check runs in the background and the last answer counts until it is there.
      if (due && this.frontCheck === undefined) void this.startFrontCheck().catch(() => undefined);
    } else if (due) {
      await this.startFrontCheck();
    }
    if (!this.inFront) {
      this.forget();
      this.finishSample(lookStartedAt, frameAt, {});
      return;
    }
    const video = this.target.size();
    if (video === undefined) throw new Error("The screen is not running. Open it and try again.");
    const { adapter } = this;
    const areas: LookArea[] = [];
    const add = (kind: BoxReader["read"], area: Area): number =>
      areas.push({ area, ...cropSize(kind, area, video) }) - 1;
    const screens = Object.entries(adapter.screens).map(([name, screen]) => ({
      name,
      marks: screen.when.map((mark) => ({
        mark,
        at: "element" in mark ? -1 : add("color" in mark ? "color" : "picture", mark.area),
      })),
    }));
    const before = this.current.screen;
    const readers = Object.entries(before === undefined ? {} : (adapter.screens[before]?.values ?? {})).map(
      ([name, reader]) => ({ name, reader, at: reader.read === "element" ? -1 : add(reader.read, reader.area) }),
    );
    const needsElements =
      readers.some(({ reader }) => reader.read === "element") || screens.some(({ marks }) => marks.some(({ mark }) => "element" in mark));
    if (areas.length === 0 && !needsElements) {
      this.finishSample(lookStartedAt, frameAt, {});
      return;
    }
    const crops = areas.length === 0 ? [] : await this.target.look(areas);
    const nodes = needsElements ? ((await this.target.elements())?.nodes ?? []) : [];
    if (!this.inFront) {
      this.forget();
      this.finishSample(lookStartedAt, frameAt, {});
      return;
    }
    const seen = screens.find(({ marks }) =>
      marks.every(({ mark, at }) => {
        if ("element" in mark) return findElement(nodes, mark.element) !== undefined;
        const crop = crops[at];
        return crop !== undefined && markSeen(adapter, mark, crop);
      }),
    )?.name;

    if (seen !== before) {
      // Like values, a screen counts after two looks. Animations between screens don't flicker through.
      const sure = seen === this.screenCandidate;
      this.screenCandidate = seen;
      if (sure) this.enter(seen);
      this.finishSample(lookStartedAt, frameAt, {});
      return;
    }
    this.screenCandidate = seen;
    const boxes: Record<string, SampleBox> = {};
    for (const { name, reader, at } of readers) {
      if (reader.read === "element") {
        const found = findElement(nodes, reader.element);
        const text = found === undefined ? "" : (found.text === "" ? found.description : found.text).trim();
        this.track(name, text === "" ? undefined : /^\d{1,15}$/.test(text) ? Number(text) : text, 0, 2);
        continue;
      }
      const crop = crops[at];
      if (crop === undefined) continue;
      boxes[name] = { area: reader.area, crop };
      const looks = this.rulesUsers > 0 && (reader.read === "color" || reader.read === "picture") ? reader.looks : 2;
      if (reader.read === "text") this.track(name, await this.readText(name, crop, reader.range), 0, 2);
      else this.track(name, readValue(adapter, reader, crop), reader.read === "bar" ? BAR_STEP : 0, looks);
    }
    if (!this.inFront) {
      this.forget();
      this.finishSample(lookStartedAt, frameAt, {});
      return;
    }
    this.publish();
    this.finishSample(lookStartedAt, frameAt, boxes);
  }

  private finishSample(lookStartedAt: number, frameAt: number, boxes: Readonly<Record<string, SampleBox>>): void {
    const size = this.target.size();
    this.latestSample = {
      at: this.now(),
      frameAt,
      lookStartedAt,
      screen: this.current.screen,
      stop: this.current.stop,
      values: this.current.values,
      boxes,
      size,
    };
  }

  private async readText(name: string, crop: Crop, range: readonly [number, number] | undefined): Promise<AdapterValue | undefined> {
    if (this.target.text === undefined) throw new Error("Reading text isn't available in this Ghosthands build.");
    const before = this.texts.get(name);
    if (before !== undefined && sameCrop(before.crop, crop)) return before.value;
    const line = await this.target.text(crop);
    const value = line === undefined || line.certainty < TEXT_CERTAINTY ? undefined : textValue(line.text, range);
    this.texts.set(name, { crop, value });
    return value;
  }

  private track(name: string, reading: AdapterValue | undefined, slack: number, looks: number): void {
    const entry = this.tracked.get(name) ?? { value: undefined, candidate: undefined, misses: 0 };
    this.tracked.set(name, entry);
    if (reading === undefined) {
      if (++entry.misses >= FORGET_AFTER) this.change(name, entry, undefined);
      return;
    }
    entry.misses = 0;
    if (looks <= 1 || agrees(reading, entry.candidate, slack)) this.change(name, entry, reading);
    entry.candidate = reading;
  }

  private change(name: string, entry: Tracked, to: AdapterValue | undefined): void {
    if (entry.value === to) return;
    this.note(name, entry.value, to);
    entry.value = to;
  }

  private note(name: string, from: AdapterValue | undefined, to: AdapterValue | undefined): void {
    this.changes.push({ at: this.now(), name, from, to });
    const oldest = this.now() - HISTORY_MS;
    while (this.changes.length > MAX_HISTORY || (this.changes[0]?.at ?? Infinity) < oldest) this.changes.shift();
  }

  private enter(screen: string | undefined): void {
    this.note("screen", this.current.screen, screen);
    this.tracked.clear();
    this.texts.clear();
    const definition = screen === undefined ? undefined : this.adapter.screens[screen];
    for (const name of Object.keys(definition?.values ?? {})) {
      this.tracked.set(name, { value: undefined, candidate: undefined, misses: 0 });
    }
    this.current = { screen, stop: definition?.stop === true, values: {} };
    this.publish();
    if (this.loop !== undefined) this.onView(true);
  }

  private forget(): void {
    this.screenCandidate = undefined;
    if (this.current.screen !== undefined) this.enter(undefined);
  }

  private publish(): void {
    this.current = {
      ...this.current,
      values: Object.fromEntries([...this.tracked].map(([name, entry]) => [name, entry.value])),
    };
  }
}

/** Checks a condition an agent wrote against what the adapter can read, with a helpful error. */
export function readCondition(adapter: Adapter, source: string): Expression {
  const expression = parseExpression(source);
  const values = new Set(["screen", ...Object.values(adapter.screens).flatMap((screen) => Object.keys(screen.values))]);
  const check = (e: Expression): void => {
    if (e.kind === "name" && !values.has(e.name)) {
      throw new Error(`${adapter.name} has no value named ${e.name}. It can read: ${[...values].join(", ")}.`);
    }
    if (e.kind === "lookup") {
      if (adapter.tables[e.table] === undefined) throw new Error(`${adapter.name} has no table named ${e.table}.`);
      check(e.key);
    } else if (e.kind === "not") check(e.of);
    else if (e.kind !== "name" && e.kind !== "value") {
      check(e.left);
      check(e.right);
    }
  };
  check(expression);
  return expression;
}
