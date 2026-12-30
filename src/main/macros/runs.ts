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
import type { AgentSession } from "../agents/identity.js";
import { MacroStepError, type MacroActor, type MacroDevice } from "./device.js";
import {
  MacroRunner,
  macroTreeIsUsersOwn,
  missingMacroParameters,
  missingMacroParametersMessage,
  snapshotMacroTree,
  type MacroLibrary,
} from "./runner.js";

const MAX_FINISHED_RUNS = 20;
const PAUSED_MESSAGE = "The user paused all agents in Ghosthands. Wait until they resume.";

/** Opens one device of a run for a slot and an actor. */
export type OpenMacroDevice = (
  choice: MacroDeviceChoice,
  slot: MacroDeviceSlot,
  actor: MacroActor,
  signal: AbortSignal,
  agent?: AgentSession | undefined,
) => Promise<MacroDevice>;

interface MacroSource {
  find(reference: string): Macro | undefined;
  get?(id: string): Macro | undefined;
}

type MacroSourceOrLibrary = MacroSource | MacroLibrary;

export interface MacroRunsDeps {
  /** The saved macros, such as MacroStore. */
  readonly macros?: MacroSourceOrLibrary | undefined;
  readonly openDevice: OpenMacroDevice;
  readonly send?: ((progress: MacroRunProgress) => void) | undefined;
  readonly isPaused?: (() => boolean) | undefined;
  readonly now?: (() => number) | undefined;
  readonly sleep?: ((ms: number) => Promise<void>) | undefined;
  readonly newId?: (() => string) | undefined;
  readonly log?: ((line: string) => void) | undefined;
}

interface RunEntry {
  progress: MacroRunProgress;
  readonly macro: Macro;
  readonly library: MacroLibrary | undefined;
  readonly params: MacroParams;
  readonly devices: Map<string, MacroDevice>;
  readonly opened: MacroDevice[];
  readonly controller: AbortController;
  readonly deviceKeys: readonly string[];
  readonly done: Promise<MacroRunProgress>;
  readonly resolveDone: (progress: MacroRunProgress) => void;
  readonly sequence: number;
  finished: boolean;
  outcome?: import("../../shared/macros.js").MacroRunResult | undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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

function deviceKey(choice: MacroDeviceChoice): string | undefined {
  if (choice.device === "new") return undefined;
  return `${choice.device}\u0000${choice.display ?? "main"}`;
}

/**
 * Runs saved macros from the window, schedules and agents. One run per device at a time,
 * with progress for every step, a stop button, and the last 20 finished runs kept in memory.
 */
export class MacroRuns {
  private readonly active = new Map<string, RunEntry>();
  private readonly finished: RunEntry[] = [];
  /** Devices stay busy until the run's last call ended and they are closed. */
  private readonly busy = new Map<string, string>();
  private sequence = 0;
  private readonly source: MacroSourceOrLibrary | undefined;

  constructor(private readonly deps: MacroRunsDeps) {
    this.source = deps.macros;
  }

  async start(
    input: MacroStartInput,
    actor: MacroActor,
    startedBy?: string,
    agent?: AgentSession,
  ): Promise<MacroStartResult>;
  async start(input: MacroStartInput, actor: MacroActor, agent: AgentSession): Promise<MacroStartResult>;
  async start(
    input: MacroStartInput,
    actor: MacroActor,
    startedByOrAgent?: string | AgentSession,
    maybeAgent?: AgentSession,
  ): Promise<MacroStartResult> {
    let startedBy: string | undefined;
    let agent: AgentSession | undefined;
    if (startedByOrAgent !== undefined && typeof startedByOrAgent !== "string") {
      agent = startedByOrAgent;
    } else {
      startedBy = startedByOrAgent;
      agent = maybeAgent;
    }
    if (this.deps.isPaused?.() === true) return { ok: false, error: PAUSED_MESSAGE };
    if (actor.kind === "agent" && agent === undefined) {
      return { ok: false, error: "An agent macro run needs the agent's session. Start it through the agent's tools." };
    }
    const found = resolveMacro(this.source, input.macroId);
    if (found === undefined) {
      return { ok: false, error: `No macro with id ${input.macroId}. Refresh the list and try again.` };
    }
    const snapshot = snapshotMacroTree(
      this.source === undefined
        ? undefined
        : typeof this.source === "function"
          ? this.source
          : { find: (reference) => resolveMacro(this.source, reference) },
      found,
    );
    const macro = snapshot.macro;
    const chosen = this.checkChoices(macro, input.devices);
    if (!chosen.ok) return { ok: false, error: chosen.error };
    const choices = chosen.choices;
    const params = input.params ?? {};
    const missing = missingMacroParameters(macro, params, snapshot.library);
    if (missing.length > 0) return { ok: false, error: missingMacroParametersMessage(missing) };

    const keys = choices
      .map(deviceKey)
      .filter((key): key is string => key !== undefined);
    for (const key of keys) {
      const running = this.busy.get(key);
      if (running !== undefined) {
        const choice = choices.find((item) => deviceKey(item) === key);
        return {
          ok: false,
          error: `The macro ${running} is already running on ${choice?.device ?? key}. Stop it first, or choose another device.`,
        };
      }
    }
    for (const key of keys) this.busy.set(key, macro.name);
    const riskAllowed = actor.kind === "user" ? macroTreeIsUsersOwn(macro, snapshot.library) : false;
    const runActor: MacroActor = { kind: actor.kind, name: actor.name, riskAllowed };
    const runId = this.deps.newId?.() ?? randomUUID();
    this.sequence += 1;
    const sequence = this.sequence;
    const startedByValue =
      startedBy ?? (actor.kind === "agent" ? actor.name : actor.name === "schedule" ? "schedule" : "user");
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
      library: snapshot.library,
      params,
      devices: new Map<string, MacroDevice>(),
      opened: [],
      controller: new AbortController(),
      deviceKeys: keys,
      done,
      resolveDone: (value) => resolveDone?.(value),
      sequence,
      finished: false,
    };
    this.active.set(runId, entry);
    this.emit(entry);
    void Promise.resolve().then(() => this.openAndExecute(entry, choices, runActor, agent));
    return { ok: true, runId };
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
    const seen = new Map<string, string>();
    for (const choice of choices) {
      const key = deviceKey(choice);
      if (key === undefined) continue;
      if (seen.has(key)) {
        return {
          ok: false,
          error: `The device ${choice.device} is chosen for more than one slot. Give each slot its own device.`,
        };
      }
      seen.set(key, choice.slot);
    }
    return { ok: true, choices };
  }

