import { randomUUID } from "node:crypto";
import type {
  Macro,
  MacroDeviceChoice,
  MacroDeviceSlot,
  MacroParams,
  MacroRunProgress,
  MacroStartInput,
  MacroStartResult,
} from "../../shared/macros.js";
import { MacroStepError, type MacroActor, type MacroDevice } from "./device.js";
import {
  MacroRunner,
  macroTreeIsUsersOwn,
  missingMacroParameters,
  missingMacroParametersMessage,
  type MacroLibrary,
} from "./runner.js";

const MAX_FINISHED_RUNS = 20;
const PAUSED_MESSAGE = "The user paused all agents in Ghosthands. Wait until they resume.";

/** Opens one device of a run for a slot and an actor. */
export type OpenMacroDevice = (
  choice: MacroDeviceChoice,
  slot: MacroDeviceSlot,
  actor: MacroActor,
) => Promise<MacroDevice>;

interface MacroSource {
  find(reference: string): Macro | undefined;
  get?(id: string): Macro | undefined;
}

type MacroSourceOrLibrary = MacroSource | MacroLibrary;

export interface MacroRunsDeps {
  /** The saved macros, such as MacroStore. */
  readonly macros?: MacroSourceOrLibrary | undefined;
  readonly store?: MacroSourceOrLibrary | undefined;
  readonly macroStore?: MacroSourceOrLibrary | undefined;
  readonly openDevice: OpenMacroDevice;
  readonly send?: ((progress: MacroRunProgress) => void) | undefined;
  readonly onProgress?: ((progress: MacroRunProgress) => void) | undefined;
  readonly progress?: ((progress: MacroRunProgress) => void) | undefined;
  readonly isPaused?: (() => boolean) | undefined;
  readonly now?: (() => number) | undefined;
  readonly sleep?: ((ms: number) => Promise<void>) | undefined;
  readonly newId?: (() => string) | undefined;
  readonly log?: ((line: string) => void) | undefined;
}

interface RunEntry {
  progress: MacroRunProgress;
  readonly macro: Macro;
  readonly params: MacroParams;
  readonly devices: ReadonlyMap<string, MacroDevice>;
  readonly controller: AbortController;
  readonly deviceKeys: readonly string[];
  readonly done: Promise<MacroRunProgress>;
  readonly resolveDone: (progress: MacroRunProgress) => void;
  readonly sequence: number;
  finished: boolean;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sourceOf(deps: MacroRunsDeps): MacroSourceOrLibrary | undefined {
  return deps.macros ?? deps.store ?? deps.macroStore;
}

function resolveMacro(source: MacroSourceOrLibrary | undefined, reference: string): Macro | undefined {
  if (source === undefined) return undefined;
  if (typeof source === "function") return source(reference);
  if ("get" in source && typeof source.get === "function") {
    const exact = source.get(reference);
    if (exact !== undefined) return exact;
  }
  return source.find(reference);
}

function deviceKey(choice: MacroDeviceChoice): string {
  return `${choice.device}\u0000${choice.display ?? "main"}`;
}

/**
 * Runs saved macros from the window and schedules. One run per device at a time, with progress
 * for every step, a stop button, and the last 20 finished runs kept in memory.
 */
export class MacroRuns {
  private readonly active = new Map<string, RunEntry>();
  private readonly finished: RunEntry[] = [];
  private readonly reservations = new Map<string, string>();
  private sequence = 0;
  private readonly library: MacroLibrary | undefined;

  constructor(private readonly deps: MacroRunsDeps) {
    const source = sourceOf(deps);
    this.library = source === undefined ? undefined : typeof source === "function" ? source : { find: (reference) => resolveMacro(source, reference) };
  }

