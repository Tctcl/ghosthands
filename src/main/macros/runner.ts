import {
  formatMacroTarget,
  isUsersOwn,
  macroParameterNames,
  macroSchema,
  renderMacroText,
  type Macro,
  type MacroDeviceSlot,
  type MacroParams,
  type MacroRunResult,
  type MacroStep,
  type MacroTarget,
  type NormalizedPoint,
} from "../../shared/macros.js";
import { MacroStepError, type MacroDevice, type MacroElement, type MacroLook } from "./device.js";
import { matchElement, type MacroElementMatch } from "./match.js";

const DEFAULT_TARGET_TIMEOUT_MS = 5000;
const DEFAULT_WAIT_FOR_ELEMENT_TIMEOUT_MS = 5000;
const DEFAULT_ASSERT_TIMEOUT_MS = 2000;
const WAIT_POLL_MS = 200;
const RETRY_DELAY_MS = 200;
const MAX_MACRO_DEPTH = 3;

/** A saved macro lookup, such as MacroStore, or a plain function for tests. */
export type MacroLibrary = { find(reference: string): Macro | undefined } | ((reference: string) => Macro | undefined);

/** Finds a macro by id or name in a library. */
export function findMacroIn(library: MacroLibrary | undefined, reference: string): Macro | undefined {
  if (library === undefined) return undefined;
  return typeof library === "function" ? library(reference) : library.find(reference);
}

/** Freezes a macro and every nested macro it names at the start of a run. */
export function snapshotMacroTree(
  source: MacroLibrary | undefined,
  root: Macro,
): { readonly macro: Macro; readonly library: MacroLibrary } {
  const byReference = new Map<string, Macro>();
  const clones = new Map<string, Macro>();
  const visit = (original: Macro): Macro => {
    const known = clones.get(original.id);
    if (known !== undefined) return known;
    const copy = macroSchema.parse(JSON.parse(JSON.stringify(original)));
    clones.set(copy.id, copy);
    byReference.set(copy.id, copy);
    byReference.set(copy.name, copy);
    for (const step of copy.steps) {
      if (step.kind !== "macro") continue;
      const nested = findMacroIn(source, step.macro);
      if (nested === undefined) continue;
      const nestedCopy = visit(nested);
      byReference.set(step.macro, nestedCopy);
    }
    return copy;
  };
  const macro = visit(root);
  const find = (reference: string): Macro | undefined => {
    const exact = byReference.get(reference);
    if (exact !== undefined) return exact;
    const wanted = reference.trim().toLocaleLowerCase();
    for (const candidate of clones.values()) {
      if (candidate.name.trim().toLocaleLowerCase() === wanted) return candidate;
    }
    return undefined;
  };
  return { macro, library: { find } };
}

/** The names of all blanks in a macro and the macros it runs, in order of first use. */
export function macroParameterNamesDeep(
  macro: Macro,
  library: MacroLibrary | undefined,
  chain: ReadonlySet<string> = new Set(),
): string[] {
  const names: string[] = [];
  const add = (name: string): void => {
    if (!names.includes(name)) names.push(name);
  };
  for (const name of macroParameterNames(macro.steps)) add(name);
  const nextChain = new Set(chain);
  nextChain.add(macro.id);
  for (const step of macro.steps) {
    if (step.kind !== "macro") continue;
    const nested = findMacroIn(library, step.macro);
    if (nested === undefined || nextChain.has(nested.id)) continue;
    for (const name of macroParameterNamesDeep(nested, library, nextChain)) add(name);
  }
  return names;
}

/** True when the user made the macro and every macro it runs, and nobody else changed their steps. */
export function macroTreeIsUsersOwn(
  macro: Macro,
  library: MacroLibrary | undefined,
  chain: ReadonlySet<string> = new Set(),
): boolean {
  if (!isUsersOwn(macro)) return false;
  const nextChain = new Set(chain);
  nextChain.add(macro.id);
  for (const step of macro.steps) {
    if (step.kind !== "macro") continue;
    const nested = findMacroIn(library, step.macro);
    if (nested === undefined) return false;
    if (nextChain.has(nested.id)) continue;
    if (!macroTreeIsUsersOwn(nested, library, nextChain)) return false;
  }
  return true;
}