  private async openAndExecute(
    entry: RunEntry,
    choices: readonly MacroDeviceChoice[],
    runActor: MacroActor,
    agent: AgentSession | undefined,
  ): Promise<void> {
    try {
      for (const slot of entry.macro.devices) {
        if (entry.finished || entry.controller.signal.aborted) break;
        const choice = choices.find((item) => item.slot === slot.id);
        if (choice === undefined) throw new Error(`Choose a device for ${slot.id}.`);
        const device = await this.deps.openDevice(choice, slot, runActor, entry.controller.signal, agent);
        entry.opened.push(device);
        entry.devices.set(slot.id, device);
      }
    } catch (error) {
      await this.closeDevices(entry);
      this.releaseBusy(entry);
      if (!entry.finished) {
        this.finish(
          entry,
          entry.controller.signal.aborted
            ? { state: "stopped", error: "Stopped." }
            : { state: "failed", error: errorMessage(error) },
        );
      }
      return;
    }
    if (entry.finished || entry.controller.signal.aborted) {
      await this.closeDevices(entry);
      this.releaseBusy(entry);
      if (!entry.finished) this.finish(entry, { state: "stopped", error: "Stopped." });
      return;
    }
    try {
      await this.execute(entry);
    } catch (error) {
      await this.closeDevices(entry);
      this.releaseBusy(entry);
      if (!entry.finished) this.finish(entry, { state: "failed", error: errorMessage(error) });
    }
  }

  private async execute(entry: RunEntry): Promise<void> {
    const runner = new MacroRunner(entry.devices, {
      macros: entry.library,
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
    let patch: Partial<MacroRunProgress>;
    try {
      const result = await runner.run(entry.macro, entry.params);
      entry.outcome = result;
      if (result.completed) {
        patch = { state: "done", step: result.totalSteps, error: undefined };
      } else {
        const failed = result.failedStep;
        patch = {
          state: "failed",
          step: failed?.index ?? entry.progress.step,
          error: failed?.error ?? "The macro stopped early.",
        };
      }
    } catch (error) {
      patch =
        error instanceof MacroStepError && error.stops
          ? { state: "stopped", error: error.message }
          : { state: "failed", error: errorMessage(error) };
    }
    await this.closeDevices(entry);
    this.releaseBusy(entry);
    if (!entry.finished) this.finish(entry, patch);
  }

  private async closeDevices(entry: RunEntry): Promise<void> {
    for (const device of entry.opened) {
      if (device.close === undefined) continue;
      try {
        await device.close();
      } catch (error) {
        this.deps.log?.(`Could not close macro device ${device.name}: ${errorMessage(error)}`);
      }
    }
  }

  private releaseBusy(entry: RunEntry): void {
    for (const key of entry.deviceKeys) {
      if (this.busy.get(key) === entry.macro.name) this.busy.delete(key);
    }
  }

  private update(entry: RunEntry, patch: Partial<MacroRunProgress>): void {
    entry.progress = { ...entry.progress, ...patch };
    this.emit(entry);
  }

  private emit(entry: RunEntry): void {
    const listener = this.deps.send;
    if (listener === undefined) return;
    try {
      listener(entry.progress);
    } catch (error) {
      this.deps.log?.(`Macro progress listener failed: ${errorMessage(error)}`);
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

  /** Stops one running macro. Its progress becomes stopped at once; its devices are released after the call ends. */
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

  /** The run outcome with the failed step kind, for tools that report it. */
  outcome(runId: string): import("../../shared/macros.js").MacroRunResult | undefined {
    const entry = this.active.get(runId) ?? this.finished.find((item) => item.progress.runId === runId);
    if (entry === undefined) return undefined;
    if (entry.outcome !== undefined) return entry.outcome;
    const progress = entry.progress;
    if (progress.state === "running") return undefined;
    if (progress.state === "done") {
      return {
        macroId: progress.macroId,
        macroName: progress.macroName,
        completed: true,
        stepsRun: progress.totalSteps,
        totalSteps: progress.totalSteps,
      };
    }
    const kind = entry.macro.steps[progress.step - 1]?.kind ?? "tap";
    return {
      macroId: progress.macroId,
      macroName: progress.macroName,
      completed: false,
      stepsRun: Math.max(0, progress.step - 1),
      totalSteps: progress.totalSteps,
      failedStep: { index: progress.step, kind, error: progress.error ?? "The macro stopped." },
    };
  }

  /** Resolves when a run finishes. */
  wait(runId: string): Promise<MacroRunProgress> {
    const active = this.active.get(runId);
    if (active !== undefined) return active.done;
    const finished = this.finished.find((entry) => entry.progress.runId === runId);
    if (finished !== undefined) return Promise.resolve(finished.progress);
    return Promise.reject(new Error(`No macro run with id ${runId}.`));
  }
}
