import { z } from "zod";
import { evaluate, parseExpression } from "../../shared/adapters/expression.js";
import type { AdapterMoveResult, AdapterReading } from "../../shared/adapters/state.js";
import type { HelperCard } from "../../shared/helpers.js";
import {
  canonicalScope,
  formatScope,
  parseScope,
  safeAddress,
  scopeCovers,
  scopeFromDriver,
  scopeLabel,
  scopeOfAddress,
  type Scope,
} from "../../shared/scope.js";
import {
  helperPlanSchema,
  helperReadingSchema,
  type HelperReading,
  type HelperStep,
  type HelperVersion,
} from "../../shared/written-helpers.js";
import type { Action, Capabilities, Observation } from "../drivers/contract.js";
import type { HostActResult } from "../drivers/host.js";
import type { HelperStore } from "./helper-store.js";
import type { HelperRoom } from "./locked-room.js";

/** A shop page can have more than 1,500 things on it. */
const MAX_ELEMENTS = 5_000;
const MAX_ADDRESS = 4_000;
const MAX_MEMORY = 20_000;
/** Long enough for most screens to answer a tap. */
const SETTLE_MS = 300;
const SLEEP_CHUNK_MS = 50;
const answerSchema = z.union([z.object({ result: z.unknown() }).strict(), z.object({ error: z.string() }).strict()]);

export type DriverHelperPart = Pick<HelperCard, "status" | "message" | "facts" | "warning" | "caught" | "grid">;

/** What a helper needs from a session of the DriverHost. Every call goes through all of its rules. */
export interface DriverHelperHost {
  /** The driver kind, such as "browser" or "desktop", for reading bare scopes. */
  readonly kind: string;
  /** The driver's capabilities. Steps outside Capabilities.actions are refused and nothing is sent. */
  readonly capabilities: Pick<Capabilities, "actions">;
  now(): number;
  sleep(ms: number): Promise<void>;
  observe(request?: { readonly all?: boolean | "helper" }): Promise<Observation>;
  act(stateId: string, actions: readonly Action[]): Promise<HostActResult>;
  /** Throws when the agent may not go on right now, for example because agents are paused. */
  check(): void;
  size(): { readonly width: number; readonly height: number } | undefined;
  show(part: DriverHelperPart): void;
}

export interface DriverMove {
  readonly do: string;
  readonly when?: string | undefined;
}

export interface DriverPlayed {
  readonly moves: readonly AdapterMoveResult[];
  readonly state: AdapterReading;
}

/**
 * Runs a helper the user allowed on a driver session (a website, a computer program or an Android driver).
 * Every step goes through the DriverHost, and the helper only ever sees and touches its own scope.
 */
export class DriverHelper {
  private readonly scope: Scope;
  private readonly scopeKey: string;
  private readonly helper: HelperVersion;
  private memory: unknown = null;
  private lastPageScope: Scope | undefined;

  constructor(
    private readonly store: Pick<HelperStore, "allowed">,
    scopeKey: string,
    private readonly room: HelperRoom,
    private readonly host: DriverHelperHost,
  ) {
    const key = canonicalScope(scopeKey);
    const parsed = key === undefined ? undefined : parseScope(key);
    if (key === undefined || parsed === undefined) throw new Error("This isn't a helper scope.");
    this.scope = parsed;
    this.scopeKey = key;
    const allowed = store.allowed(key);
    if (allowed === undefined) throw new Error(`The helper for ${scopeLabel(parsed)} isn't allowed. Ask the user to allow it in Settings, Apps.`);
    this.helper = allowed;
  }

  async read(check: () => void = () => undefined): Promise<AdapterReading> {
    const { reading } = await this.observe(check);
    return this.answer(reading);
  }

  async wait(
    condition: string,
    timeoutMs: number,
    check: () => void = () => undefined,
  ): Promise<{ readonly met: boolean; readonly waitedMs: number; readonly state: AdapterReading }> {
    const expression = parseExpression(condition);
    const started = this.host.now();
    let slept = 0;
    for (;;) {
      const { reading } = await this.observe(check);
      const met = reading !== undefined && evaluate(expression, { value: (name) => reading.values[name], table: () => undefined }) === true;
      const waitedMs = Math.max(this.host.now() - started, slept);
      if (met || waitedMs >= timeoutMs) return { met, waitedMs, state: this.answer(reading) };
      const step = Math.min(200, Math.max(1, timeoutMs - waitedMs));
      await this.sleepChecked(step, check);
      slept += step;
    }
  }

