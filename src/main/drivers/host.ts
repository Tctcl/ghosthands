import { randomUUID } from "node:crypto";
import {
  MAX_ACTIONS,
  ReadStepStopped,
  type Action,
  type ActResult,
  type DialogEnd,
  type DialogEvent,
  type Driver,
  type FrameSink,
  type Observation,
  type ObserveRequest,
  type Outcome,
  type Session,
  type Step,
  type StepResult,
  type StopStream,
  type StreamKind,
  type Target,
  type TargetId,
} from "./contract.js";
import type { PageDialog } from "../../shared/browsers.js";
import type { ReadBatch, ReadPage, ReadRequest, ReadResult, ReadStep } from "../../shared/extract/types.js";
import { FormLedger, countsAsSent, formHash, newFormSalt, repeatMessage } from "../core/form-ledger.js";
import { WriteLeases } from "./leases.js";

export interface HostAgent {
  /** Belongs to one connection of the agent, so a state id never outlives it. */
  readonly id: string;
  readonly name: string;
}

export interface TargetRef {
  readonly kind: string;
  readonly id: TargetId;
}

export interface PermissionQuestion {
  readonly agent: HostAgent;
  readonly target: TargetRef;
  readonly capability: "view" | "control";
  /** The website or app, when the driver knows it. */
  readonly scope?: string;
  /** Aborted when the answer isn't needed any more. */
  readonly signal: AbortSignal;
}

/** One action that is about to run. */
export interface StepContext {
  readonly agent: HostAgent;
  readonly target: TargetRef;
  readonly action: Action;
  readonly step: Step;
  readonly signal: AbortSignal;
}

/** Written before an action is sent and after it ended. One without an end is "unknown". */
export type ActionLogEntry =
  | {
      readonly phase: "sending";
      readonly id: string;
      readonly time: string;
      readonly agent: string;
      readonly kind: string;
      readonly target: TargetId;
      readonly action: string;
      /** By position: nothing checked what is there. */
      readonly unchecked?: true;
    }
  | { readonly phase: "ended"; readonly id: string; readonly time: string; readonly outcome: Outcome; readonly scrolled?: true }
  | {
      /** A batch ended early, or never began. */
      readonly phase: "stopped";
      readonly time: string;
      readonly agent: string;
      readonly kind: string;
      readonly target: TargetId;
      readonly reason: StopReason;
      /** Nothing was sent, but the view was scrolled to find the place. */
      readonly scrolled?: true;
    }
  | {
      /** The page asked something. Its answer by an agent is an action of its own, too. */
      readonly phase: "dialog";
      readonly time: string;
      readonly kind: string;
      readonly target: TargetId;
      readonly dialog: string;
      readonly type: PageDialog["kind"];
      readonly message: string;
      /** Missing while it is open. */
      readonly answer?: "ok" | "cancel";
      readonly by?: DialogEnd;
    }
  | { readonly phase: "release_failed"; readonly time: string; readonly kind: string; readonly target: TargetId };

/** What the host needs from the rest of the core. */
export interface HostRules {
  /** May ask the user and wait. "pending" when there is no answer yet: the question stays open. */
  permission(question: PermissionQuestion): Promise<boolean | "pending">;
  /** What the action would do that needs a click each time, such as paying. */
  risk(context: StepContext): string | undefined;
  /** Asks the user about exactly this action. "skipped" when nobody answered and the agent should go on without it. */
  confirm(context: StepContext, risk: string): Promise<boolean | "pending" | "skipped">;
  /** A pane shows the target, or the user chose recorded mode for this agent and target. Looking needs it too. */
  watched(agent: HostAgent, target: TargetRef): boolean;
  /** Resolves when the user can see what is about to happen. */
  draw(context: StepContext): Promise<void>;
  /** Must have written the entry when it returns. When it throws, the action doesn't run. */
  log(entry: ActionLogEntry): void;
}

export interface HostOptions {
  readonly drivers: readonly Driver[];
  readonly rules: HostRules;
  /** The pause from before a restart. */
  readonly paused?: boolean;
  /** The user's own limits by kind. They can only lower the driver's. */
  readonly maxTargets?: Readonly<Record<string, number>>;
  /** A lease nobody uses ends after this time. */
  readonly quietMs?: number;
  /** How long a driver may take to stop before the host stops waiting for it. */
  readonly stopMs?: number;
  readonly now?: () => number;
  /** A target was opened, or opened again after its connection was lost. */
  readonly onSession?: (target: TargetRef) => void;
  readonly onDialog?: (target: TargetRef, event: DialogEvent) => void;
  /** Told once an action really ran, after its final outcome is known. */
  readonly onStepDone?: (context: StepContext, result: StepResult) => void;
}

/**
 * Why a batch ended early:
 * - stale: an element or state id wasn't valid any more.
 * - paused: the user paused agents or uses the target themselves.
 * - permission: the user, or another agent's write lease, doesn't allow it.
 * - repeat: the same form with the same content was just sent.
 * - watcher: nobody could see it, or it couldn't be shown or written down.
 * - limit: too many actions, or everything is busy.
 * - driver: the driver couldn't go on, for example because the page changed or the connection broke.
 */
export type StopReason = "stale" | "paused" | "permission" | "repeat" | "watcher" | "limit" | "driver";

export interface Stop {
  readonly outcome: Exclude<Outcome, "done">;
  readonly reason: StopReason;
  readonly message: string;
  /** The user said no or nobody answered, so a macro must stop instead of trying another way. */
  readonly declined?: true;
}

export type ObserveResult = { readonly ok: true; readonly observation: Observation } | ({ readonly ok: false } & Stop);
export type ScopeResult = { readonly ok: true; readonly scope?: string } | ({ readonly ok: false } & Stop);

export type HostReadResult =
  | { readonly ok: true; readonly pages: readonly ReadPage[]; readonly stopped?: { readonly reason: StopReason; readonly message: string } }
  | ({ readonly ok: false } & Stop);

export interface HostActResult extends Omit<ActResult, "stopped"> {
  /** Missing when every action is "done". */
  readonly stopped?: { readonly reason: StopReason; readonly message: string; readonly declined?: true };
  /** How many actions at the end were not tried. */
  readonly notRun: number;
}

export type PoolResult =
  | { readonly ok: true; readonly target: Target }
  /** `ahead` is set when all are busy: how many agents get one first. */
  | ({ readonly ok: false; readonly ahead?: number } & Stop);

interface Open {
  readonly target: TargetRef;
  readonly session: Session;
  /** The batch the driver still works on, also when the host stopped waiting for it. */
  running: Batch | undefined;
}