/** The names of required values that are missing or empty for a macro and its nested macros. */
export function missingMacroParameters(
  macro: Macro,
  params: MacroParams,
  library: MacroLibrary | undefined,
): string[] {
  return macroParameterNamesDeep(macro, library).filter((name) => {
    const value = params[name];
    return value === undefined || value === "";
  });
}

/** Plain words for missing blanks. One keeps the old sentence exactly. */
export function missingMacroParametersMessage(names: readonly string[]): string {
  if (names.length === 1) {
    const name = names[0] ?? "";
    return `Missing parameter ${name}. Pass ${name} in params.`;
  }
  return `Missing parameters ${names.join(", ")}. Pass them in params.`;
}

const MAX_TIMEOUT = 300_000;
/** A timeout that the runner knows it raised, so it can wait for the device call to end before retrying. */
class StepTimeoutError extends Error {
  override name = "StepTimeoutError";
}

/** A click, fill or select that timed out while waiting for its target, not while acting. */
class TargetLookupError extends Error {
  override name = "TargetLookupError";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isStopError(error: unknown): error is MacroStepError {
  return error instanceof MacroStepError && error.stops;
}

/** Where one slot of the top-level macro runs. */
interface AvailableDevice {
  readonly slot: MacroDeviceSlot;
  readonly device: MacroDevice;
}

interface RunContext {
  readonly macro: Macro;
  readonly slots: ReadonlyMap<string, MacroDevice>;
  readonly available: readonly AvailableDevice[];
  readonly chain: readonly string[];
  readonly depth: number;
  /** The signal of the outer macro step, so its time limit reaches nested steps. */
  readonly parentSignal?: AbortSignal | undefined;
}

interface Located {
  readonly kind: "element";
  readonly look: MacroLook;
  readonly element: MacroElement;
}

export interface MacroRunnerOptions {
  /** Another saved macro lookup for macro steps and nested blanks. */
  readonly macros?: MacroLibrary | undefined;
  /** The clock for polling timeouts. */
  readonly now?: (() => number) | undefined;
  /** A custom sleep, mainly for tests. */
  readonly sleep?: ((ms: number) => Promise<void>) | undefined;
  /** Called before each top-level step with its 1-based number. */
  readonly onStep?: ((step: number) => void) | undefined;
  /** Aborts the current step and ends the run with a stopped error. */
  readonly stopSignal?: AbortSignal | undefined;
  /** Check all blanks before the first step. Old single-phone macros keep failing at the step itself. */
  readonly checkParams?: boolean | undefined;
  /** Extra check before each device check, such as whether agents are paused. */
  readonly check?: (() => void) | undefined;
}

function hasNewBlankStep(macro: Macro): boolean {
  return macro.steps.some((step) => step.kind === "fill" || step.kind === "select" || step.kind === "open" || step.kind === "macro");
}

/** A macro run result, with the original failure kept for nested macros. */
interface MacroInternalResult {
  readonly result: MacroRunResult;
  readonly failure?: unknown;
}

/**
 * Runs a macro's steps in order on the devices of its slots. Targets match by role and name, or by
 * the old phone fields. A click, fill or select waits for its target. Each step can set retries and a timeout.
 */
export class MacroRunner {
  private readonly now: () => number;
  private readonly sleep: ((ms: number) => Promise<void>) | undefined;

  constructor(
    private readonly devices: ReadonlyMap<string, MacroDevice>,
    private readonly options: MacroRunnerOptions = {},
  ) {
    this.now = this.options.now ?? Date.now;
    this.sleep = this.options.sleep;
  }

  async run(macro: Macro, params: MacroParams = {}): Promise<MacroRunResult> {
    const library = this.options.macros;
    const missing = missingMacroParameters(macro, params, library);
    const firstStep = macro.steps[0];
    const firstNeedsBlank =
      firstStep !== undefined && macroParameterNames([firstStep]).some((name) => missing.includes(name));
    const shouldCheck =
      this.options.checkParams ??
      (library !== undefined || hasNewBlankStep(macro) || missing.length > 1 || firstNeedsBlank);
    if (shouldCheck && missing.length > 0) throw new Error(missingMacroParametersMessage(missing));
    const available = this.buildAvailable(macro);
    const rootSlots = this.slotsFor(macro, available);
    const context: RunContext = {
      macro,
      slots: rootSlots,
      available,
      chain: [macro.id],
      depth: 0,
    };
    return (await this.runMacro(context, params, true)).result;
  }

