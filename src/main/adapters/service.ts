import { parseExpression, type AdapterValue } from "../../shared/adapters/expression.js";
import { learnShapes, pictureCells, sameLook, type Crop } from "../../shared/adapters/readers.js";
import { cropSize, fillIn, parseCall, type ActionCall, type Adapter, type AdapterElement, type AdapterRule, type AdapterStep, type Area } from "../../shared/adapters/schema.js";
import type { AdapterMoveResult, AdapterReading, AdapterReplayMoment, AdapterReplayResult, AdapterRuleTiming, AdapterSummary, AdapterWatch } from "../../shared/adapters/state.js";
import type { Size } from "../../shared/geometry.js";
import { elementPlace, findElement, type ScreenElements } from "./elements.js";
import {
  EFFECT_MS,
  EXPECT_MS,
  MAX_MOMENTS,
  RuleHistory,
  keepMoments,
  momentFromHistory,
  replayRules,
  secondsAgo,
  type RuleMoment,
} from "./replay.js";
import type { AdapterStore } from "./store.js";
import { AdapterWatcher, SETTLED_LOOKS, holds, readCondition, scopeOf, type AdapterChange, type AdapterSample, type LookArea } from "./watcher.js";

/** Enough examples of one digit or picture to know it again. More would only slow reading down. */
const MAX_EXAMPLES = 8;
/** A routine in a normal app waits this long for the next element to appear. */
const APPEAR_MS = 4000;
/** Only the newest timings of one run are kept. */
const MAX_TIMINGS = 1000;

interface RuleRun {
  readonly stats: RuleTiming[];
  readonly package: string;
  readonly displayKey: string;
  readonly canAct: (screen: string | undefined) => boolean;
  history: RuleHistory;
  screen: string | undefined;
}

interface RuleTiming {
  readonly waitingMs: number;
  readonly readingMs: number;
  readonly decidingMs: number;
  readonly sendingMs: number;
}

interface PerformTiming {
  readonly frameAt: number;
  readonly lookStartedAt: number;
  readonly sampleAt: number;
  readonly chosenAt: number;
  readonly record: (timing: RuleTiming) => void;
}

function medianOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value =
    sorted.length % 2 === 0
      ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
      : (sorted[middle] ?? 0);
  return Math.round(value);
}

function summarizeTimings(timings: readonly RuleTiming[], lastRun = false): AdapterRuleTiming {
  const totals = timings.map((timing) => timing.waitingMs + timing.readingMs + timing.decidingMs + timing.sendingMs);
  return {
    count: timings.length,
    medianMs: medianOf(totals),
    slowestMs: timings.length === 0 ? 0 : Math.round(Math.max(...totals)),
    waitingMs: medianOf(timings.map((timing) => timing.waitingMs)),
    readingMs: medianOf(timings.map((timing) => timing.readingMs)),
    decidingMs: medianOf(timings.map((timing) => timing.decidingMs)),
    sendingMs: medianOf(timings.map((timing) => timing.sendingMs)),
    ...(lastRun ? { lastRun: true } : {}),
  };
}

export interface AdapterHost {
  readonly store: AdapterStore;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  foreground(serial: string, display: string): Promise<string | undefined>;
  /** Boxes of the live picture, or of a kept screenshot. */
  look(serial: string, display: string, areas: readonly LookArea[], still?: string): Promise<readonly Crop[]>;
  size(serial: string, display: string): Size | undefined;
  /** The line of text in a box. */
  text?(crop: Crop): Promise<{ readonly text: string; readonly certainty: number } | undefined>;
  elements(serial: string, display: string): Promise<ScreenElements | undefined>;
  /** Calls the listener with each new frame's arrival time while watching. */
  frames?: ((serial: string, display: string, listener: (at: number) => void) => () => void) | undefined;
  /** Draws the watched boxes, or takes them away when there are none. */
  show(watch: AdapterWatch): void;
}

