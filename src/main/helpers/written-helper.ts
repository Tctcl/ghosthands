import { z } from "zod";
import { evaluate, parseExpression } from "../../shared/adapters/expression.js";
import type { Crop } from "../../shared/adapters/readers.js";
import type { AdapterMoveResult, AdapterReading } from "../../shared/adapters/state.js";
import type { HelperCard } from "../../shared/helpers.js";
import { formatScope } from "../../shared/scope.js";
import { helperSourceScope, helperPlanSchema, helperReadingSchema, type HelperReading, type HelperStep, type HelperVersion } from "../../shared/written-helpers.js";
import type { AdapterHands, AdapterMove } from "../adapters/service.js";
import type { LookArea } from "../adapters/watcher.js";
import type { UiNode } from "../ui-tree.js";
import type { HelperRoom } from "./locked-room.js";

const MAX_ELEMENTS = 400;
const MAX_MEMORY = 20_000;
/** Long enough for most screens to answer a tap. */
const SETTLE_MS = 300;
const answerSchema = z.union([z.object({ result: z.unknown() }).strict(), z.object({ error: z.string() }).strict()]);

type HelperPart = Pick<HelperCard, "status" | "message" | "facts" | "warning" | "caught" | "grid">;

/** What the agent tools need from any helper, built in or written. */
export interface Helper {
  read(check: () => void): Promise<AdapterReading>;
  wait(condition: string, timeoutMs: number, check: () => void): Promise<{ readonly met: boolean; readonly waitedMs: number; readonly state: AdapterReading }>;
  play(moves: readonly AdapterMove[], timeoutMs: number, hands: AdapterHands): Promise<{ readonly moves: readonly AdapterMoveResult[]; readonly state: AdapterReading }>;
}

export interface WrittenHelperHost {
  now(): number;
  sleep(ms: number): Promise<void>;
  screen(): Promise<{ readonly nodes: readonly UiNode[]; readonly size: { readonly width: number; readonly height: number } | undefined } | undefined>;
  look(areas: readonly LookArea[]): Promise<readonly Crop[]>;
  show(card: HelperPart): void;
}

/** Runs a helper the user allowed. It gets data from its own app only, and everything it returns is checked. */
export class ScriptHelper implements Helper {
  private memory: unknown = null;

  constructor(
    private readonly helper: HelperVersion,
    private readonly room: HelperRoom,
    private readonly host: WrittenHelperHost,
  ) {}

  async read(check: () => void): Promise<AdapterReading> {
    return this.answer((await this.observe(check)).reading);
  }

  async wait(condition: string, timeoutMs: number, check: () => void): Promise<{ readonly met: boolean; readonly waitedMs: number; readonly state: AdapterReading }> {
    const expression = parseExpression(condition);
    const started = this.host.now();
    for (;;) {
      const { reading } = await this.observe(check);
      const met = reading !== undefined && evaluate(expression, { value: (name) => reading.values[name], table: () => undefined }) === true;
      const waitedMs = this.host.now() - started;
      if (met || waitedMs >= timeoutMs) return { met, waitedMs, state: this.answer(reading) };
      await this.host.sleep(200);
    }
  }

