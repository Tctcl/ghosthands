import { parseExpression, type AdapterValue } from "../../shared/adapters/expression.js";
import { learnShapes, pictureCells, sameLook, type Crop } from "../../shared/adapters/readers.js";
import { cropSize, fillIn, parseCall, type ActionCall, type Adapter, type AdapterElement, type AdapterRule, type AdapterStep, type Area } from "../../shared/adapters/schema.js";
import type { AdapterMoveResult, AdapterReading, AdapterSummary, AdapterWatch } from "../../shared/adapters/state.js";
import type { Size } from "../../shared/geometry.js";
import { elementPlace, findElement, type ScreenElements } from "./elements.js";
import type { AdapterStore } from "./store.js";
import { AdapterWatcher, SETTLED_LOOKS, holds, readCondition, scopeOf, type AdapterChange, type LookArea } from "./watcher.js";

/** Enough examples of one digit or picture to know it again. More would only slow reading down. */
const MAX_EXAMPLES = 8;
const EXPECT_MS = 2000;
/** After an action without its own check, watch this long for what it changed. */
const EFFECT_MS = 500;
/** A routine in a normal app waits this long for the next element to appear. */
const APPEAR_MS = 4000;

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

  constructor(private readonly host: AdapterHost) {}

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
    const active = (rules ?? adapter.rules).map((rule) => ({
      rule,
      call: parseCall(adapter, rule.do),
      when: readCondition(adapter, rule.when),
      last: -Infinity,
    }));
    if (active.length === 0) throw new Error(`${adapter.name} has no rules. Give some with rules.`);
    const watcher = this.watcher(serial, display, adapter);
    let busy = false;
    let stopped = false;
    const stop = (): void => {
      if (stopped) return;
      stopped = true;
      release();
      on.ended();
    };
    const release = watcher.use((state) => {
      if (stopped) return;
      if (on.ends()) {
        stop();
        return;
      }
      if (busy || state.stop || state.screen === undefined) return;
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
      this.perform(watcher, next.call, hands, { serial, display })
        .then(on.acted, () => undefined)
        .finally(() => {
          busy = false;
        });
    });
    return { adapter, stop };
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
  ): Promise<AdapterMoveResult> {
    const { adapter } = watcher;
    const text = call.shown;
    const started = this.host.now();
    const label = `${adapter.name}: ${text}`;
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
        await hands.tap(spot, label);
      } else if ("type" in one) await hands.type(fillIn(one.type, call.params), label);
      else if ("key" in one) await hands.key(one.key, label);
      else if ("goTo" in one) await hands.goTo(fillIn(one.goTo, call.params));
      else if ("hold" in one) await hands.hold(place(one.hold), one.ms, label);
      else if ("swipe" in one) await hands.swipe(place(one.swipe.from), place(one.swipe.to), one.swipe.ms, label);
      else await this.host.sleep(one.wait);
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
    if (problem !== undefined) return { do: text, ok: false, problem, changed: [] };
    const expect = call.screens.map((screen) => adapter.screens[screen]?.actions[call.action]?.expect).find((e) => e !== undefined);
    let ok = true;
    if (expect === undefined) await watcher.until(() => false, EFFECT_MS, () => hands.check());
    else {
      const expression = parseExpression(expect);
      ok = await watcher.until((state) => holds(expression, scopeOf(adapter, state, call.params)), EXPECT_MS, () => hands.check());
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