/** What an action does on the screen, supplied by the hub so every touch is checked and drawn. */
export interface AdapterHands {
  /** Throws when the agent has to stop: paused, held by the user, disconnected. */
  check(): void;
  /** Runs one action without another touch in between. */
  exclusive<T>(work: () => Promise<T>): Promise<T>;
  tap(point: readonly [number, number], label: string): Promise<void>;
  hold(point: readonly [number, number], ms: number, label: string): Promise<void>;
  swipe(from: readonly [number, number], to: readonly [number, number], ms: number, label: string): Promise<void>;
  type(text: string, label: string): Promise<void>;
  key(key: "back" | "enter", label: string): Promise<void>;
  goTo(destination: string): Promise<void>;
}

export interface AdapterMove {
  readonly do: string;
  readonly when?: string | undefined;
}

export interface TeachRequest {
  readonly package: string;
  readonly set: string;
  readonly area: Area;
  /** The text in the box, to learn its letters. */
  readonly text?: string | undefined;
  /** A name for the picture in the box. */
  readonly label?: string | undefined;
  readonly ink?: "light" | "dark" | undefined;
  /** Forget earlier examples that look the same but have another name. */
  readonly replace?: boolean | undefined;
}

export function describeAction(name: string, action: Adapter["screens"][string]["actions"][string]): string {
  return [name, ...action.params.map((param) => param.values === undefined ? `"${param.name}"` : `${param.name}(${param.values.join("|")})`)].join(" ");
}

export function summarizeAdapter(adapter: Adapter): AdapterSummary {
  return {
    package: adapter.package,
    name: adapter.name,
    ...(adapter.madeBy === undefined ? {} : { madeBy: adapter.madeBy }),
    notes: adapter.notes,
    screens: Object.entries(adapter.screens).map(([name, screen]) => ({
      name,
      stop: screen.stop,
      values: Object.keys(screen.values),
      actions: Object.entries(screen.actions).map(([action, definition]) => describeAction(action, definition)),
    })),
    rules: adapter.rules.map((rule) => `when ${rule.when}, ${rule.do}`),
    learned: Object.fromEntries(
      Object.entries(adapter.sets).map(([name, set]) => [name, [...new Set(set.items.map((item) => item.label))]]),
    ),
  };
}

function say(value: AdapterValue | undefined): string {
  return value === undefined ? "unknown" : String(value);
}

/** One line per value: its first and last reading, so five small steps read as one change. */
export function describeChanges(changes: readonly AdapterChange[]): string[] {
  const spans = new Map<string, { from: AdapterValue | undefined; to: AdapterValue | undefined }>();
  for (const { name, from, to } of changes) {
    const span = spans.get(name);
    if (span === undefined) spans.set(name, { from, to });
    else span.to = to;
  }
  return [...spans].filter(([, { from, to }]) => from !== to).map(([name, { from, to }]) => `${name} ${say(from)} to ${say(to)}`);
}

export class AdapterService {
  private readonly watchers = new Map<string, AdapterWatcher>();
  /** Rules that are running now, by watcher. */
  private readonly ruleRuns = new Map<AdapterWatcher, RuleRun>();
  /** Timing of the last finished run, until the next run starts. */
  private readonly lastRuns = new Map<AdapterWatcher, RuleTiming[]>();
  /** Kept moments for each phone display, newest first. */
  private readonly ruleMoments = new Map<string, RuleMoment[]>();

  constructor(private readonly host: AdapterHost) {}

  private displayKey(serial: string, display: string): string {
    return `${serial}\u0000${display}`;
  }

  list(): AdapterSummary[] {
    return this.host.store.list().map(summarizeAdapter);
  }

  /** Saves an adapter. What was learned before stays, unless the new one brings its own. */
  save(raw: unknown, madeBy?: string): AdapterSummary {
    const incoming = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? { ...raw } : raw;
    if (typeof incoming === "object" && incoming !== null && "package" in incoming && typeof incoming.package === "string") {
      const before = this.host.store.get(incoming.package);
      const sets = "sets" in incoming && typeof incoming.sets === "object" && incoming.sets !== null ? incoming.sets : {};
      Object.assign(incoming, { sets: { ...before?.sets, ...sets }, ...(madeBy === undefined ? {} : { madeBy }) });
    }
    return summarizeAdapter(this.keep(this.host.store.save(incoming)));
  }

