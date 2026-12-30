import { parseExpression, type AdapterValue } from "../../shared/adapters/expression.js";
import { sameCrop } from "../../shared/adapters/readers.js";
import {
  cropSize,
  parseCall,
  type ActionCall,
  type Adapter,
  type AdapterRule,
  type Area,
  type BoxReader,
} from "../../shared/adapters/schema.js";
import type { AdapterReplayAction, AdapterReplayMoment, AdapterReplayResult } from "../../shared/adapters/state.js";
import { holds, readCondition, readValue, scopeOf, type AdapterSample, type AdapterState, type SampleBox } from "./watcher.js";

export const EXPECT_MS = 2000;
export const EFFECT_MS = 500;
export const KEEP_MS = 5000;
export const MAX_MOMENTS = 5;
export const MAX_MOMENT_BYTES = 40 * 1024 * 1024;
export const MAX_MOMENT_AGE_MS = 15 * 60 * 1000;

export interface RuleActionRecord {
  readonly at: number;
  readonly ruleIndex: number;
  readonly when: string;
  readonly do: string;
  readonly screen: string | undefined;
}

export interface HistorySnapshot {
  readonly samples: readonly AdapterSample[];
  readonly actions: readonly RuleActionRecord[];
  readonly seconds: number;
  readonly looks: number;
}

export interface RuleMoment {
  readonly package: string;
  readonly screen: string;
  readonly followedBy: string | undefined;
  readonly endAt: number;
  readonly samples: readonly AdapterSample[];
  readonly actions: readonly RuleActionRecord[];
  readonly seconds: number;
  readonly looks: number;
  readonly bytes: number;
}

function sameArea(a: Area, b: Area): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

function cropBytes(samples: readonly AdapterSample[]): number {
  const seen = new Set<Uint8Array>();
  let total = 0;
  for (const sample of samples) {
    for (const box of Object.values(sample.boxes)) {
      if (seen.has(box.crop.data)) continue;
      seen.add(box.crop.data);
      total += box.crop.data.byteLength;
    }
  }
  return total;
}

/** The last seconds of looks while rules ran, counted from the newest look, kept only in memory. */
export class RuleHistory {
  private samples: AdapterSample[] = [];
  private actions: RuleActionRecord[] = [];
  private newestLookAt = -Infinity;
  private newestActionAt = -Infinity;

  get newestAt(): number {
    return Math.max(this.newestLookAt, this.newestActionAt);
  }

  hasContent(): boolean {
    return this.samples.length > 0 || this.actions.length > 0;
  }

  rememberSample(sample: AdapterSample): void {
    // Never keep a screen marked stop.
    if (sample.screen === undefined || sample.stop) return;
    if (sample.at < this.newestAt - KEEP_MS) return;
    this.newestLookAt = Math.max(this.newestLookAt, sample.at);
    this.prune();
    const last = this.samples.at(-1);
    const boxes: Record<string, SampleBox> = {};
    for (const [name, box] of Object.entries(sample.boxes)) {
      const previous = last?.boxes[name];
      boxes[name] =
        previous !== undefined && sameArea(previous.area, box.area) && sameCrop(previous.crop, box.crop)
          ? previous
          : box;
    }
    this.samples.push({ ...sample, boxes });
  }

  rememberAction(action: RuleActionRecord): void {
    this.newestActionAt = Math.max(this.newestActionAt, action.at);
    this.prune();
    this.actions.push(action);
  }

  snapshot(): HistorySnapshot {
    this.prune();
    const oldest = this.samples[0]?.at;
    const newest = this.newestAt;
    return {
      samples: [...this.samples],
      actions: [...this.actions],
      seconds: oldest === undefined || !Number.isFinite(newest) ? 0 : Math.round((newest - oldest) / 100) / 10,
      looks: this.samples.length,
    };
  }

  private prune(): void {
    const newest = this.newestAt;
    if (!Number.isFinite(newest)) return;
    const from = newest - KEEP_MS;
    while ((this.samples[0]?.at ?? Infinity) < from) this.samples.shift();
    while ((this.actions[0]?.at ?? Infinity) < from) this.actions.shift();
  }
}

export function momentFromHistory(
  history: RuleHistory,
  packageName: string,
  screen: string,
  followedBy: string | undefined,
): RuleMoment | undefined {
  const snapshot = history.snapshot();
  if (snapshot.looks === 0 && snapshot.actions.length === 0) return undefined;
  return {
    package: packageName,
    screen,
    followedBy,
    endAt: history.newestAt,
    samples: snapshot.samples,
    actions: snapshot.actions,
    seconds: snapshot.seconds,
    looks: snapshot.looks,
    bytes: cropBytes(snapshot.samples),
  };
}

/** Keeps at most five moments and 40 MB together for 15 minutes, dropping the oldest first. */
export function keepMoments(moments: readonly RuleMoment[], now: number): RuleMoment[] {
  let list = moments.filter((entry) => now - entry.endAt <= MAX_MOMENT_AGE_MS).slice(0, MAX_MOMENTS);
  let bytes = list.reduce((sum, entry) => sum + entry.bytes, 0);
  while (bytes > MAX_MOMENT_BYTES && list.length > 0) {
    const dropped = list.pop();
    if (dropped === undefined) break;
    bytes -= dropped.bytes;
  }
  return list;
}

