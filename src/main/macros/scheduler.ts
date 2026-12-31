import type { Macro, MacroDeviceChoice, MacroRunProgress, MacroStartResult } from "../../shared/macros.js";
import { nextScheduleRun, type Schedule } from "../../shared/schedules.js";
import type { MacroActor } from "./device.js";
import type { ScheduleStore } from "./schedule-store.js";

/** The parts of MacroRuns a scheduled run uses. */
export interface ScheduledMacroRuns {
  start(
    input: { readonly macroId: string; readonly devices: readonly MacroDeviceChoice[] },
    actor: MacroActor,
    startedBy?: string,
  ): Promise<MacroStartResult>;
  wait(runId: string): Promise<MacroRunProgress>;
}

/**
 * Runs one schedule, starting every target even when another cannot start, and reports every failure.
 */
export async function runScheduledMacro(
  runs: ScheduledMacroRuns,
  macro: Pick<Macro, "id" | "devices">,
  schedule: Pick<Schedule, "devices" | "serials">,
): Promise<void> {
  const actor: MacroActor = { kind: "user", name: "user", riskAllowed: false };
  const attempts: { readonly label: string; readonly started: Promise<MacroStartResult> }[] = [];
  if (schedule.devices !== undefined && schedule.devices.length > 0) {
    const choices = schedule.devices.map((device) => ({
      slot: device.slot,
      device: device.device,
      ...(device.display === undefined ? {} : { display: device.display }),
    }));
    const label = choices.map((choice) => choice.device).join(", ");
    attempts.push({
      label,
      started: Promise.resolve().then(() => runs.start({ macroId: macro.id, devices: choices }, actor, "schedule")),
    });
  } else {
    for (const serial of schedule.serials) {
      const choices = macro.devices.map((slot) => ({ slot: slot.id, device: serial }));
      attempts.push({
        label: serial,
        started: Promise.resolve().then(() => runs.start({ macroId: macro.id, devices: choices }, actor, "schedule")),
      });
    }
  }
  if (attempts.length === 0) throw new Error("This schedule has no device to run on.");
  const outcomes = await Promise.all(
    attempts.map(async (attempt) => ({
      label: attempt.label,
      outcome: await attempt.started.catch(
        (error: unknown): MacroStartResult => ({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        }),
      ),
    })),
  );
  const failures: string[] = [];
  const running: { readonly label: string; readonly runId: string }[] = [];
  for (const item of outcomes) {
    if (item.outcome.ok) running.push({ label: item.label, runId: item.outcome.runId });
    else failures.push(`${item.label}: ${item.outcome.error}`);
  }
  const results = await Promise.allSettled(
    running.map(async (item) => ({ label: item.label, progress: await runs.wait(item.runId) })),
  );
  for (const result of results) {
    if (result.status === "rejected") {
      failures.push(`a scheduled run failed: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
    } else if (result.value.progress.state !== "done") {
      failures.push(
        `${result.value.label}: ${result.value.progress.error ?? result.value.progress.state}`,
      );
    }
  }
  if (failures.length > 0) throw new Error(failures.join("; "));
}

export interface SchedulerDeps {
  readonly store: ScheduleStore;
  readonly isPaused: () => boolean;
  /** Runs one schedule's macro on its devices through the hub. */
  readonly run: (schedule: Schedule) => Promise<void>;
  readonly now?: () => Date;
  readonly log?: (line: string) => void;
}

/** How often the scheduler checks for due schedules while the app runs. */
export const SCHEDULER_TICK_MS = 15_000;

/**
 * Runs macros on a schedule while Ghosthands is open. A daily schedule runs at its local
 * time each day; an interval schedule runs every N minutes. Paused agents skip scheduled
 * runs, and nothing runs after the app quits.
 */
export class MacroScheduler {
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly dueAt = new Map<string, number>();
  private ticking = false;

  constructor(private readonly deps: SchedulerDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  start(tickMs: number = SCHEDULER_TICK_MS): void {
    if (this.timer !== undefined) return;
    this.refresh();
    void this.tick();
    this.timer = setInterval(() => {
      void this.tick();
    }, tickMs);
  }

  stop(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Recomputes each schedule's next run after schedules are created, changed or deleted. */
  refresh(): void {
    this.dueAt.clear();
    this.sync(this.now());
  }

  private sync(now: Date): Schedule[] {
    const schedules = this.deps.store.list();
    const ids = new Set(schedules.map((schedule) => schedule.id));
    for (const id of this.dueAt.keys()) {
      if (!ids.has(id)) this.dueAt.delete(id);
    }
    const active: Schedule[] = [];
    for (const schedule of schedules) {
      if (!schedule.enabled) {
        this.dueAt.delete(schedule.id);
        continue;
      }
      if (!this.dueAt.has(schedule.id)) {
        this.dueAt.set(schedule.id, nextScheduleRun(schedule, now).getTime());
      }
      active.push(schedule);
    }
    return active;
  }

  /** Runs every schedule whose next time is due. */
  async tick(at: Date = this.now()): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const schedules = this.sync(at);
      const due: Schedule[] = [];
      for (const schedule of schedules) {
        const dueAt = this.dueAt.get(schedule.id);
        if (dueAt === undefined || dueAt > at.getTime()) continue;
        // Schedule from now, so a sleeping app catches up with one run, not a burst.
        this.dueAt.set(schedule.id, nextScheduleRun(schedule, at).getTime());
        due.push(schedule);
      }
      await Promise.allSettled(due.map((schedule) => this.fire(schedule)));
    } finally {
      this.ticking = false;
    }
  }

  private async fire(schedule: Schedule): Promise<void> {
    if (this.deps.isPaused()) {
      this.deps.log?.(`Skipped schedule ${schedule.id}: agents are paused.`);
      return;
    }
    try {
      await this.deps.run(schedule);
    } catch (error) {
      this.deps.log?.(`Schedule ${schedule.id} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