  private buildAvailable(macro: Macro): AvailableDevice[] {
    return macro.devices.flatMap((slot) => {
      const device = this.devices.get(slot.id);
      return device === undefined ? [] : [{ slot, device }];
    });
  }

  private slotsFor(macro: Macro, available: readonly AvailableDevice[]): ReadonlyMap<string, MacroDevice> {
    const slots = new Map<string, MacroDevice>();
    for (const slot of macro.devices) {
      const exact = available.find((entry) => entry.slot.id === slot.id && entry.slot.kind === slot.kind) ??
        available.find((entry) => entry.slot.id === slot.id);
      if (exact !== undefined && exact.slot.kind === slot.kind) {
        slots.set(slot.id, exact.device);
        continue;
      }
      const sameKind = available.find((entry) => entry.slot.kind === slot.kind);
      if (sameKind !== undefined) slots.set(slot.id, sameKind.device);
    }
    return slots;
  }

  private async runMacro(
    context: RunContext,
    params: MacroParams,
    emitSteps: boolean,
  ): Promise<MacroInternalResult> {
    const { macro } = context;
    const totalSteps = macro.steps.length;
    let stepsRun = 0;
    for (const [index, step] of macro.steps.entries()) {
      const device = this.deviceForStep(context, step);
      if (this.options.stopSignal?.aborted === true || context.parentSignal?.aborted === true) {
        throw new MacroStepError("Stopped.", false, true);
      }
      this.checkDevice(device);
      if (emitSteps) this.options.onStep?.(index + 1);
      try {
        await this.runWithRetries(step, params, context, device);
      } catch (error) {
        if (isStopError(error)) throw error;
        return {
          result: {
            macroId: macro.id,
            macroName: macro.name,
            completed: false,
            stepsRun,
            totalSteps,
            failedStep: {
              index: index + 1,
              kind: step.kind,
              error: errorMessage(error),
            },
          },
          failure: error,
        };
      }
      stepsRun = index + 1;
    }
    return {
      result: {
        macroId: macro.id,
        macroName: macro.name,
        completed: true,
        stepsRun,
        totalSteps,
      },
    };
  }

  private checkDevice(device: MacroDevice): void {
    this.options.check?.();
    device.check();
  }

  private deviceForStep(context: RunContext, step: MacroStep): MacroDevice {
    const slotId = step.on ?? context.macro.devices[0]?.id;
    const device = slotId === undefined ? undefined : context.slots.get(slotId);
    if (device === undefined) {
      throw new Error(`There is no device named ${step.on ?? ""} for this step.`);
    }
    return device;
  }

  private async runWithRetries(
    step: MacroStep,
    params: MacroParams,
    context: RunContext,
    device: MacroDevice,
  ): Promise<void> {
    const retries = step.retries ?? 0;
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      if (attempt > 0) {
        this.checkDevice(device);
        await this.wait(RETRY_DELAY_MS, context.parentSignal ?? this.options.stopSignal);
      }
      try {
        await this.runAttempt(step, params, context, device);
        return;
      } catch (error) {
        if (isStopError(error)) throw error;
        // Pause wins over a step failure: let it stop the whole run.
        this.checkDevice(device);
        if (error instanceof MacroStepError && (error.sent === true || error.sent === "maybe")) throw error;
        lastError = error;
      }
    }
    throw lastError;
  }