interface Batch {
  readonly agent: HostAgent;
  readonly abort: AbortController;
  /** Settles when the driver is really done with it. */
  work: Promise<unknown>;
}

interface KnownState {
  readonly open: Open;
  readonly agentId: string;
  readonly driverStateId: string;
}

const PAUSED: Stop = { outcome: "held", reason: "paused", message: "The user paused agents in Ghosthands. Wait until they resume." };
const TAKEN: Stop = { outcome: "held", reason: "paused", message: "The user is using this themselves. Wait until they hand it back." };
const UNWATCHED: Stop = {
  outcome: "held",
  reason: "watcher",
  message: "Nobody can see this target in Ghosthands, so nothing was sent. Ask the user to open it.",
};
const NOT_YOURS: Stop = {
  outcome: "refused",
  reason: "permission",
  message: "Another agent controls this target. You can still look at it.",
};
const PENDING: Stop = {
  outcome: "held",
  reason: "permission",
  message: "The user hasn't answered the question in Ghosthands yet, so nothing was sent. Wait a moment, then make the same call again.",
};
const LOOK_FIRST: Stop = {
  outcome: "refused",
  reason: "stale",
  message: "This state id isn't valid here, so nothing was sent. Observe the target again and use the new one.",
};
const UNKNOWN: StepResult = {
  outcome: "unknown",
  message: "It may or may not have happened. Observe the target before you do anything else.",
};
/** Older ones are forgotten, so an agent that only looks doesn't fill the memory. */
const KEPT_STATES = 32;
/** What is kept of the texts around an element. */
const MAX_AROUND = 20;
const MAX_AROUND_LENGTH = 120;

const keyOf = (target: TargetRef): string => `${target.kind}\u0000${target.id}`;
const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

class Aborted extends Error {}

/** Settles with the work, or rejects as soon as the signal is aborted. */
function unlessAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = (): void => reject(new Aborted("Stopped."));
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

/** What the log says about an action. Typed text by its length only, addresses without their query. */
export function describeAction(action: Action, step?: Step): string {
  const on = step?.element === undefined ? "" : ` ${step.element.role} "${step.element.name}"`;
  const which = (element: number | string): string => (typeof element === "number" ? `${element}${on}` : on === "" ? JSON.stringify(element.slice(0, 80)) : on.slice(1));
  switch (action.do) {
    case "click":
      return `click ${which(action.element)}`;
    case "fill":
      return `fill ${which(action.element)}, ${action.text.length} characters`;
    case "select":
      return `select in ${which(action.element)}, ${action.option.length} characters`;
    case "upload":
      return `upload ${action.files.length} ${action.files.length === 1 ? "file" : "files"} with ${action.element}${on}`;
    case "scroll":
      return `scroll${action.element === undefined ? "" : ` ${action.element}${on}`} by ${action.by.x}, ${action.by.y}`;
    case "press":
      return [...action.key].length > 1 ? `press ${action.key}` : "press a character key";
    case "goto":
      return `goto ${action.address.replace(/[?#].*$/s, "").replace(/\/\/[^/@]*@/, "//")}`;
    case "back":
      return "back";
    case "wait_for":
      return `wait for ${action.text.length} characters of text`;
    case "answer": {
      const asked = step?.dialog === undefined ? "" : ` ${step.dialog.kind} "${step.dialog.message}"`;
      return `answer ${action.dialog}${asked} with ${action.accept ? "OK" : "Cancel"}${action.text === undefined ? "" : `, ${action.text.length} characters`}`;
    }
    case "tab":
      return `switch to tab ${action.tab}`;
    case "close_tab":
      return `close tab ${action.tab}`;
    case "click_at":
      return `click at ${action.at.x}, ${action.at.y}`;
    case "drag_at":
      return `drag from ${action.from.x}, ${action.from.y} to ${action.to.x}, ${action.to.y}`;
  }
}

/**
 * Stands between agents and drivers, and owns what a driver must not decide: whose state id this is, who may write,
 * whether an action may run right now, and what is written down about it.
 */
export class DriverHost {
  private readonly drivers: ReadonlyMap<string, Driver>;
  private readonly rules: HostRules;
  private readonly leases: WriteLeases;
  private readonly now: () => number;
  private readonly stopMs: number;
  private readonly open = new Map<string, Promise<Open>>();
  /** The sessions that are ready, for everything that can't wait. */
  private readonly ready = new Map<string, Open>();
  /** By the id the agent got. Random and only in memory, so none survives a restart. */
  private readonly states = new Map<string, KnownState>();
  private readonly formSalt = newFormSalt();
  /** One ledger per target, dropped when the target closes. */
  private readonly formLedgers = new Map<string, FormLedger>();
  private readonly pausedAgents = new Set<string>();
  private readonly gone = new Set<string>();
  /** Who took the target over, if anyone may still use it. Missing value blocks everybody. */
  private readonly taken = new Map<string, string | undefined>();
  /** Aborted on every global pause, then replaced. */
  private reading = new AbortController();
  private paused: boolean;

  constructor(private readonly options: HostOptions) {
    this.drivers = new Map(options.drivers.map((driver) => [driver.kind, driver]));
    this.rules = options.rules;
    this.now = options.now ?? Date.now;
    this.leases = new WriteLeases(options.quietMs ?? 120_000, this.now);
    this.stopMs = options.stopMs ?? 2_000;
    this.paused = options.paused ?? false;
  }

  /** The website or app a target is on now, when its session knows without a full look. Same permission checks as observing. */
  async scope(agent: HostAgent, target: TargetRef, external?: AbortSignal): Promise<ScopeResult> {
    const blocked = this.blocked(agent, target);
    if (blocked !== undefined) return { ok: false, ...blocked };
    const linked = this.linked(external);
    const { signal } = linked;
    try {
      const no = await this.notAllowed(agent, target, "view", undefined, signal);
      if (no !== undefined) return { ok: false, ...no };
      const open = await unlessAborted(this.session(target), signal);
      const scope = open.session.scope?.();
      if (scope !== undefined) {
        const refused = await this.notAllowed(agent, target, "view", scope, signal);
        if (refused !== undefined) return { ok: false, ...refused };
      }
      const held = this.blocked(agent, target);
      if (held !== undefined) return { ok: false, ...held };
      return scope === undefined ? { ok: true } : { ok: true, scope };
    } catch (error) {
      if (error instanceof Aborted || signal.aborted) return { ok: false, ...PAUSED };
      return { ok: false, ...(this.blocked(agent, target) ?? { outcome: "failed", reason: "driver", message: errorText(error) }) };
    } finally {
      linked.dispose();
    }
  }