  async start(input: MacroStartInput, actor: MacroActor, startedBy?: string): Promise<MacroStartResult> {
    if (this.deps.isPaused?.() === true) return { ok: false, error: PAUSED_MESSAGE };
    const macro = resolveMacro(this.library, input.macroId);
    if (macro === undefined) {
      return { ok: false, error: `No macro with id ${input.macroId}. Refresh the list and try again.` };
    }
    const chosen = this.checkChoices(macro, input.devices);
    if (!chosen.ok) return { ok: false, error: chosen.error };
    const choices = chosen.choices;
    const params = input.params ?? {};
    const missing = missingMacroParameters(macro, params, this.library);
    if (missing.length > 0) return { ok: false, error: missingMacroParametersMessage(missing) };

    const keys = [...new Set(choices.map(deviceKey))];
    for (const key of keys) {
      const running = this.activeByKey(key);
      if (running !== undefined) {
        const choice = choices.find((item) => deviceKey(item) === key);
        return {
          ok: false,
          error: `The macro ${running.progress.macroName} is already running on ${choice?.device ?? key}. Stop it first, or choose another device.`,
        };
      }
      const reserved = this.reservations.get(key);
      if (reserved !== undefined) {
        return {
          ok: false,
          error: `The macro ${reserved} is already starting on ${key}. Stop it first, or choose another device.`,
        };
      }
    }
    for (const key of keys) this.reservations.set(key, macro.name);
    try {
      const riskAllowed = actor.kind === "user" ? macroTreeIsUsersOwn(macro, this.library) : false;
      const runActor: MacroActor = {
        kind: actor.kind,
        name: actor.name,
        riskAllowed,
      };
      const devices = new Map<string, MacroDevice>();
      for (const slot of macro.devices) {
        const choice = choices.find((item) => item.slot === slot.id);
        if (choice === undefined) throw new Error(`Choose a device for ${slot.id}.`);
        const device = await this.deps.openDevice(choice, slot, runActor);
        devices.set(slot.id, device);
      }
      for (const key of keys) this.reservations.delete(key);
      const runId = this.deps.newId?.() ?? randomUUID();
      this.sequence += 1;
      const sequence = this.sequence;
      const startedByValue = startedBy ?? (actor.kind === "agent" ? actor.name : actor.name === "schedule" ? "schedule" : "user");
      const progress: MacroRunProgress = {
        runId,
        macroId: macro.id,
        macroName: macro.name,
        startedBy: startedByValue,
        devices: choices,
        step: 1,
        totalSteps: macro.steps.length,
        state: "running",
      };
      let resolveDone: ((value: MacroRunProgress) => void) | undefined;
      const done = new Promise<MacroRunProgress>((resolve) => {
        resolveDone = resolve;
      });
      const entry: RunEntry = {
        progress,
        macro,
        params,
        devices,
        controller: new AbortController(),
        deviceKeys: keys,
        done,
        resolveDone: (value) => resolveDone?.(value),
        sequence,
        finished: false,
      };
      this.active.set(runId, entry);
      this.emit(entry);
      void Promise.resolve().then(() => this.execute(entry));
      return { ok: true, runId };
    } catch (error) {
      for (const key of keys) this.reservations.delete(key);
      return { ok: false, error: errorMessage(error) };
    }
  }

  private checkChoices(
    macro: Macro,
    devices: readonly MacroDeviceChoice[],
  ): { readonly ok: true; readonly choices: readonly MacroDeviceChoice[] } | { readonly ok: false; readonly error: string } {
    const bySlot = new Map<string, MacroDeviceChoice>();
    const known = new Set(macro.devices.map((slot) => slot.id));
    for (const choice of devices) {
      if (!known.has(choice.slot)) {
        return { ok: false, error: `There is no device named ${choice.slot} in this macro.` };
      }
      if (bySlot.has(choice.slot)) {
        return { ok: false, error: `Choose one device for ${choice.slot}.` };
      }
      if (choice.device.trim() === "") {
        return { ok: false, error: `Choose a device for ${choice.slot}.` };
      }
      bySlot.set(choice.slot, choice);
    }
    const choices: MacroDeviceChoice[] = [];
    for (const slot of macro.devices) {
      const choice = bySlot.get(slot.id);
      if (choice === undefined) return { ok: false, error: `Choose a device for ${slot.id}.` };
      choices.push(choice);
    }
    return { ok: true, choices };
  }

  private activeByKey(key: string): RunEntry | undefined {
    for (const entry of this.active.values()) {
      if (!entry.finished && entry.deviceKeys.includes(key)) return entry;
    }
    return undefined;
  }