  text(packageName: string, withLearned: boolean): string | undefined {
    const adapter = this.host.store.get(packageName);
    if (adapter === undefined) return undefined;
    const { sets, ...rest } = adapter;
    return `${JSON.stringify(withLearned ? { ...rest, sets } : rest, null, 2)}\n`;
  }

  saveText(text: string): AdapterSummary {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch (error) {
      throw new Error(`That isn't valid JSON: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
    return this.save(raw);
  }

  delete(packageName: string): boolean {
    return this.host.store.delete(packageName);
  }

  /** Learns the letters or the picture in a box on the screen. Returns what the set knows now. */
  async teach(serial: string, display: string, request: TeachRequest, still?: string): Promise<readonly string[]> {
    const adapter = this.named(request.package);
    if ((request.text === undefined) === (request.label === undefined)) {
      throw new Error("Give either text (to learn letters) or label (to learn a picture).");
    }
    const kind = request.text === undefined ? "pictures" : "shapes";
    const existing = adapter.sets[request.set];
    if (existing !== undefined && existing.kind !== kind) {
      throw new Error(`${request.set} holds ${existing.kind}. Use another set name for ${kind}.`);
    }
    const video = this.host.size(serial, display);
    if (video === undefined) throw new Error("The screen is not running. Take a screenshot first, so it opens.");
    const size = cropSize(kind === "shapes" ? "shapes" : "picture", request.area, video);
    const [crop] = await this.host.look(serial, display, [{ area: request.area, ...size }], still);
    if (crop === undefined) throw new Error("The window returned no picture. Try again.");
    const learned =
      request.text !== undefined
        ? learnShapes(crop, request.text, request.ink)
        : [{ label: request.label ?? "", cells: pictureCells(crop) }];
    const before = (existing?.items ?? []).filter((old) => {
      const clash = learned.find((item) => item.label !== old.label && sameLook(item, old));
      if (clash === undefined) return true;
      if (request.replace === true) return false;
      throw new Error(
        `This looks the same as ${old.label}, which was taught before, so it can't also be ${clash.label}. Look at a new screenshot. If ${old.label} was the mistake, teach again with replace true.`,
      );
    });
    // Newest first, so a wrong example is pushed out by teaching the right one.
    const counts = new Map<string, number>();
    const items = [...learned, ...before].filter((item) => {
      const count = (counts.get(item.label) ?? 0) + 1;
      counts.set(item.label, count);
      return count <= MAX_EXAMPLES;
    });
    this.keep(this.host.store.save({ ...adapter, sets: { ...adapter.sets, [request.set]: { kind, items } } }));
    return [...counts.keys()].toSorted();
  }

  /** The adapter for the app in front. */
  async find(serial: string, display: string): Promise<Adapter> {
    const front = await this.host.foreground(serial, display);
    if (front === undefined) throw new Error("The phone didn't say which app is open. Unlock it and try again.");
    const adapter = this.host.store.get(front);
    if (adapter === undefined) {
      throw new Error(`There is no adapter for ${front} yet. Look at it with screenshot and make one with save_adapter.`);
    }
    if (Object.keys(adapter.screens).length === 0) throw new Error(`The adapter for ${adapter.name} has no screens yet. Add them with save_adapter.`);
    return adapter;
  }

  /** The app in front. An adapter that is watching already knows it. */
  front(serial: string, display: string): Promise<string | undefined> {
    const running = [...this.watchers].find(([key, item]) => key.startsWith(`${serial}\u0000${display}\u0000`) && item.upToDate())?.[1];
    return running === undefined ? this.host.foreground(serial, display) : Promise.resolve(running.adapter.package);
  }

  async read(serial: string, display: string, seconds: number, check: () => void): Promise<AdapterReading> {
    check();
    const running = [...this.watchers].find(([key, item]) => key.startsWith(`${serial}\u0000${display}\u0000`) && item.upToDate())?.[1];
    if (running !== undefined) return this.reading(running, seconds * 1000);
    const watcher = this.watcher(serial, display, await this.find(serial, display));
    watcher.confirmFront();
    // Some values are only there at times, so a missing one doesn't hold up the others for long.
    await watcher.until(
      (state, looks) =>
        state.screen !== undefined && (looks > SETTLED_LOOKS || Object.values(state.values).every((value) => value !== undefined)),
      900,
      check,
    );
    return this.reading(watcher, seconds * 1000);
  }

  async wait(
    serial: string,
    display: string,
    condition: string,
    timeoutMs: number,
    check: () => void,
  ): Promise<{ readonly met: boolean; readonly waitedMs: number; readonly state: AdapterReading }> {
    const adapter = await this.find(serial, display);
    const expression = readCondition(adapter, condition);
    const watcher = this.watcher(serial, display, adapter);
    const started = this.host.now();
    const met = await watcher.until((state) => holds(expression, scopeOf(watcher.adapter, state)), timeoutMs, check);
    const waitedMs = this.host.now() - started;
    return { met, waitedMs, state: this.reading(watcher, waitedMs) };
  }

  /** Does named actions one after another, each as soon as its own condition is true. */
  async play(
    serial: string,
    display: string,
    moves: readonly AdapterMove[],
    timeoutMs: number,
    hands: AdapterHands,
  ): Promise<{ readonly moves: readonly AdapterMoveResult[]; readonly state: AdapterReading }> {
    const adapter = await this.find(serial, display);
    // Everything is checked before the first touch, so a typo in the last move doesn't leave a game half played.
    const planned = moves.map((move) => ({
      call: parseCall(adapter, move.do),
      when: move.when === undefined ? undefined : readCondition(adapter, move.when),
    }));
    const watcher = this.watcher(serial, display, adapter);
    const release = watcher.use();
    const started = this.host.now();
    const results: AdapterMoveResult[] = [];
    try {
      for (const { call, when } of planned) {
        const left = Math.max(0, timeoutMs - (this.host.now() - started));
        const ready = await watcher.until(
          (state) =>
            state.stop || (this.blocked(watcher, call) === undefined && (when === undefined || holds(when, scopeOf(watcher.adapter, state)))),
          Math.max(left, 400),
          () => hands.check(),
        );
        if (!ready || watcher.state().stop) {
          const problem = this.blocked(watcher, call) ?? "Its condition didn't become true in time.";
          results.push({ do: call.shown, ok: false, problem, changed: [] });
          break;
        }
        results.push(await this.perform(watcher, call, hands, { serial, display }));
        if (results.at(-1)?.ok === false) break;
      }
      return { moves: results, state: this.reading(watcher, 0) };
    } finally {
      release();
    }
  }

  /**
   * Runs rules without any model until stop() is called. Rules never overlap: while one acts,
   * the others wait for the next look.
   */
  async start(
    serial: string,
    display: string,
    rules: readonly AdapterRule[] | undefined,
    hands: AdapterHands,
    on: {
      /** True when the rules should end, false when they should only skip this moment. */
      readonly ends: () => boolean;
      readonly acted: (result: AdapterMoveResult) => void;
      readonly ended: () => void;
    },
  ): Promise<{ readonly adapter: Adapter; readonly stop: () => void }> {
    const adapter = await this.find(serial, display);
    const active = (rules ?? adapter.rules).map((rule, index) => ({
      rule,
      index,
      call: parseCall(adapter, rule.do),
      when: readCondition(adapter, rule.when),
      last: -Infinity,
    }));
    if (active.length === 0) throw new Error(`${adapter.name} has no rules. Give some with rules.`);
    const watcher = this.watcher(serial, display, adapter);
    const displayKey = this.displayKey(serial, display);
    const screensWithRules = new Set(active.flatMap(({ call }) => [...call.screens]));
    const run: RuleRun = {
      stats: [],
      package: adapter.package,
      displayKey,
      canAct: (screen) => screen !== undefined && screensWithRules.has(screen),
      history: new RuleHistory(),
      screen: undefined,
    };
    this.ruleRuns.set(watcher, run);
    this.lastRuns.delete(watcher);
    let busy = false;
    let stopped = false;
    let stopFailure: (() => void) | undefined;
    const stop = (): void => {
      if (stopped) return;
      stopped = true;
      stopFailure?.();
      const current = this.ruleRuns.get(watcher);
      if (current === run) {
        this.sealRun(run, run.screen);
        this.ruleRuns.delete(watcher);
        this.lastRuns.set(watcher, run.stats.slice(-MAX_TIMINGS));
      }
      release();
      on.ended();
    };
    stopFailure = watcher.onFailure(() => {
      if (!stopped) stop();
    });
    const release = watcher.use(
      (state, sample) => {
        if (stopped) return;
        if (sample !== undefined) this.observeScreen(run, sample);
        if (on.ends()) {
          stop();
          return;
        }
        if (state.stop) {
          stop();
          return;
        }
        if (busy || state.screen === undefined) return;
        const now = this.host.now();
        const next = active.find(
          ({ rule, call, when, last }) =>
            now - last >= rule.atMostEveryMs &&
            this.blocked(watcher, call) === undefined &&
            holds(when, scopeOf(watcher.adapter, state)),
        );
        if (next === undefined) return;
        busy = true;
        next.last = now;
        const sampleAt = sample?.at ?? now;
        const lookStartedAt = sample?.lookStartedAt ?? sampleAt;
        const frameAt = sample?.frameAt ?? lookStartedAt;
        run.history.rememberAction({
          at: now,
          ruleIndex: next.index,
          when: next.rule.when,
          do: next.call.shown,
          screen: state.screen,
        });
        this.perform(watcher, next.call, hands, { serial, display }, {
          waitForEffect: next.rule.wait !== false,
          timing: {
            frameAt,
            lookStartedAt,
            sampleAt,
            chosenAt: now,
            record: (timing) => {
              run.stats.push(timing);
              if (run.stats.length > MAX_TIMINGS) run.stats.shift();
            },
          },
        })
          .then(on.acted, () => undefined)
          .finally(() => {
            busy = false;
          });
      },
      { rules: true },
    );
    return { adapter, stop };
  }

  /** Keeps only the looks on a screen where the rules can act, sealing the seconds before each change. */
  private observeScreen(run: RuleRun, sample: AdapterSample): void {
    const screen = sample.screen;
    const actable = screen !== undefined && !sample.stop && run.canAct(screen);
    if (actable) {
      if (run.screen !== undefined && run.screen !== screen) {
        this.sealRun(run, screen);
        run.history = new RuleHistory();
      }
      run.screen = screen;
      run.history.rememberSample(sample);
      return;
    }
    if (run.screen === undefined) return;
    this.sealRun(run, screen);
    run.history = new RuleHistory();
    run.screen = undefined;
  }

  private sealRun(run: RuleRun, followedBy: string | undefined): void {
    if (run.screen === undefined) return;
    const moment = momentFromHistory(run.history, run.package, run.screen, followedBy);
    if (moment === undefined) return;
    this.ruleMoments.set(run.displayKey, keepMoments([moment, ...(this.ruleMoments.get(run.displayKey) ?? [])], this.host.now()));
  }

  private momentsFor(
    serial: string,
    display: string,
    packageName: string | undefined,
    now: number,
  ): readonly { readonly moment: RuleMoment; readonly live: boolean }[] {
    const key = this.displayKey(serial, display);
    const sealed = keepMoments(this.ruleMoments.get(key) ?? [], now);
    this.ruleMoments.set(key, sealed);
    const active: { readonly moment: RuleMoment; readonly live: boolean }[] = [];
    for (const run of this.ruleRuns.values()) {
      if (run.displayKey !== key) continue;
      if (packageName !== undefined && run.package !== packageName) continue;
      if (run.screen === undefined) continue;
      const moment = momentFromHistory(run.history, run.package, run.screen, undefined);
      if (moment !== undefined) active.push({ moment, live: true });
    }
    const combined = [
      ...active,
      ...sealed
        .filter((entry) => packageName === undefined || entry.package === packageName)
        .map((moment) => ({ moment, live: false })),
    ].toSorted((a, b) => b.moment.endAt - a.moment.endAt);
    return combined.slice(0, MAX_MOMENTS);
  }

  /** Forgets kept moments, for one phone or all, when agents lose access. */
  forgetMoments(serial?: string, display?: string): void {
    for (const key of this.ruleMoments.keys()) {
      const [entrySerial, entryDisplay] = key.split("\u0000");
      if (serial !== undefined && entrySerial !== serial) continue;
      if (display !== undefined && entryDisplay !== display) continue;
      this.ruleMoments.delete(key);
    }
    for (const run of this.ruleRuns.values()) {
      if (serial !== undefined) {
        const [entrySerial] = run.displayKey.split("\u0000");
        if (entrySerial !== serial) continue;
      }
      if (display !== undefined) {
        const [, entryDisplay] = run.displayKey.split("\u0000");
        if (entryDisplay !== display) continue;
      }
      run.history = new RuleHistory();
      run.screen = undefined;
    }
  }

  /** Replays rules against one kept moment of the last five seconds, without touching the phone. */
  replay(
    serial: string,
    display: string,
    packageName: string | undefined,
    rules: readonly AdapterRule[] | undefined,
    now: number,
    momentNumber = 1,
  ): AdapterReplayResult {
    const moments = this.momentsFor(serial, display, packageName, now);
    if (moments.length === 0) {
      return { moment: 1, moments: [], seconds: 0, looks: 0, would: [], did: [] };
    }
    const chosen = moments[momentNumber - 1];
    if (chosen === undefined) {
      throw new Error(
        `There ${moments.length === 1 ? "is 1 moment" : `are ${moments.length} moments`}. Pass moment from 1 to ${moments.length}.`,
      );
    }
    const adapter = this.host.store.get(chosen.moment.package);
    if (adapter === undefined) throw new Error(`There is no adapter for ${chosen.moment.package} any more.`);
    const activeRules = rules ?? adapter.rules;
    if (activeRules.length === 0) throw new Error(`${adapter.name} has no rules. Give some with rules.`);
    const info: AdapterReplayMoment[] = moments.map(({ moment, live }, index) => ({
      moment: index + 1,
      package: moment.package,
      screen: moment.screen,
      followedBy: moment.followedBy,
      ...(live ? { live: true } : {}),
      secondsAgo: secondsAgo(now, moment.endAt),
      seconds: moment.seconds,
      looks: moment.looks,
    }));
    const snapshot = {
      samples: chosen.moment.samples,
      actions: chosen.moment.actions,
      seconds: chosen.moment.seconds,
      looks: chosen.moment.looks,
    };
    return replayRules(adapter, activeRules, snapshot, now, { moment: momentNumber, moments: info });
  }

  /** Why an action can't happen right now, or undefined when it can. */
  private blocked(watcher: AdapterWatcher, call: ActionCall): string | undefined {
    const state = watcher.state();
    if (state.stop) return `${state.screen} is a screen where everything stops. Ask the user to continue there.`;
    if (state.screen === undefined) return "Ghosthands doesn't recognise this screen. Look at it with screenshot.";
    if (!call.screens.includes(state.screen)) {
      return `${call.action} works on ${call.screens.join(", ")}, but the phone shows ${state.screen}.`;
    }
    const needs = watcher.adapter.screens[state.screen]?.actions[call.action]?.needs;
    if (needs !== undefined && !holds(parseExpression(needs), scopeOf(watcher.adapter, state, call.params))) {
      return `${call.action} needs ${needs}, which wasn't true.`;
    }
    return undefined;
  }

  private async perform(
    watcher: AdapterWatcher,
    call: ActionCall,
    hands: AdapterHands,
    where: { readonly serial: string; readonly display: string },
    options?: { readonly waitForEffect?: boolean; readonly timing?: PerformTiming },
  ): Promise<AdapterMoveResult> {
    const { adapter } = watcher;
    const text = call.shown;
    const started = this.host.now();
    const label = `${adapter.name}: ${text}`;
    let sentAt: number | undefined;
    const markSent = (): void => {
      sentAt ??= this.host.now();
    };
    const place = (at: string | readonly [number, number]): readonly [number, number] => {
      if (typeof at !== "string") return at;
      const name = at.startsWith("$") ? call.params[at.slice(1)] : at;
      const point = name === undefined ? undefined : adapter.points[name];
      if (point === undefined) throw new Error(`There is no point named ${name ?? at}.`);
      return point;
    };
    const step = async (one: AdapterStep): Promise<void> => {
      hands.check();
      if ("tap" in one) {
        const target = one.tap;
        const spot =
          typeof target === "object" && "element" in target
            ? await this.waitForElement(where, target.element, call.params, () => hands.check())
            : place(target);
        markSent();
        await hands.tap(spot, label);
      } else if ("type" in one) {
        markSent();
        await hands.type(fillIn(one.type, call.params), label);
      } else if ("key" in one) {
        markSent();
        await hands.key(one.key, label);
      } else if ("goTo" in one) {
        markSent();
        await hands.goTo(fillIn(one.goTo, call.params));
      } else if ("hold" in one) {
        markSent();
        await hands.hold(place(one.hold), one.ms, label);
      } else if ("swipe" in one) {
        markSent();
        await hands.swipe(place(one.swipe.from), place(one.swipe.to), one.swipe.ms, label);
      } else await this.host.sleep(one.wait);
    };
    const problem = await hands.exclusive(async () => {
      // The screen may have changed while another touch finished.
      const late = this.blocked(watcher, call);
      if (late !== undefined) return late;
      const screen = watcher.state().screen;
      const steps = (screen === undefined ? undefined : adapter.screens[screen]?.actions[call.action]?.do) ?? [];
      for (const [index, one] of steps.entries()) {
        try {
          await step(one);
        } catch (error) {
          hands.check();
          // The agent only has to solve this one step, and can then correct the adapter.
          return `Step ${index + 1} of ${steps.length} (${JSON.stringify(one)}) didn't work: ${error instanceof Error ? error.message : String(error)}`;
        }
      }
      return undefined;
    });
    if (options?.timing !== undefined) {
      const now = this.host.now();
      const endAt = sentAt ?? now;
      const timing = options.timing;
      timing.record({
        waitingMs: Math.max(0, timing.lookStartedAt - timing.frameAt),
        readingMs: Math.max(0, timing.sampleAt - timing.lookStartedAt),
        decidingMs: Math.max(0, timing.chosenAt - timing.sampleAt),
        sendingMs: Math.max(0, endAt - timing.chosenAt),
      });
    }
    if (problem !== undefined) return { do: text, ok: false, problem, changed: [] };
    const expect = call.screens.map((screen) => adapter.screens[screen]?.actions[call.action]?.expect).find((e) => e !== undefined);
    let ok = true;
    if (options?.waitForEffect !== false) {
      if (expect === undefined) await watcher.until(() => false, EFFECT_MS, () => hands.check());
      else {
        const expression = parseExpression(expect);
        ok = await watcher.until((state) => holds(expression, scopeOf(adapter, state, call.params)), EXPECT_MS, () => hands.check());
      }
    }
    return {
      do: text,
      ok,
      ...(ok ? {} : { problem: `It was done, but ${expect} wasn't seen afterwards.` }),
      changed: describeChanges(watcher.history(this.host.now() - started)),
    };
  }

  private async waitForElement(
    where: { readonly serial: string; readonly display: string },
    element: AdapterElement,
    params: Readonly<Record<string, string>>,
    check: () => void,
  ): Promise<readonly [number, number]> {
    const wanted = Object.fromEntries(Object.entries(element).map(([key, value]) => [key, value === undefined ? undefined : fillIn(value, params)]));
    const started = this.host.now();
    for (;;) {
      check();
      const screen = await this.host.elements(where.serial, where.display);
      const found = screen === undefined ? undefined : findElement(screen.nodes, wanted);
      if (screen !== undefined && found !== undefined) return elementPlace(found, screen.size);
      if (this.host.now() - started >= APPEAR_MS) throw new Error("That element isn't on the screen.");
      await this.host.sleep(150);
    }
  }

  private reading(watcher: AdapterWatcher, historyMs: number): AdapterReading {
    const { screen, stop, values } = watcher.state();
    const definition = screen === undefined ? undefined : watcher.adapter.screens[screen];
    const now = this.host.now();
    const run = this.ruleRuns.get(watcher);
    const last = this.lastRuns.get(watcher);
    const timing =
      run !== undefined
        ? summarizeTimings(run.stats)
        : last !== undefined
          ? summarizeTimings(last, true)
          : undefined;
    return {
      package: watcher.adapter.package,
      screen,
      stop,
      values: Object.fromEntries(Object.entries(values).map(([name, value]) => [name, value ?? null])),
      actions: stop ? [] : Object.entries(definition?.actions ?? {}).map(([name, action]) => describeAction(name, action)),
      changes: watcher.history(historyMs).map(({ at, name, from, to }) => ({
        secondsAgo: Math.round((now - at) / 100) / 10,
        name,
        from: from ?? null,
        to: to ?? null,
      })),
      ...(timing === undefined ? {} : { rules: timing }),
    };
  }

  private named(packageName: string): Adapter {
    const adapter = this.host.store.get(packageName);
    if (adapter === undefined) throw new Error(`There is no adapter for ${packageName} yet. Make one with save_adapter first.`);
    return adapter;
  }

  /** Watchers that are running use a changed adapter from the next look on. */
  private keep(adapter: Adapter): Adapter {
    for (const watcher of this.watchers.values()) if (watcher.adapter.package === adapter.package) watcher.adapter = adapter;
    return adapter;
  }

  private watcher(serial: string, display: string, adapter: Adapter): AdapterWatcher {
    const key = `${serial}\u0000${display}\u0000${adapter.package}`;
    const existing = this.watchers.get(key);
    if (existing !== undefined) {
      existing.adapter = adapter;
      return existing;
    }
    const frames = this.host.frames;
    const watcher: AdapterWatcher = new AdapterWatcher(
      adapter,
      {
        foreground: () => this.host.foreground(serial, display),
        look: (areas) => this.host.look(serial, display, areas),
        size: () => this.host.size(serial, display),
        text: async (crop) => {
          if (this.host.text === undefined) throw new Error("Reading text isn't available in this Ghosthands build.");
          return this.host.text(crop);
        },
        elements: () => this.host.elements(serial, display),
        ...(frames === undefined ? {} : { onFrame: (listener: (at: number) => void) => frames(serial, display, listener) }),
      },
      this.host.now,
      this.host.sleep,
      (watching) => {
        const screen = watcher.state().screen;
        const values = watching && screen !== undefined ? watcher.adapter.screens[screen]?.values : undefined;
        this.host.show({
          serial,
          display,
          name: watcher.adapter.name,
          boxes: Object.entries(values ?? {}).flatMap(([name, reader]) => (reader.read === "element" ? [] : [{ name, area: reader.area }])),
        });
      },
    );
    this.watchers.set(key, watcher);
    return watcher;
  }
}