function sameReaderArea(reader: BoxReader, box: SampleBox): boolean {
  return sameArea(reader.area, box.area);
}

function valuesFor(
  adapter: Adapter,
  screen: Adapter["screens"][string],
  sample: AdapterSample,
): Record<string, AdapterValue | undefined> {
  const values: Record<string, AdapterValue | undefined> = {};
  for (const [name, reader] of Object.entries(screen.values)) {
    const stored = Object.hasOwn(sample.values, name) ? sample.values[name] : undefined;
    if (reader.read === "element" || reader.read === "text") {
      values[name] = stored;
      continue;
    }
    const box = sample.boxes[name];
    if (box !== undefined && sameReaderArea(reader, box)) {
      const expected = sample.size === undefined ? undefined : cropSize(reader.read, reader.area, sample.size);
      const fits = expected === undefined || (box.crop.width === expected.width && box.crop.height === expected.height);
      if (fits) {
        values[name] = readValue(adapter, reader, box.crop);
        continue;
      }
    }
    values[name] = stored;
  }
  return values;
}

function stateFor(adapter: Adapter, sample: AdapterSample): AdapterState | undefined {
  if (sample.screen === undefined || sample.stop) return undefined;
  const screen = adapter.screens[sample.screen];
  // A screen marked stop is never replayed, also when the rule change marks it stop now.
  if (screen === undefined || screen.stop) return undefined;
  return { screen: sample.screen, stop: false, values: valuesFor(adapter, screen, sample) };
}

function allowed(adapter: Adapter, state: AdapterState, call: ActionCall): boolean {
  if (state.stop || state.screen === undefined) return false;
  if (!call.screens.includes(state.screen)) return false;
  const needs = adapter.screens[state.screen]?.actions[call.action]?.needs;
  return needs === undefined || holds(parseExpression(needs), scopeOf(adapter, state, call.params));
}

export function secondsAgo(now: number, at: number): number {
  return Math.max(0, Math.round((now - at) / 100) / 10);
}

/** Runs rules against the kept samples and says what they would have done, without touching the phone. */
export function replayRules(
  adapter: Adapter,
  rules: readonly AdapterRule[],
  snapshot: HistorySnapshot,
  now: number,
  view?: { readonly moment: number; readonly moments: readonly AdapterReplayMoment[] },
): AdapterReplayResult {
  const active = rules.map((rule) => ({
    rule,
    call: parseCall(adapter, rule.do),
    when: readCondition(adapter, rule.when),
    last: -Infinity,
  }));
  const states = snapshot.samples.map((sample) => ({ sample, state: stateFor(adapter, sample) }));
  const would: { readonly at: number; readonly do: string; readonly rule: string; readonly screen: string }[] = [];
  let busyUntil = -Infinity;
  for (const { sample, state } of states) {
    if (state === undefined) continue;
    if (sample.at <= busyUntil) continue;
    const next = active.find(
      ({ rule, call, when, last }) =>
        sample.at - last >= rule.atMostEveryMs &&
        allowed(adapter, state, call) &&
        holds(when, scopeOf(adapter, state, call.params)),
    );
    if (next === undefined) continue;
    next.last = sample.at;
    would.push({ at: sample.at, do: next.call.shown, rule: next.rule.when, screen: state.screen ?? "" });
    if (next.rule.wait === false) {
      busyUntil = Math.max(busyUntil, sample.at);
      continue;
    }
    const expect = next.call.screens
      .map((name) => adapter.screens[name]?.actions[next.call.action]?.expect)
      .find((condition) => condition !== undefined);
    if (expect === undefined) {
      busyUntil = Math.max(busyUntil, sample.at + EFFECT_MS);
      continue;
    }
    const expression = parseExpression(expect);
    const met = states.find(
      (later) =>
        later.sample.at > sample.at &&
        later.sample.at <= sample.at + EXPECT_MS &&
        later.state !== undefined &&
        holds(expression, scopeOf(adapter, later.state, next.call.params)),
    );
    busyUntil = Math.max(busyUntil, met?.sample.at ?? sample.at + EXPECT_MS);
  }
  const did: AdapterReplayAction[] = snapshot.actions
    .filter((action) => action.screen !== undefined && adapter.screens[action.screen]?.stop !== true)
    .map((action) => ({
      secondsAgo: secondsAgo(now, action.at),
      do: action.do,
      rule: action.when,
      screen: action.screen ?? "",
    }));
  return {
    moment: view?.moment ?? 1,
    moments: view?.moments ?? [],
    seconds: snapshot.seconds,
    looks: snapshot.looks,
    would: would.map((action) => ({
      secondsAgo: secondsAgo(now, action.at),
      do: action.do,
      rule: action.rule,
      screen: action.screen,
    })),
    did,
  };
}