  async play(moves: readonly DriverMove[], timeoutMs: number, check: () => void = () => undefined): Promise<DriverPlayed> {
    const until = this.host.now() + timeoutMs;
    const results: AdapterMoveResult[] = [];
    let { observation, input, reading } = await this.observe(check);
    for (const move of moves) {
      // The rest of an action can be private text, and results end up in the activity list.
      const word = move.do.trim().split(/[\s(]/)[0]?.slice(0, 30) ?? "";
      const failed = (problem: string): void => void results.push({ do: word, ok: false, problem, changed: [] });
      if (move.when !== undefined) {
        const waited = await this.wait(move.when, Math.max(0, until - this.host.now()), check);
        if (!waited.met) {
          failed(`${move.when} didn't become true in time.`);
          break;
        }
        ({ observation, input, reading } = await this.observe(check));
      }
      if (reading === undefined) {
        failed("The helper doesn't know this screen.");
        break;
      }
      if (reading.stop) {
        failed("Only the user may go on from this screen. Ask them.");
        break;
      }
      const plan = helperPlanSchema.safeParse(await this.call("act", { ...input, memory: this.memory, action: move.do }));
      if (!plan.success) throw this.trouble("act returned something Ghosthands can't use", plan.error);
      if ("refuse" in plan.data) {
        failed(plan.data.refuse);
        break;
      }
      this.remember(plan.data.memory);
      const before = reading;
      this.show("playing", `Doing ${word}.`, before);
      await this.runSteps(plan.data.steps, observation, check, `${this.helper.name}: ${word}`);
      await this.sleepChecked(SETTLE_MS, check);
      ({ observation, input, reading } = await this.observe(check));
      results.push({ do: word, ok: true, changed: changes(before, reading) });
      if (this.host.now() >= until) break;
    }
    return { moves: results, state: this.answer(reading) };
  }

  /**
   * Sends every step up to the next wait or goto as one batch through the host, so the page rests once
   * instead of between every step. Scope and allowed version are checked before and after each batch.
   */
  private async runSteps(steps: readonly HelperStep[], observation: Observation, check: () => void, label: string): Promise<void> {
    let index = 0;
    let pageAddress = observation.address;
    while (index < steps.length) {
      this.ensure(check);
      this.currentVersion();
      const step = steps[index];
      if (step === undefined) break;
      if ("wait" in step) {
        await this.sleepChecked(step.wait, check);
        const seen = await this.host.observe({});
        this.currentVersion();
        this.afterBatch(seen, pageAddress, index + 1 < steps.length, label);
        pageAddress = seen.address;
        index += 1;
        continue;
      }
      if ("goto" in step) {
        this.checkGoto(step.goto);
        const [action] = this.actionsOf([step]);
        if (action === undefined) continue;
        this.currentVersion();
        const result = await this.host.act(observation.stateId, [action]);
        this.ensure(check);
        this.currentVersion();
        this.checkOutcome(result, label);
        const after = result.observation ?? (await this.host.observe({}));
        this.checkObservationScope(after);
        this.afterBatch(after, pageAddress, false, label);
        this.currentVersion();
        index += 1;
        // Opening another page always changes it, so anything after a goto in the same plan is stale.
        if (index < steps.length) throw this.staleAfterPage(label);
        pageAddress = after.address;
        continue;
      }

      const batchSteps: HelperStep[] = [];
      let scan = index;
      while (scan < steps.length) {
        const next = steps[scan];
        if (next === undefined || "wait" in next || "goto" in next) break;
        batchSteps.push(next);
        scan += 1;
      }
      const actions = this.actionsOf(batchSteps);
      this.currentVersion();
      const result = await this.host.act(observation.stateId, actions);
      this.ensure(check);
      this.currentVersion();
      this.checkOutcome(result, label);
      const after = result.observation ?? (await this.host.observe({}));
      this.checkObservationScope(after);
      this.currentVersion();
      if (result.notRun > 0 || result.stopped !== undefined) {
        const message = result.stopped?.message ?? "";
        if (message === "" || /page (changed|moved|left)/i.test(message)) throw this.staleAfterPage(label, message);
        throw new Error(`The helper ${this.helper.name} failed during ${label}. ${message || "The rest of the batch was not done."} Use a screenshot or the page itself instead, or save a fixed helper for the user to allow.`);
      }
      this.afterBatch(after, pageAddress, scan < steps.length, label);
      pageAddress = after.address;
      index = scan;
    }
  }

  private afterBatch(after: Observation, beforeAddress: string | undefined, hasLaterSteps: boolean, label: string): void {
    this.checkObservationScope(after);
    const changed = beforeAddress !== undefined && after.address !== undefined && beforeAddress !== after.address;
    if (changed && hasLaterSteps) throw this.staleAfterPage(label);
  }

  private staleAfterPage(label: string, driverMessage?: string): Error {
    const detail = driverMessage === undefined ? "" : ` ${driverMessage}`;
    return new Error(
      `The helper ${this.helper.name} failed during ${label}. The page changed, so the remaining steps were refused as stale.${detail} A helper can do one action per page, then read again, or the agent can use names on the next page.`,
    );
  }

  private actionOf(step: HelperStep): Action {
    if ("click" in step) return { do: "click", element: step.click };
    if ("fill" in step) return { do: "fill", element: step.fill, text: step.text };
    if ("select" in step) return { do: "select", element: step.select, option: step.option };
    if ("press" in step) return { do: "press", key: step.press };
    if ("goto" in step) return { do: "goto", address: step.goto };
    if ("tap" in step) return { do: "click_at", at: this.point(step.tap) };
    if ("swipe" in step) return { do: "drag_at", from: this.point(step.swipe[0]), to: this.point(step.swipe[1]) };
    if ("key" in step) return step.key === "back" ? { do: "back" } : { do: "press", key: "Enter" };
    // hold has no faithful action in the driver contract: a click would drop how long it is held.
    throw this.trouble("act returned a step Ghosthands can't use for this device. Nothing was done.");
  }

  /** Refuses anything the driver cannot do exactly, before anything of the batch is sent. */
  private actionsOf(steps: readonly HelperStep[]): Action[] {
    const actions: Action[] = [];
    for (const step of steps) {
      if ("hold" in step) {
        throw this.trouble(`It tried to hold a point for ${step.ms} ms, but this device can't hold a point for a set time. Nothing was done.`);
      }
      if ("swipe" in step) {
        throw this.trouble(`It tried to swipe for ${step.ms} ms, but this device can't swipe for a set time. Nothing was done.`);
      }
      const can = this.host.capabilities.actions;
      if ("tap" in step) {
        if (!can.includes("click_at")) {
          throw this.trouble("It tried to tap a point, but this device can't tap by position. Nothing was done.");
        }
        if (this.host.size() === undefined) {
          throw this.trouble("It tried to tap a point by position, but the screen size isn't known. Nothing was done.");
        }
      }
      const action = this.actionOf(step);
      if (!can.includes(action.do)) {
        throw this.trouble(`It tried to ${stepName(step)}, but this device can't do that. Nothing was done.`);
      }
      actions.push(action);
    }
    return actions;
  }

  private point([x, y]: readonly [number, number]): { readonly x: number; readonly y: number } {
    const size = this.host.size();
    if (size === undefined) throw this.trouble("The screen size isn't known, so a position can't be sent. Nothing was done.");
    return {
      x: Math.min(size.width - 1, Math.max(0, Math.round(x * size.width))),
      y: Math.min(size.height - 1, Math.max(0, Math.round(y * size.height))),
    };
  }

  private checkOutcome(result: HostActResult, label: string): void {
    const bad = result.steps.find((step) => step.outcome !== "done");
    if (bad === undefined) return;
    if (bad.outcome === "held") throw new Error(bad.message ?? "The user paused agents in Ghosthands. Wait until they resume.");
    throw new Error(`The helper ${this.helper.name} failed during ${label}. ${bad.message ?? `The step was ${bad.outcome}.`} Use a screenshot or the page itself instead, or save a fixed helper for the user to allow.`);
  }

  private checkGoto(address: string): void {
    const url = URL.canParse(address) ? new URL(address) : undefined;
    if (url === undefined || (url.protocol !== "http:" && url.protocol !== "https:")) {
      throw this.trouble("It tried to open something that isn't an http or https address. Nothing was done.");
    }
    if (url.username !== "" || url.password !== "") {
      throw this.trouble("It tried to open an address with a password in it. Nothing was done.");
    }
    const target = scopeOfAddress(address);
    if (this.scope.kind !== "web" || target === undefined || !scopeCovers(this.scope, target)) {
      throw this.trouble(`It may only open addresses on ${this.scope.target}. Nothing was done.`);
    }
  }

  private checkObservationScope(observation: Observation): void {
    const page = scopeFromDriver(observation.scope, this.host.kind, this.scope.kind);
    if (page === undefined || !scopeCovers(this.scope, page)) {
      throw new Error(`The helper ${this.helper.name} stopped: the page left ${this.scope.target}. A helper may only act on its own website or app.`);
    }
    this.lastPageScope = page;
  }

  private async observe(check: () => void): Promise<{ readonly observation: Observation; readonly input: Record<string, unknown>; readonly reading: HelperReading | undefined }> {
    this.ensure(check);
    this.currentVersion();
    const observation = await this.host.observe({ all: "helper" });
    this.ensure(check);
    this.checkObservationScope(observation);
    const pageAddress = observation.address;
    const cut = observation.elements.length > MAX_ELEMENTS;
    const elements = elementsOf(observation.elements, pageAddress);
    // The page's own address stays shortened because its query often holds the user's search or private values.
    // Links in elements keep their full address so a helper can return search results as rows; the page's main
    // content can't be told apart reliably, so every link gets its full address.
    const address = this.scope.kind === "web" && pageAddress !== undefined ? safeAddress(pageAddress) : undefined;
    const input = {
      elements,
      ...(address === undefined ? {} : { address }),
      ...(cut ? { cut: true } : {}),
      pictures: [],
      size: this.host.size() ?? null,
    };
    const parsed = helperReadingSchema.nullable().safeParse(await this.call("read", { ...input, memory: this.memory }));
    if (!parsed.success) throw this.trouble("read returned something Ghosthands can't use", parsed.error);
    check();
    const reading = parsed.data ?? undefined;
    if (reading !== undefined) this.remember(reading.memory);
    if (reading === undefined) this.show("unsure", "It doesn't know this screen.", undefined);
    else this.show("ready", reading.card?.message ?? `Reads ${reading.screen}.`, reading);
    return { observation, input, reading };
  }

  private currentVersion(): HelperVersion {
    const allowed = this.store.allowed(this.scopeKey);
    if (allowed === undefined || allowed.hash !== this.helper.hash) {
      throw new Error(`The helper ${this.helper.name} isn't allowed any more. Ask the user to allow it in Settings, Apps.`);
    }
    return allowed;
  }

  private async call(kind: "read" | "act", input: Record<string, unknown>): Promise<unknown> {
    let problem: string;
    try {
      const answer = answerSchema.parse(JSON.parse(await this.room.run(this.helper.code, kind, JSON.stringify(input))));
      if ("result" in answer) return answer.result;
      problem = answer.error;
    } catch (error) {
      problem = error instanceof z.ZodError || error instanceof SyntaxError ? "It gave no usable answer." : error instanceof Error ? error.message : String(error);
    }
    throw this.trouble(problem);
  }

  private trouble(problem: string, cause?: z.ZodError): Error {
    const [issue] = cause?.issues ?? [];
    const detail = issue === undefined ? "" : `: ${issue.path.join(".") || "answer"}: ${issue.message}`;
    this.show("unsure", "It stopped with an error.", undefined);
    return new Error(`The helper ${this.helper.name} failed. ${problem}${detail} Use a screenshot or the page itself instead, or save a fixed helper for the user to allow.`);
  }

  private remember(memory: unknown): void {
    if (memory === undefined) return;
    if (JSON.stringify(memory).length > MAX_MEMORY) throw this.trouble("Its memory is larger than 20,000 characters.");
    this.memory = memory;
  }

  private show(status: DriverHelperPart["status"], message: string, reading: HelperReading | undefined): void {
    const card = reading?.card;
    this.host.show({
      status,
      message,
      facts: card?.facts ?? [],
      ...(card?.warning === undefined ? {} : { warning: card.warning }),
      ...(card?.grid === undefined ? {} : { grid: card.grid }),
      caught: [],
    });
  }

  private answer(reading: HelperReading | undefined): AdapterReading {
    const scopeKey = this.scopeKey;
    const rows = reading?.rows ?? [];
    const pageScope = this.lastPageScope === undefined ? scopeKey : formatScope(this.lastPageScope);
    return {
      package: this.helper.package ?? (this.scope.kind === "android" ? this.scope.target : scopeKey),
      scope: scopeKey,
      screen: reading?.screen,
      stop: reading?.stop ?? false,
      values: reading?.values ?? {},
      actions: reading === undefined || reading.stop ? [] : reading.actions,
      changes: [],
      ...(reading?.text === undefined ? {} : { text: reading.text }),
      ...(rows.length === 0 ? {} : { rows, rowsFrom: { scope: pageScope, at: new Date(this.host.now()).toISOString() } }),
      ...(reading?.card === undefined ? {} : { card: reading.card }),
    };
  }

  private ensure(check: () => void): void {
    check();
    this.host.check();
  }

  private async sleepChecked(ms: number, check: () => void): Promise<void> {
    let left = ms;
    if (left <= 0) {
      this.ensure(check);
      return;
    }
    while (left > 0) {
      this.ensure(check);
      const step = Math.min(SLEEP_CHUNK_MS, left);
      await this.host.sleep(step);
      left -= step;
    }
    this.ensure(check);
  }
}

function stepName(step: HelperStep): string {
  if ("click" in step) return `click element ${step.click}`;
  if ("fill" in step) return `fill element ${step.fill}`;
  if ("select" in step) return `select in element ${step.select}`;
  if ("press" in step) return `press ${step.press}`;
  if ("goto" in step) return "open an address";
  if ("tap" in step) return "tap a point";
  if ("key" in step) return `press ${step.key}`;
  return "do that step";
}

/** Only what a helper may see of an element: no secret value, and the link's full address. */
function elementsOf(elements: Observation["elements"], pageAddress: string | undefined): unknown[] {
  return elements.slice(0, MAX_ELEMENTS).map((element) => {
    const address = element.address === undefined ? undefined : fullAddress(element.address, pageAddress);
    const value = element.secret === true ? undefined : element.value;
    return {
      ref: element.ref,
      role: element.role.slice(0, 100),
      name: element.name.slice(0, 500),
      ...(value === undefined ? {} : { value: value.slice(0, 500) }),
      ...(address === undefined ? {} : { address }),
    };
  });
}

/** A link address in full, with a relative one made absolute against the page. */
function fullAddress(address: string, base: string | undefined): string {
  if (URL.canParse(address)) return address.slice(0, MAX_ADDRESS);
  if (base !== undefined) {
    try {
      return new URL(address, base).href.slice(0, MAX_ADDRESS);
    } catch {
      // Keep the link as it was if the base can't be parsed.
    }
  }
  return address.slice(0, MAX_ADDRESS);
}

function changes(before: HelperReading, after: HelperReading | undefined): string[] {
  if (after === undefined) return ["the screen changed"];
  const show = (value: unknown): string => (typeof value === "string" ? JSON.stringify(value) : String(value ?? "unknown"));
  const names = new Set([...Object.keys(before.values), ...Object.keys(after.values)]);
  const changed = [...names].filter((name) => before.values[name] !== after.values[name]);
  return [
    ...(before.screen === after.screen ? [] : [`screen ${JSON.stringify(before.screen)} to ${JSON.stringify(after.screen)}`]),
    ...changed.slice(0, 10).map((name) => `${name} ${show(before.values[name])} to ${show(after.values[name])}`),
  ];
}