  /** Opens the target when needed, and looks at it. Any number of agents can look. */
  async observe(agent: HostAgent, target: TargetRef, request: ObserveRequest = {}, external?: AbortSignal): Promise<ObserveResult> {
    const blocked = this.blocked(agent, target);
    if (blocked !== undefined) return { ok: false, ...blocked };
    const linked = this.linked(external);
    const { signal } = linked;
    try {
      const no = await this.notAllowed(agent, target, "view", undefined, signal);
      if (no !== undefined) return { ok: false, ...no };
      const open = await unlessAborted(this.session(target), signal);
      const { since, ...rest } = request;
      const known = since === undefined ? undefined : this.stateOf(agent, open, since);
      if (since !== undefined && known === undefined) return { ok: false, ...LOOK_FIRST };
      const wanted = known === undefined ? rest : { ...rest, since: known.driverStateId };
      const seen = await unlessAborted(open.session.observe(wanted, signal), signal);
      const observation = await this.handOver(agent, open, seen, signal);
      return "reason" in observation ? { ok: false, ...observation } : { ok: true, observation };
    } catch (error) {
      if (error instanceof Aborted || signal.aborted) return { ok: false, ...PAUSED };
      return { ok: false, ...(this.blocked(agent, target) ?? { outcome: "failed", reason: "driver", message: errorText(error) }) };
    } finally {
      linked.dispose();
    }
  }

  /**
   * Reads up to 10 pages in the target's tab, one after the other, or the page in front. Permission is asked
   * per website, every page is drawn and written down, and pause stops the rest. A failed page carries its reason.
   */
  async read(agent: HostAgent, target: TargetRef, request: ReadRequest = {}): Promise<HostReadResult> {
    const blocked = this.blocked(agent, target);
    if (blocked !== undefined) return { ok: false, ...blocked };
    if (request.addresses !== undefined && request.addresses.length > 10) {
      return { ok: false, outcome: "refused", reason: "limit", message: "Read up to 10 addresses at once." };
    }
    const signal = this.reading.signal;
    try {
      const no = await this.notAllowed(agent, target, "view", undefined, signal);
      if (no !== undefined) return { ok: false, ...no };
      const open = await unlessAborted(this.session(target), signal);
      const wrong = open.session.read === undefined ? { outcome: "refused" as const, reason: "driver" as const, message: "This target can't read pages. Use a browser with the extension, or a browser Ghosthands started." } : undefined;
      if (wrong !== undefined) return { ok: false, ...wrong };
      const key = keyOf(target);
      if (!this.leases.take(key, agent.id)) return { ok: false, ...NOT_YOURS };
      if (open.running !== undefined) {
        return { ok: false, outcome: "refused", reason: "driver", message: "The last actions on this target haven't ended yet. Wait a moment, then read it." };
      }
      const batch: Batch = { agent, abort: new AbortController(), work: Promise.resolve() };
      open.running = batch;
      this.leases.setBusy(key, agent.id, true);
      try {
        return await this.runRead(open, batch, request);
      } finally {
        this.leases.setBusy(key, agent.id, false);
        if (request.addresses !== undefined && request.addresses.length > 0) this.forgetStates(open);
      }
    } catch (error) {
      if (error instanceof Aborted || signal.aborted) return { ok: false, ...(this.blocked(agent, target) ?? PAUSED) };
      return { ok: false, ...(this.blocked(agent, target) ?? { outcome: "failed", reason: "driver", message: errorText(error) }) };
    }
  }

  /** Runs up to 20 actions. Taking the write lease is part of it. */
  async act(agent: HostAgent, target: TargetRef, stateId: string, actions: readonly Action[], external?: AbortSignal): Promise<HostActResult> {
    const no = ({ outcome, reason, message, declined }: Stop): HostActResult => {
      this.logStop(agent, target, reason);
      return {
        steps: [{ outcome, message }],
        notRun: Math.max(0, actions.length - 1),
        stopped: { reason, message, ...(declined === true ? { declined: true as const } : {}) },
      };
    };
    if (external?.aborted) return no(PAUSED);
    const open = this.ready.get(keyOf(target));
    const state = open === undefined ? undefined : this.stateOf(agent, open, stateId);
    if (open === undefined || state === undefined) return no(LOOK_FIRST);
    const wrong = this.wrongActions(target, actions);
    if (wrong !== undefined) return no(wrong);
    const blocked = this.blocked(agent, target);
    if (blocked !== undefined) return no(blocked);
    if (!this.leases.take(keyOf(target), agent.id)) return no(NOT_YOURS);
    if (open.running !== undefined) {
      return no({ outcome: "refused", reason: "driver", message: "The last actions on this target haven't ended yet. Wait a moment, then observe it." });
    }

    const batch: Batch = { agent, abort: new AbortController(), work: Promise.resolve() };
    const abort = (): void => batch.abort.abort();
    if (external !== undefined) {
      external.addEventListener("abort", abort, { once: true });
      if (external.aborted) abort();
    }
    open.running = batch;
    this.leases.setBusy(keyOf(target), agent.id, true);
    try {
      return await this.run(open, batch, state.driverStateId, actions);
    } finally {
      external?.removeEventListener("abort", abort);
      this.leases.setBusy(keyOf(target), agent.id, false);
    }
  }

