import { z } from "zod";
import { evaluate, parseExpression } from "../../shared/adapters/expression.js";
import type { AdapterMoveResult, AdapterReading } from "../../shared/adapters/state.js";
import type { HelperCard } from "../../shared/helpers.js";
import {
  canonicalScope,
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
import type { Action, Observation } from "../drivers/contract.js";
import type { HostActResult } from "../drivers/host.js";
import type { HelperStore } from "./helper-store.js";
import type { HelperRoom } from "./locked-room.js";

const MAX_ELEMENTS = 400;
const MAX_MEMORY = 20_000;
/** Long enough for most screens to answer a tap. */
const SETTLE_MS = 300;
const SLEEP_CHUNK_MS = 50;
const answerSchema = z.union([z.object({ result: z.unknown() }).strict(), z.object({ error: z.string() }).strict()]);

export type DriverHelperPart = Pick<HelperCard, "status" | "message" | "facts" | "warning" | "caught" | "grid">;

/** What a helper needs from a session of the DriverHost. Every call goes through all of its rules. */
export interface DriverHelperHost {
  /** The driver kind, such as "browser" or "desktop", for reading bare scopes. */
  readonly kind?: string;
  now(): number;
  sleep(ms: number): Promise<void>;
  observe(request?: { readonly all?: boolean }): Promise<Observation>;
  act(stateId: string, actions: readonly Action[]): Promise<HostActResult>;
  /** Throws when the agent may not go on right now, for example because agents are paused. */
  check?(): void;
  size?(): { readonly width: number; readonly height: number } | undefined;
  show?(part: DriverHelperPart): void;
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

  private async runSteps(steps: readonly HelperStep[], observation: Observation, check: () => void, label: string): Promise<void> {
    for (const step of steps) {
      this.ensure(check);
      this.currentVersion();
      if ("wait" in step) {
        await this.sleepChecked(step.wait, check);
        this.checkObservationScope(await this.host.observe({}));
        continue;
      }
      const action = this.actionOf(step);
      if (action.do === "goto") this.checkGoto(action.address);
      this.currentVersion();
      const result = await this.host.act(observation.stateId, [action]);
      this.ensure(check);
      this.checkOutcome(result, label);
      if (result.observation !== undefined) this.checkObservationScope(result.observation);
      else this.checkObservationScope(await this.host.observe({}));
    }
  }

  private actionOf(step: HelperStep): Action {
    if ("click" in step) return { do: "click", element: step.click };
    if ("fill" in step) return { do: "fill", element: step.fill, text: step.text };
    if ("select" in step) return { do: "select", element: step.select, option: step.option };
    if ("press" in step) return { do: "press", key: step.press };
    if ("goto" in step) return { do: "goto", address: step.goto };
    if ("tap" in step) return { do: "click_at", at: this.point(step.tap) };
    if ("hold" in step) return { do: "click_at", at: this.point(step.hold) };
    if ("swipe" in step) return { do: "drag_at", from: this.point(step.swipe[0]), to: this.point(step.swipe[1]) };
    if ("key" in step) return step.key === "back" ? { do: "back" } : { do: "press", key: "Enter" };
    throw this.trouble("act returned something Ghosthands can't use");
  }

  private point([x, y]: readonly [number, number]): { readonly x: number; readonly y: number } {
    const size = this.host.size?.();
    return size === undefined ? { x, y } : { x: Math.round(x * size.width), y: Math.round(y * size.height) };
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
      throw this.trouble("It tried to open something that isn't an http or https address.");
    }
    if (url.username !== "" || url.password !== "") {
      throw this.trouble("It tried to open an address with a password in it.");
    }
    const target = scopeOfAddress(address);
    if (this.scope.kind !== "web" || target === undefined || !scopeCovers(this.scope, target)) {
      throw this.trouble(`It may only open addresses on ${this.scope.target}.`);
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
    const observation = await this.host.observe({ all: true });
    this.ensure(check);
    this.checkObservationScope(observation);
    const pageAddress = observationAddress(observation);
    const elements = elementsOf(observation.elements, pageAddress);
    const address = this.scope.kind === "web" && pageAddress !== undefined ? safeAddress(pageAddress) : undefined;
    const input = {
      elements,
      ...(address === undefined ? {} : { address }),
      pictures: [],
      size: this.host.size?.() ?? null,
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
    this.host.show?.({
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
    const pageScope = this.lastPageScope === undefined ? scopeKey : `${this.lastPageScope.kind}:${this.lastPageScope.target}`;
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
    };
  }

  private ensure(check: () => void): void {
    check();
    this.host.check?.();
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

/** Only what the helper may see of an element: no secret value, and link addresses without private queries. */
function elementsOf(elements: Observation["elements"], pageAddress: string | undefined): unknown[] {
  return elements.slice(0, MAX_ELEMENTS).map((element) => {
    const link = linkOf(element);
    const address = link === undefined ? undefined : safeAddress(link, pageAddress);
    const secret = secretOf(element);
    const value = secret ? undefined : element.value;
    return {
      ref: element.ref,
      role: element.role.slice(0, 100),
      name: element.name.slice(0, 500),
      ...(value === undefined ? {} : { value: value.slice(0, 500) }),
      ...(address === undefined ? {} : { address }),
    };
  });
}

function linkOf(element: Observation["elements"][number]): string | undefined {
  if ("address" in element && typeof element.address === "string" && element.address !== "") return element.address;
  if ("link" in element && typeof element.link === "string" && element.link !== "") return element.link;
  if ("href" in element && typeof element.href === "string" && element.href !== "") return element.href;
  if ("url" in element && typeof element.url === "string" && element.url !== "") return element.url;
  return undefined;
}

function secretOf(element: Observation["elements"][number]): boolean {
  return "secret" in element && element.secret === true;
}

function observationAddress(observation: Observation): string | undefined {
  if ("address" in observation && typeof observation.address === "string" && observation.address !== "") return observation.address;
  if ("url" in observation && typeof observation.url === "string" && observation.url !== "") return observation.url;
  return undefined;
}

function changes(before: HelperReading, after: HelperReading | undefined): string[] {
  if (after === undefined) return ["the screen changed"];
  const names = new Set([...Object.keys(before.values), ...Object.keys(after.values)]);
  const changed = [...names].filter((name) => before.values[name] !== after.values[name]);
  return [
    ...(before.screen === after.screen ? [] : [`screen ${before.screen} to ${after.screen}`]),
    ...changed.slice(0, 10).map((name) => `${name} ${String(before.values[name] ?? "unknown")} to ${String(after.values[name] ?? "unknown")}`),
  ];
}