  private async execute(entry: RunEntry): Promise<void> {
    if (entry.finished) return;
    const runner = new MacroRunner(entry.devices, {
      macros: this.library,
      ...(this.deps.now === undefined ? {} : { now: this.deps.now }),
      ...(this.deps.sleep === undefined ? {} : { sleep: this.deps.sleep }),
      stopSignal: entry.controller.signal,
      checkParams: false,
      check: () => {
        if (this.deps.isPaused?.() === true) throw new MacroStepError(PAUSED_MESSAGE, false, true);
      },
      onStep: (step) => {
        if (entry.finished) return;
        if (step === entry.progress.step) return;
        this.update(entry, { step, state: "running", error: undefined });
      },
    });
    let result;
    try {
      result = await runner.run(entry.macro, entry.params);
    } catch (error) {
      if (entry.finished) return;
      if (error instanceof MacroStepError && error.stops) {
        this.finish(entry, { state: "stopped", error: error.message });
      } else {
        this.finish(entry, { state: "failed", error: errorMessage(error) });
      }
      return;
    }
    if (entry.finished) return;
    if (result.completed) {
      this.finish(entry, { state: "done", step: result.totalSteps, error: undefined });
      return;
    }
    const failed = result.failedStep;
    this.finish(entry, {
      state: "failed",
      step: failed?.index ?? entry.progress.step,
      error: failed?.error ?? "The macro stopped early.",
    });
  }

  private update(entry: RunEntry, patch: Partial<MacroRunProgress>): void {
    entry.progress = { ...entry.progress, ...patch };
    this.emit(entry);
  }

  private emit(entry: RunEntry): void {
    for (const listener of [this.deps.send, this.deps.onProgress, this.deps.progress]) {
      if (listener === undefined) continue;
      try {
        listener(entry.progress);
      } catch (error) {
        this.deps.log?.(`Macro progress listener failed: ${errorMessage(error)}`);
      }
    }
  }

  private finish(entry: RunEntry, patch: Partial<MacroRunProgress>): void {
    if (entry.finished) return;
    entry.finished = true;
    entry.progress = { ...entry.progress, ...patch };
    this.emit(entry);
    this.active.delete(entry.progress.runId);
    this.finished.unshift(entry);
    while (this.finished.length > MAX_FINISHED_RUNS) this.finished.pop();
    entry.resolveDone(entry.progress);
  }

  /** Stops one running macro. Its progress becomes stopped at once. */
  stop(runId: string): boolean {
    const entry = this.active.get(runId);
    if (entry === undefined || entry.finished) return false;
    entry.controller.abort(new MacroStepError("Stopped.", false, true));
    this.finish(entry, { state: "stopped", error: "Stopped." });
    return true;
  }

  /** Stops every running macro, for example when the user pauses agents. */
  stopAll(reason: string = "Stopped."): void {
    for (const entry of this.active.values()) {
      if (entry.finished) continue;
      entry.controller.abort(new MacroStepError(reason, false, true));
      this.finish(entry, { state: "stopped", error: reason });
    }
  }

  /** Pausing agents stops every running macro. */
  pause(): void {
    this.stopAll(PAUSED_MESSAGE);
  }

  /** Running macros, then the last 20 finished ones, newest first. */
  list(): readonly MacroRunProgress[] {
    const running = [...this.active.values()]
      .toSorted((a, b) => b.sequence - a.sequence)
      .map((entry) => entry.progress);
    return [...running, ...this.finished.map((entry) => entry.progress)];
  }

  get(runId: string): MacroRunProgress | undefined {
    const active = this.active.get(runId);
    if (active !== undefined) return active.progress;
    return this.finished.find((entry) => entry.progress.runId === runId)?.progress;
  }

  /** Resolves when a run finishes. */
  wait(runId: string): Promise<MacroRunProgress> {
    const active = this.active.get(runId);
    if (active !== undefined) return active.done;
    const finished = this.finished.find((entry) => entry.progress.runId === runId);
    if (finished !== undefined) return doneProgress(finished.progress);
    return Promise.reject(new Error(`No macro run with id ${runId}.`));
  }
}

function doneProgress(progress: MacroRunProgress): Promise<MacroRunProgress> {
  return Promise.resolve(progress);
}