  /** Any free target of a kind, with its write lease. When all are busy the agent hears so at once. */
  async pool(
    agent: HostAgent,
    kind: string,
    usable: (target: Target) => boolean = () => true,
    /** Told which one it is, before the user is asked and before it opens. */
    chosen: (target: Target) => void = () => undefined,
  ): Promise<PoolResult> {
    const driver = this.drivers.get(kind);
    if (driver === undefined) return { ok: false, outcome: "refused", reason: "driver", message: `There is no driver for ${kind}.` };
    const held = this.heldFor(agent);
    if (held !== undefined) return { ok: false, ...held };
    const signal = this.reading.signal;
    let mine: string | undefined;
    try {
      const targets = await unlessAborted(driver.discover(), signal);
      // From here to the lease nothing waits, so two agents can't get the same target.
      const ahead = this.leases.queue(kind, agent.id);
      const ref = (target: Target): TargetRef => ({ kind, id: target.id });
      const free = targets.filter((target) => {
        const key = keyOf(ref(target));
        return usable(target) && !this.taken.has(key) && this.leases.holder(key) === undefined;
      });
      const opened = free.filter((target) => this.open.has(keyOf(ref(target))));
      const others = free.filter((target) => !opened.includes(target)).slice(0, this.roomFor(driver));
      const target = [...opened, ...others][ahead];
      if (target === undefined) {
        const message = `All are busy, with ${ahead} ${ahead === 1 ? "agent" : "agents"} ahead of you. Ask again in a moment to keep your place.`;
        return { ok: false, outcome: "held", reason: "limit", message, ahead };
      }
      mine = keyOf(ref(target));
      this.leases.take(mine, agent.id);
      this.leases.leaveLine(kind, agent.id);
      chosen(target);
      const no = await this.notAllowed(agent, ref(target), "control", undefined, signal);
      if (no !== undefined) {
        if (this.leases.holder(mine) === agent.id) this.leases.end(mine);
        return { ok: false, ...no };
      }
      await unlessAborted(this.session(ref(target)), signal);
      // The user may have stopped this agent or taken the target while it waited.
      const meanwhile = this.heldFor(agent) ?? (this.taken.has(mine) && this.taken.get(mine) !== agent.id ? TAKEN : undefined);
      if (meanwhile !== undefined) {
        if (this.leases.holder(mine) === agent.id) this.leases.end(mine);
        return { ok: false, ...meanwhile };
      }
      if (!this.leases.take(mine, agent.id)) return { ok: false, ...NOT_YOURS };
      return { ok: true, target };
    } catch (error) {
      if (mine !== undefined && this.leases.holder(mine) === agent.id) this.leases.end(mine);
      if (error instanceof Aborted) return { ok: false, ...PAUSED };
      return { ok: false, outcome: "failed", reason: "driver", message: errorText(error) };
    }
  }

  /** For the user's own window, not for agents. Never opens anything. Undefined when the target isn't open. */
  stream(target: TargetRef, kind: StreamKind, sink: FrameSink): StopStream | undefined {
    return this.ready.get(keyOf(target))?.session.stream?.(kind, sink);
  }

  /** The agent that may write to the target right now. */
  writer(target: TargetRef): string | undefined {
    return this.leases.holder(keyOf(target));
  }

  /** Stops one agent, or all of them, and lifts whatever they hold down. */
  async pause(agentId?: string): Promise<void> {
    if (agentId === undefined) {
      this.paused = true;
      this.reading.abort();
      this.reading = new AbortController();
    } else {
      this.pausedAgents.add(agentId);
    }
    const stopped = this.stopWriting((_key, holder) => agentId === undefined || holder === agentId, "paused");
    // A paused agent must not keep others waiting behind it.
    if (agentId !== undefined) this.leases.forget(agentId);
    await stopped;
  }

  resume(agentId?: string): void {
    if (agentId === undefined) this.paused = false;
    else this.pausedAgents.delete(agentId);
  }

  /**
   * The user uses the target themselves, or a user's macro does. Resolves when no agent does anything there any more.
   * `holder` may still use the target, as for the user's own macro. An open dialog stays, so the user can answer it.
   */
  async takeOver(target: TargetRef, holder?: string): Promise<void> {
    const key = keyOf(target);
    this.taken.set(key, holder);
    const open = this.ready.get(key);
    if (open === undefined) return;
    const work = open.running?.work;
    await this.stopWriting((other) => other === key);
    if (work !== undefined) await this.atMost(work).catch(() => undefined);
  }

  /** Nobody knows what the user changed, so agents have to look again. */
  handBack(target: TargetRef): void {
    const key = keyOf(target);
    if (!this.taken.has(key)) return;
    const holder = this.taken.get(key);
    this.taken.delete(key);
    if (holder !== undefined && this.leases.holder(key) === holder) this.leases.end(key);
    const open = this.ready.get(key);
    if (open !== undefined) this.forgetStates(open);
  }

  /** The agent disconnected. Its state ids are gone with it. */
  async agentLeft(agentId: string): Promise<void> {
    this.gone.add(agentId);
    for (const [id, state] of this.states) if (state.agentId === agentId) this.states.delete(id);
    const stopped = this.stopWriting((_key, holder) => holder === agentId, "left");
    this.leases.forget(agentId);
    this.pausedAgents.delete(agentId);
    await stopped;
  }

  /** Ends the session. A target that was attached to keeps running. */
  async close(target: TargetRef): Promise<void> {
    const key = keyOf(target);
    this.formLedgers.delete(key);
    const opening = this.open.get(key);
    if (opening === undefined) return;
    await this.stopWriting((other) => other === key, "left");
    const open = await opening.catch(() => undefined);
    if (open === undefined) return;
    this.drop(open);
    await open.session.close();
  }

  async closeAll(): Promise<void> {
    this.reading.abort();
    this.reading = new AbortController();
    const targets = [...this.open.keys()].map((key): TargetRef => {
      const [kind = "", id = ""] = key.split("\u0000");
      return { kind, id };
    });
    await Promise.allSettled(targets.map((target) => this.close(target)));
  }

  /** One action step through all checks, draw and the sending log. Shared by act and read. */
  private async beginAction(
    agent: HostAgent,
    target: TargetRef,
    action: Action,
    step: Step,
    signal: AbortSignal,
    hash: string | undefined,
    actionText?: string,
  ): Promise<{ readonly ok: true; readonly id: string } | { readonly ok: false; readonly stop: Stop }> {
    const context: StepContext = { agent, target, action, step, signal };
    let stop: Stop | undefined;
    try {
      stop = await this.check(context, hash);
    } catch (error) {
      stop = error instanceof Aborted
        ? (this.blocked(agent, target) ?? PAUSED)
        : { outcome: "failed", reason: "watcher", message: errorText(error) };
    }
    if (stop !== undefined) return { ok: false, stop };
    try {
      const id = randomUUID();
      this.rules.log({
        phase: "sending",
        id,
        time: this.time(),
        agent: agent.name,
        kind: target.kind,
        target: target.id,
        action: actionText ?? describeAction(action, step),
        ...(action.do === "click_at" || action.do === "drag_at" ? { unchecked: true as const } : {}),
      });
      return { ok: true, id };
    } catch {
      return { ok: false, stop: { outcome: "failed", reason: "watcher", message: "Ghosthands couldn't write down the action, so it was not sent." } };
    }
  }