  private async runAttempt(
    step: MacroStep,
    params: MacroParams,
    context: RunContext,
    device: MacroDevice,
  ): Promise<void> {
    const controller = new AbortController();
    const stopReason = new MacroStepError("Stopped.", false, true);
    const sources = [this.options.stopSignal, context.parentSignal].filter(
      (signal): signal is AbortSignal => signal !== undefined,
    );
    const onStop = (): void => {
      if (controller.signal.aborted) return;
      const reason = sources.find((signal) => signal.aborted)?.reason;
      controller.abort(reason instanceof MacroStepError ? reason : stopReason);
    };
    for (const source of sources) {
      if (source.aborted) onStop();
      else source.addEventListener("abort", onStop, { once: true });
    }
    const timeoutMs = step.timeoutMs;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timeoutReason: StepTimeoutError | undefined;
    let timedOut = false;
    if (timeoutMs !== undefined) {
      const clamped = Math.min(timeoutMs, MAX_TIMEOUT);
      timer = setTimeout(() => {
        timedOut = true;
        timeoutReason = new StepTimeoutError(
          `Step ${step.kind} timed out after ${clamped} ms. Raise timeoutMs or check the phone's screen.`,
        );
        if (!controller.signal.aborted) controller.abort(timeoutReason);
      }, clamped);
    }
    const work = Promise.resolve().then(() => this.runStep(step, params, context, device, controller.signal));
    const workDone = work.then(
      () => ({ ok: true as const }),
      (error: unknown) => ({ ok: false as const, error }),
    );
    let onAbort: (() => void) | undefined;
    const aborted = new Promise<never>((_resolve, reject) => {
      onAbort = (): void => {
        const reason = controller.signal.reason;
        reject(reason instanceof Error ? reason : stopReason);
      };
      if (controller.signal.aborted) onAbort();
      else controller.signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      const result = await Promise.race([
        workDone.then((outcome) => {
          if (!outcome.ok) throw outcome.error;
          return { done: true as const };
        }),
        aborted,
      ]);
      if (result.done) return;
    } catch (error) {
      if (controller.signal.aborted) {
        const reason = controller.signal.reason;
        const settled = await workDone;
        if (reason === stopReason) {
          // Wait until the device call has ended, then end the run as stopped.
          throw stopReason;
        }
        if (timedOut) {
          // A timeout waits for the device call to end, so two attempts never overlap.
          if (settled.ok) return;
          if (
            settled.error instanceof MacroStepError &&
            (settled.error.sent === true || settled.error.sent === "maybe")
          ) {
            throw settled.error;
          }
          if (settled.error instanceof TargetLookupError) throw settled.error;
          if (timeoutReason !== undefined) throw timeoutReason;
        }
        throw reason instanceof Error ? reason : error;
      }
      throw error;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      if (onAbort !== undefined) controller.signal.removeEventListener("abort", onAbort);
      for (const source of sources) source.removeEventListener("abort", onStop);
    }
  }

  private async wait(ms: number, signal: AbortSignal | undefined): Promise<void> {
    if (signal?.aborted === true) {
      const reason = signal.reason;
      throw reason instanceof Error ? reason : new MacroStepError("Stopped.", false, true);
    }
    const sleeping = this.sleep === undefined
      ? new Promise<void>((resolve) => setTimeout(resolve, ms))
      : this.sleep(ms);
    if (signal === undefined) {
      await sleeping;
      return;
    }
    let listener: (() => void) | undefined;
    const stopped = new Promise<never>((_resolve, reject) => {
      listener = (): void => {
        const reason = signal.reason;
        reject(reason instanceof Error ? reason : new MacroStepError("Stopped.", false, true));
      };
      signal.addEventListener("abort", listener, { once: true });
    });
    try {
      await Promise.race([sleeping, stopped]);
    } finally {
      if (listener !== undefined) signal.removeEventListener("abort", listener);
    }
  }

  private async runStep(
    step: MacroStep,
    params: MacroParams,
    context: RunContext,
    device: MacroDevice,
    signal: AbortSignal,
  ): Promise<void> {
    switch (step.kind) {
      case "tap":
        return this.tapStep(step, context, device, signal);
      case "swipe":
        return this.swipeStep(step, context, device, signal);
      case "type": {
        const text = renderMacroText(step.text, params);
        const touch = this.requireTouchTouch(device, "type");
        await touch.type(text);
        return;
      }
      case "key": {
        const touch = this.requireTouchTouch(device, "key");
        await touch.key(step.key, step.modifiers);
        return;
      }
      case "wait":
        await this.wait(step.ms, signal);
        return;
      case "launch_app":
        await device.open(step.package, signal);
        return;
      case "game": {
        const touch = this.requireTouchTouch(device, "game");
        await touch.game(step.package, step.moves);
        return;
      }
      case "checkpoint":
        return this.checkpointStep(step, device, signal);
      case "voice":
        await device.special({ kind: "voice", text: step.text }, signal);
        return;
      case "wait_for_element":
        return this.waitForElementStep(step, device, signal);
      case "assert":
        return this.assertStep(step, device, signal);
      case "fill":
        return this.fillStep(step, params, device, signal);
      case "select":
        return this.selectStep(step, params, device, signal);
      case "press":
        await device.press(step.key, signal);
        return;
      case "scroll":
        await device.scroll(step.direction, step.amount ?? 1, signal);
        return;
      case "open":
        await device.open(renderMacroText(step.what, params), signal);
        return;
      case "helper":
        await device.special(
          { kind: "helper", do: step.do, ...(step.when === undefined ? {} : { when: step.when }) },
          signal,
        );
        return;
      case "goal":
        await device.special(
          { kind: "goal", goal: step.goal, doneWhen: step.doneWhen },
          signal,
        );
        return;
      case "go_to":
        await device.special({ kind: "go_to", place: step.place }, signal);
        return;
      case "photo":
        await device.special(
          { kind: "photo", camera: step.camera, ...(step.lens === undefined ? {} : { lens: step.lens }) },
          signal,
        );
        return;
      case "macro":
        return this.macroStep(step, params, context, signal);
    }
  }

  private requireTouchTouch(device: MacroDevice, what = "tap"): NonNullable<MacroDevice["touch"]> {
    const touch = device.touch;
    if (touch === undefined) throw new Error(`This device cannot do the ${what} step. Use a phone for it.`);
    return touch;
  }

  private touchHow(how: "double" | "right" | "long" | undefined): "double" | "long" | undefined {
    if (how === "right") throw new Error("Phones have no right click.");
    return how;
  }

  private async tapStep(
    step: Extract<MacroStep, { kind: "tap" }>,
    _context: RunContext,
    device: MacroDevice,
    signal: AbortSignal,
  ): Promise<void> {
    if (step.target === undefined) {
      if (step.position === undefined) throw new Error("This tap has no position.");
      await this.requireTouchTouch(device).tap(step.position, this.touchHow(step.how));
      return;
    }
    if (step.position !== undefined) {
      const resolved = await this.resolveLegacyTarget(
        device,
        step.target,
        step.position,
        step.allowPositionFallback === true,
        signal,
        step.timeoutMs,
      );
      if (resolved.kind === "element") {
        await device.click(resolved.look, resolved.element, step.how, signal);
      } else {
        await this.requireTouchTouch(device).tap(resolved.point, this.touchHow(step.how));
      }
      return;
    }
    const located = await this.locate(device, step.target, "click", signal, step.timeoutMs);
    await device.click(located.look, located.element, step.how, signal);
  }

  private async swipeStep(
    step: Extract<MacroStep, { kind: "swipe" }>,
    _context: RunContext,
    device: MacroDevice,
    signal: AbortSignal,
  ): Promise<void> {
    let from: NormalizedPoint = step.from;
    if (step.target !== undefined) {
      const resolved = await this.resolveLegacyTarget(
        device,
        step.target,
        step.from,
        step.allowPositionFallback === true,
        signal,
        step.timeoutMs,
      );
      from = resolved.kind === "element"
        ? resolved.element.at ?? step.from
        : resolved.point;
    }
    const touch = this.requireTouchTouch(device);
    await touch.swipe(from, step.to, step.durationMs);
  }

  private async checkpointStep(
    step: Extract<MacroStep, { kind: "checkpoint" }>,
    device: MacroDevice,
    signal: AbortSignal,
  ): Promise<void> {
    let look: MacroLook;
    try {
      look = await device.look(signal);
    } catch (error) {
      if (isStopError(error)) throw error;
      throw new Error(
        `Could not read the screen to check for "${step.text}". Try again, or check the phone yourself.`,
      );
    }
    const found = look.text.toLocaleLowerCase().includes(step.text.toLocaleLowerCase());
    if (!found) {
      throw new Error(`Checkpoint failed: "${step.text}" is not visible on the screen. Check the phone and try again.`);
    }
  }

  private async waitForElementStep(
    step: Extract<MacroStep, { kind: "wait_for_element" }>,
    device: MacroDevice,
    signal: AbortSignal,
  ): Promise<void> {
    const timeoutMs = step.timeoutMs ?? DEFAULT_WAIT_FOR_ELEMENT_TIMEOUT_MS;
    const outcome = await this.pollUntil(device, timeoutMs, signal, (look) =>
      matchElement(step.target, look.elements, "none").kind === "missing"
        ? `element ${formatMacroTarget(step.target)} is not on screen`
        : undefined,
    );
    if (outcome.matched) return;
    const readNote = outcome.lastReadError === undefined ? "" : ` Last read error: ${outcome.lastReadError}`;
    throw new Error(
      `No element matching ${formatMacroTarget(step.target)} appeared within ${timeoutMs} ms.${readNote}`,
    );
  }

  private async assertStep(
    step: Extract<MacroStep, { kind: "assert" }>,
    device: MacroDevice,
    signal: AbortSignal,
  ): Promise<void> {
    const timeoutMs = step.timeoutMs ?? DEFAULT_ASSERT_TIMEOUT_MS;
    const outcome = await this.pollUntil(device, timeoutMs, signal, (look) => {
      if (step.target !== undefined && matchElement(step.target, look.elements, "none").kind === "missing") {
        return `element ${formatMacroTarget(step.target)} is not present`;
      }
      if (step.text !== undefined) {
        const found = look.text.toLocaleLowerCase().includes(step.text.toLocaleLowerCase());
        if (!found) return `text ${JSON.stringify(step.text)} is not visible`;
      }
      return undefined;
    });
    if (outcome.matched) return;
    const readNote = outcome.lastReadError === undefined ? "" : ` Last read error: ${outcome.lastReadError}`;
    const detail = outcome.lastReason ?? "the screen's elements could not be read";
    throw new Error(`Assertion failed: ${detail}.${readNote}`);
  }

  private async fillStep(
    step: Extract<MacroStep, { kind: "fill" }>,
    params: MacroParams,
    device: MacroDevice,
    signal: AbortSignal,
  ): Promise<void> {
    const text = renderMacroText(step.text, params);
    const located = await this.locate(device, step.target, "fill", signal, step.timeoutMs);
    await device.fill(located.look, located.element, text, signal);
  }

  private async selectStep(
    step: Extract<MacroStep, { kind: "select" }>,
    params: MacroParams,
    device: MacroDevice,
    signal: AbortSignal,
  ): Promise<void> {
    const option = renderMacroText(step.option, params);
    const located = await this.locate(device, step.target, "select", signal, step.timeoutMs);
    await device.select(located.look, located.element, option, signal);
  }

  private async macroStep(
    step: Extract<MacroStep, { kind: "macro" }>,
    params: MacroParams,
    context: RunContext,
    signal: AbortSignal,
  ): Promise<void> {
    const nested = findMacroIn(this.options.macros, step.macro);
    if (nested === undefined) throw new Error(`No macro named ${step.macro}. Save it first, then run this macro.`);
    if (context.chain.includes(nested.id)) {
      throw new Error(`The macro ${nested.name} is already running in this macro.`);
    }
    const depth = context.depth + 1;
    if (depth > MAX_MACRO_DEPTH) {
      throw new Error(`Macros can only run ${MAX_MACRO_DEPTH} deep. Remove a macro step from the chain.`);
    }
    if (context.available.length === 0) throw new Error("This macro has no device to run on.");
    const slots = this.slotsFor(nested, context.available);
    const nestedContext: RunContext = {
      macro: nested,
      slots,
      available: context.available,
      chain: [...context.chain, nested.id],
      depth,
      parentSignal: signal,
    };
    const { result, failure } = await this.runMacro(nestedContext, params, false);
    if (result.completed) return;
    const failed = result.failedStep;
    const message =
      failed === undefined
        ? `The macro ${nested.name} stopped early.`
        : `In macro ${JSON.stringify(nested.name)}, step ${failed.index} (${failed.kind}): ${failed.error}`;
    const nestedError = failure instanceof MacroStepError ? failure : undefined;
    const sent: boolean | "maybe" =
      nestedError?.sent === "maybe"
        ? "maybe"
        : nestedError?.sent === true || result.stepsRun > 0
          ? true
          : false;
    const stops = nestedError?.stops === true;
    throw new MacroStepError(message, sent, stops);
  }

  private async pollUntil(
    device: MacroDevice,
    timeoutMs: number,
    signal: AbortSignal,
    check: (look: MacroLook) => string | undefined,
  ): Promise<{ readonly matched: boolean; readonly lastReason: string | undefined; readonly lastReadError: string | undefined }> {
    const deadline = this.now() + timeoutMs;
    const maxPolls = Math.max(1, Math.ceil(timeoutMs / WAIT_POLL_MS) + 1);
    let lastReason: string | undefined;
    let lastReadError: string | undefined;
    let everChecked = false;
    for (let poll = 0; poll < maxPolls; poll += 1) {
      this.checkDevice(device);
      if (signal.aborted) {
        const reason = signal.reason;
        throw reason instanceof Error ? reason : new MacroStepError("Stopped.", false, true);
      }
      try {
        const look = await device.look(signal);
        lastReadError = undefined;
        everChecked = true;
        const reason = check(look);
        if (reason === undefined) return { matched: true, lastReason: undefined, lastReadError: undefined };
        lastReason = reason;
      } catch (error) {
        if (isStopError(error)) throw error;
        if (signal.aborted) {
          const reason = signal.reason;
          throw reason instanceof Error ? reason : new MacroStepError("Stopped.", false, true);
        }
        lastReadError = errorMessage(error);
      }
      const remaining = deadline - this.now();
      if (remaining <= 0) break;
      await this.wait(Math.min(WAIT_POLL_MS, remaining), signal);
    }
    return { matched: false, lastReason: everChecked ? lastReason : undefined, lastReadError };
  }

  private async findTarget(
    device: MacroDevice,
    target: MacroTarget,
    action: "click" | "fill" | "select",
    signal: AbortSignal,
    timeoutMs: number | undefined,
  ): Promise<Located | { readonly kind: "missing"; readonly lastReadError: string | undefined; readonly timeout: number }> {
    const timeout = timeoutMs ?? DEFAULT_TARGET_TIMEOUT_MS;
    const deadline = this.now() + timeout;
    const maxPolls = Math.max(1, Math.ceil(timeout / WAIT_POLL_MS) + 1);
    let lastReadError: string | undefined;
    for (let poll = 0; poll < maxPolls; poll += 1) {
      this.checkDevice(device);
      if (signal.aborted) {
        const reason = signal.reason;
        if (reason instanceof StepTimeoutError) return { kind: "missing", lastReadError, timeout };
        throw reason instanceof Error ? reason : new MacroStepError("Stopped.", false, true);
      }
      let look: MacroLook | undefined;
      try {
        look = await device.look(signal);
        lastReadError = undefined;
      } catch (error) {
        if (isStopError(error)) throw error;
        if (signal.aborted) {
          const reason = signal.reason;
          if (reason instanceof StepTimeoutError) return { kind: "missing", lastReadError, timeout };
          throw reason instanceof Error ? reason : new MacroStepError("Stopped.", false, true);
        }
        lastReadError = errorMessage(error);
      }
      if (look !== undefined) {
        const match: MacroElementMatch = matchElement(target, look.elements, action);
        if (match.kind === "found") return { kind: "element", look, element: match.element };
        if (match.kind === "ambiguous") throw new Error(match.message);
      }
      const remaining = deadline - this.now();
      if (remaining <= 0) break;
      try {
        await this.wait(Math.min(WAIT_POLL_MS, remaining), signal);
      } catch (error) {
        const reason = signal.reason;
        if (reason instanceof StepTimeoutError) return { kind: "missing", lastReadError, timeout };
        throw error;
      }
    }
    return { kind: "missing", lastReadError, timeout };
  }

  private async locate(
    device: MacroDevice,
    target: MacroTarget,
    action: "click" | "fill" | "select",
    signal: AbortSignal,
    timeoutMs: number | undefined,
  ): Promise<Located> {
    const found = await this.findTarget(device, target, action, signal, timeoutMs);
    if (found.kind === "element") return found;
    const note = found.lastReadError === undefined ? "" : ` Last read error: ${found.lastReadError}`;
    throw new TargetLookupError(
      `No element matching ${formatMacroTarget(target)} appeared within ${found.timeout} ms.${note}`,
    );
  }

  /** Uses the matched target, waiting for it like other steps, and falls back to the stored position only when allowed. */
  private async resolveLegacyTarget(
    device: MacroDevice,
    target: MacroTarget,
    fallback: NormalizedPoint,
    allowFallback: boolean,
    signal: AbortSignal,
    timeoutMs: number | undefined,
  ): Promise<Located | { readonly kind: "point"; readonly point: NormalizedPoint }> {
    const found = await this.findTarget(device, target, "click", signal, timeoutMs);
    if (found.kind === "element") {
      if (found.element.at !== undefined) return found;
      if (allowFallback) return { kind: "point", point: fallback };
      throw new Error(`The element matching ${formatMacroTarget(target)} has no position.`);
    }
    if (allowFallback) return { kind: "point", point: fallback };
    const note = found.lastReadError === undefined ? "" : ` Last read error: ${found.lastReadError}`;
    throw new TargetLookupError(
      `No element matching ${formatMacroTarget(target)} appeared within ${found.timeout} ms.${note}`,
    );
  }
}