  async play(moves: readonly AdapterMove[], timeoutMs: number, hands: AdapterHands): Promise<{ readonly moves: readonly AdapterMoveResult[]; readonly state: AdapterReading }> {
    const until = this.host.now() + timeoutMs;
    const results: AdapterMoveResult[] = [];
    let { input, reading } = await this.observe(hands.check);
    for (const move of moves) {
      // The rest of an action can be private text, and results end up in the activity list.
      const word = move.do.trim().split(/[\s(]/)[0]?.slice(0, 30) ?? "";
      const failed = (problem: string): void => void results.push({ do: word, ok: false, problem, changed: [] });
      if (move.when !== undefined) {
        const waited = await this.wait(move.when, Math.max(0, until - this.host.now()), hands.check);
        if (!waited.met) {
          failed(`${move.when} didn't become true in time.`);
          break;
        }
        ({ input, reading } = await this.observe(hands.check));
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
      const { steps } = plan.data;
      await hands.exclusive(async () => {
        for (const step of steps) {
          hands.check();
          await this.step(step, hands, `${this.helper.name}: ${word}`);
        }
      });
      await this.host.sleep(SETTLE_MS);
      ({ input, reading } = await this.observe(hands.check));
      results.push({ do: word, ok: true, changed: changes(before, reading) });
      if (this.host.now() >= until) break;
    }
    return { moves: results, state: this.answer(reading) };
  }

  private async step(step: HelperStep, hands: AdapterHands, label: string): Promise<void> {
    if ("tap" in step) return hands.tap(step.tap, label);
    if ("hold" in step) return hands.hold(step.hold, step.ms, label);
    if ("swipe" in step) return hands.swipe(step.swipe[0], step.swipe[1], step.ms, label);
    if ("key" in step) return hands.key(step.key, label);
    if ("wait" in step) return this.host.sleep(step.wait);
    throw new Error(`The helper ${this.helper.name} used an element step on an app it can't see elements for.`);
  }

  private async observe(check: () => void): Promise<{ readonly input: Record<string, unknown>; readonly reading: HelperReading | undefined }> {
    check();
    const [screen, crops] = await Promise.all([
      this.host.screen(),
      this.helper.pictures.length === 0 ? [] : this.host.look(this.helper.pictures.map((picture) => ({ ...picture, smooth: true }))),
    ]);
    const size = screen?.size;
    const parsedScope = helperSourceScope(this.helper);
    const packageName = this.helper.package ?? (parsedScope?.kind === "android" ? parsedScope.target : "");
    const input = {
      size: size === undefined ? null : { width: size.width, height: size.height },
      elements: size === undefined ? [] : elementsOf(screen?.nodes ?? [], packageName, size),
      pictures: crops.map(({ width, height, data }) => ({ width, height, data: Buffer.from(data).toString("base64") })),
    };
    const parsed = helperReadingSchema.nullable().safeParse(await this.call("read", { ...input, memory: this.memory }));
    if (!parsed.success) throw this.trouble("read returned something Ghosthands can't use", parsed.error);
    check();
    const reading = parsed.data ?? undefined;
    if (reading !== undefined) this.remember(reading.memory);
    if (reading === undefined) this.show("unsure", "It doesn't know this screen.", undefined);
    else this.show("ready", reading.card?.message ?? `Reads ${reading.screen}.`, reading);
    return { input, reading };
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
    return new Error(`The helper ${this.helper.name} failed. ${problem}${detail} Use a screenshot instead, or save a fixed helper for the user to allow.`);
  }

  private remember(memory: unknown): void {
    if (memory === undefined) return;
    if (JSON.stringify(memory).length > MAX_MEMORY) throw this.trouble("Its memory is larger than 20,000 characters.");
    this.memory = memory;
  }

  private show(status: HelperPart["status"], message: string, reading: HelperReading | undefined): void {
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
    const parsedScope = helperSourceScope(this.helper);
    const scopeKey = parsedScope === undefined ? this.helper.package ?? "" : formatScope(parsedScope);
    const packageName = this.helper.package ?? (parsedScope?.kind === "android" ? parsedScope.target : scopeKey);
    const rows = reading?.rows ?? [];
    return {
      package: packageName,
      scope: scopeKey,
      screen: reading?.screen,
      stop: reading?.stop ?? false,
      values: reading?.values ?? {},
      actions: reading === undefined || reading.stop ? [] : reading.actions,
      changes: [],
      ...(reading?.text === undefined ? {} : { text: reading.text }),
      ...(rows.length === 0
        ? {}
        : { rows, rowsFrom: { scope: scopeKey, at: new Date(this.host.now()).toISOString() } }),
      ...(reading?.card === undefined ? {} : { card: reading.card }),
    };
  }
}

/** Only what the helper's own app shows. Notifications, the keyboard and other apps stay out. */
function elementsOf(nodes: readonly UiNode[], packageName: string, size: { readonly width: number; readonly height: number }): unknown[] {
  const part = (value: number, whole: number): number => Math.round(Math.min(1, Math.max(0, value / whole)) * 10_000) / 10_000;
  return nodes
    .filter((node) => node.packageName === packageName && node.visibleToUser)
    .slice(0, MAX_ELEMENTS)
    .map(({ text, description, resourceId, className, clickable, enabled, checked, focused, bounds }) => {
      const [left, top, right, bottom] = [part(bounds.left, size.width), part(bounds.top, size.height), part(bounds.right, size.width), part(bounds.bottom, size.height)];
      return {
        text: text.slice(0, 500),
        description: description.slice(0, 500),
        id: resourceId.replace(/^[\w.]+:id\//, ""),
        type: className.split(".").at(-1) ?? "View",
        clickable,
        enabled,
        checked: checked ?? null,
        focused,
        box: [left, top, right - left, bottom - top],
        center: [(left + right) / 2, (top + bottom) / 2],
      };
    });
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