  private async runRead(open: Open, batch: Batch, request: ReadRequest): Promise<HostReadResult> {
    const { signal } = batch.abort;
    const { agent } = batch;
    const { target } = open;
    const readingCurrent = request.addresses === undefined || request.addresses.length === 0;
    const what = request.what ?? "text";
    const sent = new Map<number, { readonly id: string; readonly scope?: string }>();
    const collected: ReadPage[] = [];
    const recorded = new Set<number>();
    let stop: Stop | undefined;
    let stopBeforeOpen = false;
    let pending = false;
    const isPending = (value: Stop): boolean => value.outcome === "held" && value.reason === "permission" && value.message === PENDING.message;
    const logAddress = (address: string): string => address.replace(/[?#].*$/s, "").replace(/\/\/[^/@]*@/, "//");
    const minimalPage = (scope: string | undefined, message: string, waiting: boolean): ReadPage => ({
      ...(scope === undefined ? {} : { site: scope }),
      readAt: this.time(),
      what,
      error: message,
      ...(waiting ? { waiting: true } : {}),
    });
    const throwStop = (stopValue: Stop, page: ReadPage | undefined, beforeOpen: boolean): never => {
      stop = stopValue;
      if (isPending(stopValue)) pending = true;
      if (beforeOpen) stopBeforeOpen = true;
      throw new ReadStepStopped(stopValue.message, stopValue.reason, stopValue.outcome, page);
    };
    const onStep = async (step: ReadStep): Promise<void> => {
      if (signal.aborted) throwStop(this.blocked(agent, target) ?? PAUSED, undefined, false);
      const blocked = this.blocked(agent, target);
      if (blocked !== undefined) throwStop(blocked, undefined, false);
      if (readingCurrent) {
        const no = await this.notAllowed(agent, target, "view", step.scope, signal).catch((error: unknown): Stop => {
          if (error instanceof Aborted) return this.blocked(agent, target) ?? PAUSED;
          throw error;
        });
        if (no !== undefined) {
          const waiting = isPending(no);
          throwStop(no, minimalPage(step.scope, no.message, waiting), true);
        }
        const after = this.blocked(agent, target);
        if (after !== undefined) throwStop(after, undefined, false);
        const action = { do: "goto", address: step.address } as const satisfies Action;
        const context: StepContext = {
          agent,
          target,
          action,
          step: { index: step.index, ...(step.scope === undefined ? {} : { scope: step.scope }) },
          signal,
        };
        try {
          await unlessAborted(this.rules.draw(context), signal);
        } catch (error) {
          if (error instanceof Aborted) throwStop(this.blocked(agent, target) ?? PAUSED, undefined, false);
          throwStop({ outcome: "failed", reason: "watcher", message: errorText(error) }, undefined, true);
        }
        const afterDraw = this.blocked(agent, target);
        if (afterDraw !== undefined) throwStop(afterDraw, undefined, false);
        try {
          const id = randomUUID();
          this.rules.log({
            phase: "sending",
            id,
            time: this.time(),
            agent: agent.name,
            kind: target.kind,
            target: target.id,
            action: `read ${logAddress(step.address)}`,
          });
          sent.set(step.index, { id, ...(step.scope === undefined ? {} : { scope: step.scope }) });
        } catch {
          throwStop({ outcome: "failed", reason: "watcher", message: "Ghosthands couldn't write down the read, so it was not done." }, undefined, true);
        }
        return;
      }
      const viewNo = await this.notAllowed(agent, target, "view", step.scope, signal).catch((error: unknown): Stop => {
        if (error instanceof Aborted) return this.blocked(agent, target) ?? PAUSED;
        throw error;
      });
      if (viewNo !== undefined) {
        const waiting = isPending(viewNo);
        throwStop(viewNo, minimalPage(step.scope, viewNo.message, waiting), true);
      }
      const action = { do: "goto", address: step.address } as const satisfies Action;
      const started = await this.beginAction(
        agent,
        target,
        action,
        { index: step.index, ...(step.scope === undefined ? {} : { scope: step.scope }) },
        signal,
        undefined,
        `read ${logAddress(step.address)}`,
      );
      if (!started.ok) {
        const waiting = isPending(started.stop);
        throwStop(started.stop, minimalPage(step.scope, started.stop.message, waiting), true);
      } else {
        sent.set(step.index, { id: started.id, ...(step.scope === undefined ? {} : { scope: step.scope }) });
      }
    };
    const acceptPage = async (index: number, page: ReadPage): Promise<{ readonly page: ReadPage; readonly stop?: string }> => {
      let finalPage = page;
      if (finalPage.site !== undefined && finalPage.error === undefined) {
        const scope = sent.get(index)?.scope;
        if (scope !== finalPage.site) {
          const no = await this.notAllowed(agent, target, "view", finalPage.site, signal).catch((error: unknown): Stop => {
            if (error instanceof Aborted) return this.blocked(agent, target) ?? PAUSED;
            throw error;
          });
          if (no !== undefined) {
            const waiting = isPending(no);
            const replacement: ReadPage = {
              site: finalPage.site,
              readAt: finalPage.readAt,
              ...(finalPage.what === undefined ? {} : { what: finalPage.what }),
              error: waiting ? PENDING.message : `You can't see ${finalPage.site}: ${no.message}`,
              ...(waiting ? { waiting: true } : {}),
            };
            stop = no;
            if (waiting) pending = true;
            collected[index] = replacement;
            recorded.add(index);
            return { page: replacement, stop: waiting ? PENDING.message : no.message };
          }
        }
      }
      collected[index] = finalPage;
      recorded.add(index);
      return { page: finalPage };
    };
    const input: ReadBatch = {
      ...(request.addresses === undefined ? {} : { addresses: request.addresses }),
      ...(request.what === undefined ? {} : { what: request.what }),
      ...(request.find === undefined ? {} : { find: request.find }),
      onStep,
      onResult: async (index, page) => {
        const decision = await acceptPage(index, page);
        return { page: decision.page, ...(decision.stop === undefined ? {} : { stop: decision.stop }) };
      },
    };
    const session = open.session;
    const read = session.read;
    if (read === undefined) return { ok: false, outcome: "refused", reason: "driver", message: "This target can't read pages." };
    const working = Promise.resolve()
      .then(() => read.call(session, input, signal))
      .finally(() => {
        if (open.running === batch) open.running = undefined;
      });
    batch.work = working;
    let result: ReadResult | undefined;
    try {
      result = await this.withPatience(working, signal);
    } catch (error) {
      result = undefined;
      if (!(error instanceof Aborted) && !signal.aborted) stop ??= { outcome: "failed", reason: "driver", message: errorText(error) };
    }
    if (signal.aborted) {
      for (const { id } of sent.values()) {
        try {
          this.rules.log({ phase: "ended", id, time: this.time(), outcome: "held" });
        } catch {
          // The read already stopped.
        }
      }
      return { ok: false, ...(this.blocked(agent, target) ?? PAUSED) };
    }
    if (result === undefined) {
      for (const { id } of sent.values()) {
        try {
          this.rules.log({ phase: "ended", id, time: this.time(), outcome: "failed" });
        } catch {
          // Nothing more to write.
        }
      }
      return { ok: false, ...(stop ?? { outcome: "failed", reason: "driver", message: "The page couldn't be read." }) };
    }
    if (stop === undefined && result.pages.length > 0) {
      for (let index = 0; index < result.pages.length; index += 1) {
        if (recorded.has(index)) continue;
        const page = result.pages[index];
        if (page === undefined) continue;
        const decision = await acceptPage(index, page);
        if (decision.stop !== undefined) break;
      }
    }
    for (const [index, entry] of sent) {
      const page = collected[index];
      try {
        const outcome = page === undefined ? "failed" : page.waiting === true ? "held" : page.error === undefined ? "done" : "failed";
        this.rules.log({ phase: "ended", id: entry.id, time: this.time(), outcome });
      } catch {
        // The read already ran; the log keeps the sending line.
      }
    }
    const pages = collected.filter((page): page is ReadPage => page !== undefined);
    if (stop !== undefined) {
      if (!pending && (stop.reason === "paused" || stop.reason === "watcher" || (stop.outcome === "held" && stop.reason !== "permission"))) {
        this.logStop(agent, target, stop.reason);
        return { ok: false, ...stop };
      }
      if (!pending && stopBeforeOpen && !pages.some((page) => page.error === undefined && page.waiting !== true)) {
        this.logStop(agent, target, stop.reason);
        return { ok: false, ...stop };
      }
      this.logStop(agent, target, stop.reason);
      return { ok: true, pages, stopped: { reason: stop.reason, message: stop.message } };
    }
    if (result.stopped !== undefined) {
      this.logStop(agent, target, "driver");
      return { ok: true, pages, stopped: { reason: "driver", message: result.stopped } };
    }
    return { ok: true, pages };
  }

  private async run(open: Open, batch: Batch, stateId: string, actions: readonly Action[]): Promise<HostActResult> {
    const { signal } = batch.abort;
    const { agent } = batch;
    const { target } = open;
    const logIds: string[] = [];
    const contexts = new Map<number, StepContext>();
    const formHashes = new Map<number, { readonly hash: string; readonly method: string }>();
    const remembered = new Set<number>();
    const remember = (index: number, result: StepResult): void => {
      if (remembered.has(index)) return;
      const entry = formHashes.get(index);
      if (entry === undefined || result.outcome !== "done" || result.formSent === undefined) return;
      if (!countsAsSent(entry.method, result.formSent)) return;
      remembered.add(index);
      this.formLedger(target).remember(entry.hash, this.now());
    };
    let refusal: (Stop & { readonly index: number }) | undefined;
    let checking = false;
    let over = false;

    const onStep = async (raw: Step): Promise<void> => {
      const step: Step =
        raw.around === undefined
          ? raw
          : { ...raw, around: raw.around.slice(0, MAX_AROUND).map((text) => text.slice(0, MAX_AROUND_LENGTH)) };
      const action = actions[step.index];
      if (over || checking || refusal !== undefined || action === undefined || step.index !== logIds.length) {
        throw new Error("This action must not run.");
      }
      const hash = step.form === undefined ? undefined : formHash(this.formSalt, step.form);
      checking = true;
      const started = await this.beginAction(agent, target, action, step, signal, hash);
      checking = false;
      if (started.ok && !over) {
        logIds.push(started.id);
        contexts.set(step.index, { agent, target, action, step, signal });
        if (hash !== undefined && step.form !== undefined) formHashes.set(step.index, { hash, method: step.form.method });
        return;
      }
      refusal = started.ok
        ? { index: step.index, ...PAUSED }
        : { index: step.index, ...started.stop };
      throw new Error(refusal.message);
    };

    const working = Promise.resolve()
      .then(() => open.session.act({ stateId, actions, onStep, onResult: remember }, signal))
      .finally(() => {
        if (open.running === batch) open.running = undefined;
      });
    batch.work = working;
    let answer: ActResult | undefined;
    let problem: string | undefined;
    try {
      answer = await this.withPatience(working, signal);
    } catch (error) {
      problem = errorText(error);
    }
    over = true;

    // What was let through is known here, so the driver's answer is only believed where it fits.
    const sent = logIds.length;
    const told = answer?.steps ?? [];
    const steps: StepResult[] = [];
    for (let index = 0; index < sent; index += 1) {
      // Without an answer, a driver that asked for the next action had finished this one.
      const guess: StepResult = answer === undefined && (index < sent - 1 || refusal !== undefined) ? { outcome: "done" } : UNKNOWN;
      const step = told[index] ?? guess;
      steps.push(step.outcome === "unknown" ? { ...UNKNOWN } : step);
    }
    if (steps.every((step) => step.outcome === "done") && sent < actions.length) {
      const next = told[sent];
      if (refusal !== undefined) steps.push({ outcome: refusal.outcome, message: refusal.message });
      else if (signal.aborted) steps.push({ outcome: "held", message: (this.blocked(agent, target) ?? PAUSED).message });
      else if (next !== undefined) steps.push(next.outcome === "done" ? { ...UNKNOWN } : next);
      else if (answer === undefined) steps.push({ outcome: "failed", message: problem ?? "The driver stopped." });
    }
    logIds.forEach((id, index) => {
      const outcome = steps[index]?.outcome ?? "unknown";
      try {
        this.rules.log({ phase: "ended", id, time: this.time(), outcome, ...(told[index]?.scrolled === true ? { scrolled: true as const } : {}) });
      } catch {
        // The action already ran and the agent must hear so. In the log it stays without an end, which means unknown.
      }
    });
    steps.forEach((result, index) => remember(index, result));
    steps.forEach((result, index) => {
      if (result.outcome !== "done") return;
      const context = contexts.get(index);
      if (context === undefined) return;
      try {
        this.options.onStepDone?.(context, result);
      } catch {
        // Remembering a step must never change what the agent hears.
      }
    });

    const bad = steps.find((step) => step.outcome !== "done");
    let stopped: HostActResult["stopped"];
    if (bad !== undefined || steps.length < actions.length) {
      let reason: StopReason = "driver";
      if (bad?.outcome === "stale") reason = "stale";
      else if (refusal !== undefined) reason = refusal.reason;
      else if (signal.aborted) reason = (this.blocked(agent, target) ?? PAUSED).reason;
      stopped = {
        reason,
        message: bad?.message ?? answer?.stopped ?? "The driver ended the batch early.",
        ...(refusal?.declined === true ? { declined: true as const } : {}),
      };
      this.logStop(agent, target, reason, told[sent]?.scrolled);
    }

    const uncertain = steps.some((step) => step.outcome === "unknown");
    if (uncertain) this.forgetStates(open);
    if (signal.aborted || uncertain || steps.some((step) => step.outcome === "failed")) await this.release(open);

    // After an unknown action, or a pause, the agent has to look for itself.
    let observation: Observation | undefined;
    if (answer?.observation !== undefined && !uncertain && !signal.aborted) {
      const handed = await this.handOver(agent, open, answer.observation, signal).catch(() => undefined);
      if (handed !== undefined && !("reason" in handed)) observation = handed;
    }
    return {
      steps,
      notRun: actions.length - steps.length,
      ...(observation === undefined ? {} : { observation }),
      ...(stopped === undefined ? {} : { stopped }),
    };
  }

  /** Everything that must hold for this one action, right before it runs. Undefined when it may. */
  private async check(context: StepContext, hash: string | undefined): Promise<Stop | undefined> {
    const { agent, action, target, step, signal } = context;
    const blocked = (): Stop | undefined => {
      if (signal.aborted) return this.blocked(agent, target) ?? PAUSED;
      return this.blocked(agent, target) ?? (this.leases.holder(keyOf(target)) === agent.id ? undefined : NOT_YOURS);
    };
    const before = blocked();
    if (before !== undefined) return before;
    const again = (action.do === "click" || action.do === "press") && action.again === true;
    if (hash !== undefined && !again) {
      const age = this.formLedgers.get(keyOf(target))?.age(hash, this.now());
      if (age !== undefined) return { outcome: "refused", reason: "repeat", message: repeatMessage(age) };
    }
    const no = await this.notAllowed(agent, target, "control", step.scope, signal);
    if (no !== undefined) return no;
    const risk = this.rules.risk(context);
    if (risk !== undefined) {
      const answer = await unlessAborted(this.rules.confirm(context, risk), signal);
      if (answer === "pending") return PENDING;
      if (answer === "skipped") {
        return { outcome: "refused", reason: "permission", message: `Nobody answered, so this was skipped: ${risk}. Don't look for another way to do it. Go on with the rest and say at the end what is missing.`, declined: true };
      }
      if (!answer) return { outcome: "refused", reason: "permission", message: `The user did not allow this: ${risk}.`, declined: true };
    }
    const meanwhile = blocked();
    if (meanwhile !== undefined) return meanwhile;
    await unlessAborted(this.rules.draw(context), signal);
    return blocked();
  }

  /** Joins the global reading signal with a caller's own signal, so either one stops the work. */
  private linked(external: AbortSignal | undefined): { readonly signal: AbortSignal; readonly dispose: () => void } {
    const reading = this.reading.signal;
    if (external === undefined) return { signal: reading, dispose: () => undefined };
    const controller = new AbortController();
    const abort = (): void => controller.abort();
    if (reading.aborted || external.aborted) controller.abort();
    else {
      reading.addEventListener("abort", abort, { once: true });
      external.addEventListener("abort", abort, { once: true });
    }
    return {
      signal: controller.signal,
      dispose: () => {
        reading.removeEventListener("abort", abort);
        external.removeEventListener("abort", abort);
      },
    };
  }

  private heldFor(agent: HostAgent): Stop | undefined {
    if (this.gone.has(agent.id)) {
      return { outcome: "refused", reason: "permission", message: "This agent is disconnected. Connect again." };
    }
    return this.paused || this.pausedAgents.has(agent.id) ? PAUSED : undefined;
  }

  private blocked(agent: HostAgent, target: TargetRef): Stop | undefined {
    const held = this.heldFor(agent);
    if (held !== undefined) return held;
    const key = keyOf(target);
    if (this.taken.has(key) && this.taken.get(key) !== agent.id) return TAKEN;
    return this.rules.watched(agent, target) ? undefined : UNWATCHED;
  }

  /** Asks for the permission. Undefined when the agent has it. */
  private async notAllowed(
    agent: HostAgent,
    target: TargetRef,
    capability: "view" | "control",
    scope: string | undefined,
    signal: AbortSignal,
  ): Promise<Stop | undefined> {
    const question: PermissionQuestion = { agent, target, capability, signal, ...(scope === undefined ? {} : { scope }) };
    const answer = await unlessAborted(this.rules.permission(question), signal);
    if (answer === "pending") return PENDING;
    const what = `${capability === "view" ? "see" : "control"} ${scope ?? "this"}`;
    return answer ? undefined : { outcome: "refused", reason: "permission", message: `The user did not allow you to ${what}.`, declined: true };
  }

  /** Gives the agent its own state id. A stop when it may not see this website or app. */
  private async handOver(agent: HostAgent, open: Open, seen: Observation, signal: AbortSignal): Promise<Observation | Stop> {
    const no = seen.scope === undefined ? undefined : await this.notAllowed(agent, open.target, "view", seen.scope, signal);
    if (no !== undefined) return no;
    const blocked = this.blocked(agent, open.target);
    if (blocked !== undefined) throw new Error(blocked.message);
    if (this.ready.get(keyOf(open.target)) !== open) throw new Error("This target was closed. Observe it again.");
    const since = [...this.states].find(
      ([, state]) => state.open === open && state.agentId === agent.id && state.driverStateId === seen.since,
    )?.[0];
    if (seen.since !== undefined && since === undefined) throw new Error("The driver compared with a state this agent never saw. Observe it again.");
    // Short, because the agent pays for it with every call. It only counts for this agent and target anyway.
    let stateId = randomUUID().slice(0, 8);
    while (this.states.has(stateId)) stateId = randomUUID().slice(0, 8);
    this.states.set(stateId, { open, agentId: agent.id, driverStateId: seen.stateId });
    const mine = [...this.states].filter(([, state]) => state.open === open && state.agentId === agent.id);
    for (const [id] of mine.slice(0, -KEPT_STATES)) this.states.delete(id);
    return {
      stateId,
      ...(since === undefined ? {} : { since }),
      elements: seen.elements.map(({ value, ...element }) =>
        value === undefined || element.secret === true ? element : { ...element, value },
      ),
      text: seen.text,
      ...(seen.scope === undefined ? {} : { scope: seen.scope }),
      ...(seen.address === undefined ? {} : { address: seen.address }),
      ...(seen.events === undefined ? {} : { events: seen.events }),
      ...(seen.dialog === undefined ? {} : { dialog: seen.dialog }),
      ...(seen.tabs === undefined ? {} : { tabs: seen.tabs }),
      ...(seen.settled === undefined ? {} : { settled: seen.settled }),
      ...(seen.picture === undefined ? {} : { picture: seen.picture }),
      ...(seen.log === undefined ? {} : { log: seen.log }),
    };
  }

  /** Whether the agent can still act on this state of the target. */
  knows(agent: HostAgent, target: TargetRef, stateId: string): boolean {
    const open = this.ready.get(keyOf(target));
    return open !== undefined && this.stateOf(agent, open, stateId) !== undefined;
  }

  private stateOf(agent: HostAgent, open: Open, stateId: string): KnownState | undefined {
    const state = this.states.get(stateId);
    return state?.open === open && state.agentId === agent.id ? state : undefined;
  }

  private forgetStates(open: Open): void {
    for (const [id, state] of this.states) if (state.open === open) this.states.delete(id);
  }

  private formLedger(target: TargetRef): FormLedger {
    const key = keyOf(target);
    const known = this.formLedgers.get(key);
    if (known !== undefined) return known;
    const ledger = new FormLedger(this.formSalt);
    this.formLedgers.set(key, ledger);
    return ledger;
  }

  private wrongActions(target: TargetRef, actions: readonly Action[]): Stop | undefined {
    if (actions.length < 1 || actions.length > MAX_ACTIONS) {
      return { outcome: "refused", reason: "limit", message: `Send 1 to ${MAX_ACTIONS} actions at once.` };
    }
    const can = this.drivers.get(target.kind)?.capabilities.actions ?? [];
    const cannot = actions.find((action) => !can.includes(action.do));
    if (cannot === undefined) return undefined;
    return { outcome: "refused", reason: "driver", message: `This target can't do ${cannot.do}. It can do: ${can.join(", ")}.` };
  }

  /** How many more can be opened. Targets promised to an agent count, except the one that is about to open. */
  private roomFor(driver: Driver, opening?: string): number {
    const limit = Math.min(driver.capabilities.maxTargets, this.options.maxTargets?.[driver.kind] ?? Infinity);
    const used = new Set([...this.open.keys(), ...this.leases.targets()]);
    const count = [...used].filter((key) => key !== opening && key.startsWith(`${driver.kind}\u0000`)).length;
    return Math.max(0, limit - count);
  }

  /** The one session all agents share, opened when there is none or its connection is gone. */
  private async session(target: TargetRef): Promise<Open> {
    const key = keyOf(target);
    const old = this.ready.get(key);
    if (old !== undefined && !old.session.connected()) {
      this.drop(old);
      void old.session.close().catch(() => undefined);
    }
    const existing = this.open.get(key);
    if (existing !== undefined) return existing;
    const driver = this.drivers.get(target.kind);
    if (driver === undefined) throw new Error(`There is no driver for ${target.kind}.`);
    if (this.roomFor(driver, key) === 0) throw new Error("As many targets as allowed are open. Close one in Ghosthands first.");
    const opening = this.openNow(driver, target);
    this.open.set(key, opening);
    try {
      const open = await opening;
      if (this.open.get(key) === opening && this.ready.get(key) !== open) {
        this.ready.set(key, open);
        this.options.onSession?.(target);
      }
      return open;
    } catch (error) {
      if (this.open.get(key) === opening) this.open.delete(key);
      throw error;
    }
  }

  private async openNow(driver: Driver, target: TargetRef): Promise<Open> {
    const found = (await driver.discover()).find((other) => other.id === target.id);
    if (found === undefined) throw new Error("This target isn't there any more. List the targets again.");
    const session = await driver.open(target.id, found.running ? "attach" : "start", new AbortController().signal);
    session.onDialog?.((event) => {
      this.logDialog(target, event);
      this.options.onDialog?.(target, event);
    });
    return { target, session, running: undefined };
  }

  private drop(open: Open): void {
    const key = keyOf(open.target);
    this.forgetStates(open);
    this.open.delete(key);
    this.ready.delete(key);
  }

  /** Ends the leases that match, aborts their batches and lifts everything they hold down. */
  private async stopWriting(matches: (key: string, holder: string | undefined) => boolean, dialogs?: "paused" | "left"): Promise<void> {
    const releases: Promise<void>[] = [];
    for (const [key, open] of this.ready) {
      const holder = open.running?.agent.id ?? this.leases.holder(key);
      if (!matches(key, holder)) continue;
      this.leases.end(key);
      open.running?.abort.abort();
      if (dialogs !== undefined) releases.push(open.session.cancelDialog?.(dialogs).catch(() => undefined) ?? Promise.resolve());
      releases.push(this.release(open));
    }
    await Promise.all(releases);
  }

  private async release(open: Open): Promise<void> {
    if (!open.session.connected()) return;
    try {
      await this.atMost(open.session.releaseAll());
    } catch {
      this.rules.log({ phase: "release_failed", time: this.time(), kind: open.target.kind, target: open.target.id });
    }
  }

  /** Waits for the driver, but only a short time longer once it was told to stop. */
  private withPatience<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
    return new Promise((resolve, reject) => {
      const stop = (): void => void this.atMost(work).then(resolve, reject);
      if (signal.aborted) stop();
      signal.addEventListener("abort", stop, { once: true });
      work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
    });
  }

  private atMost<T>(work: Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The driver didn't stop in time.")), this.stopMs);
      work.then(resolve, reject).finally(() => clearTimeout(timer));
    });
  }

  private logStop(agent: HostAgent, target: TargetRef, reason: StopReason, scrolled?: true): void {
    try {
      this.rules.log({ phase: "stopped", time: this.time(), agent: agent.name, kind: target.kind, target: target.id, reason, ...(scrolled === true ? { scrolled } : {}) });
    } catch {
      // Nothing more runs either way, and the agent hears the reason.
    }
  }

  private logDialog(target: TargetRef, event: DialogEvent): void {
    const { id, kind, message } = event.dialog;
    try {
      this.rules.log({
        phase: "dialog",
        time: this.time(),
        kind: target.kind,
        target: target.id,
        dialog: id,
        type: kind,
        message,
        ...(event.phase === "opened" ? {} : { answer: event.accepted ? ("ok" as const) : ("cancel" as const), by: event.by }),
      });
    } catch {
      // An agent's answer is written down as an action before it is sent, and isn't sent when that fails.
    }
  }

  private time(): string {
    return new Date(this.now()).toISOString();
  }
}
