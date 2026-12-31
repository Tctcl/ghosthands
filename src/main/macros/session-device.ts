import { stepProblem, type MacroDeviceChoice, type MacroStep } from "../../shared/macros.js";
import type { AgentSession } from "../agents/identity.js";
import type { Browsers } from "../core/browsers.js";
import type { Desktops } from "../core/desktops.js";
import type { Action } from "../drivers/contract.js";
import type { HostActResult, ObserveResult, Stop } from "../drivers/host.js";
import { MacroStepError, type MacroActor, type MacroDevice, type MacroElement, type MacroLook, type MacroSpecialStep } from "./device.js";

const USER_SESSION: AgentSession = { id: "user", nickname: "you", slot: 1 };
const SCROLL_PX = 600;

type ChoiceInput =
  | { readonly device: string; readonly display?: string | undefined }
  | { readonly choice: MacroDeviceChoice };

export type OpenSessionDeviceOptions = ChoiceInput & {
  readonly kind: "browser" | "desktop";
  readonly actor: MacroActor;
  /** The agent session when an agent runs the macro. Required for an agent; ignored for the user. */
  readonly agent?: AgentSession | undefined;
  readonly browsers?: Browsers | undefined;
  readonly desktops?: Desktops | undefined;
  /** Stops opening and further steps when the macro is stopped. */
  readonly signal?: AbortSignal | undefined;
};

/** A macro device for a browser or program, which may also close what it opened. */
export interface SessionMacroDevice extends MacroDevice {
  /** Releases the browser from a user macro's hold and closes what the macro opened unless the user keeps it. */
  close(): Promise<void>;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function outcomeError(outcome: Stop["outcome"], message: string | undefined, declined = false): MacroStepError {
  const said = message ?? defaultMessage(outcome);
  if (outcome === "held") return new MacroStepError(said, false, true);
  if (outcome === "unknown") return new MacroStepError(said, "maybe");
  return new MacroStepError(said, false, declined);
}

function defaultMessage(outcome: Stop["outcome"]): string {
  switch (outcome) {
    case "stale":
      return "That changed since the last look. Look again before going on.";
    case "refused":
      return "This step isn't allowed right now. Nothing was sent.";
    case "failed":
      return "This step didn't work. Nothing was changed.";
    case "held":
      return "The user paused or took over, so the macro stopped.";
    case "unknown":
      return "It may or may not have happened. Look at the device before doing anything else.";
  }
}

function checkSignal(signal: AbortSignal): void {
  if (signal.aborted) throw new MacroStepError("The macro stopped before this step ran.", false, true);
}

function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function observationError(result: Extract<ObserveResult, { readonly ok: false }>): MacroStepError {
  return outcomeError(result.outcome, result.message, result.declined === true);
}

function actResult(result: HostActResult): void {
  const step = result.steps[0];
  if (step === undefined) {
    const stopped = result.stopped;
    if (stopped !== undefined) {
      const outcome = stopped.reason === "paused" || stopped.reason === "watcher" ? "held" : stopped.reason === "permission" ? "refused" : stopped.reason === "stale" ? "stale" : "failed";
      throw outcomeError(outcome, stopped.message, stopped.declined === true);
    }
    throw new MacroStepError(defaultMessage("unknown"), "maybe");
  }
  if (step.outcome === "done") return;
  throw outcomeError(step.outcome, step.message, result.stopped?.declined === true);
}

function normalizeAddress(what: string): string {
  const trimmed = what.trim();
  const hostWithPort = /^[^/?#\s]+:\d+(?:[/?#]|$)/.test(trimmed);
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(trimmed)?.[1]?.toLowerCase();
  if (scheme === undefined || hostWithPort) return `https://${trimmed}`;
  if (scheme === "http" || scheme === "https") return trimmed;
  throw new MacroStepError("Only http and https pages can be opened.", false, false);
}

function scrollBy(direction: "up" | "down" | "left" | "right", amount: number): { readonly x: number; readonly y: number } {
  const distance = Math.max(0.1, Math.min(20, amount)) * SCROLL_PX;
  switch (direction) {
    case "up":
      return { x: 0, y: -distance };
    case "down":
      return { x: 0, y: distance };
    case "left":
      return { x: -distance, y: 0 };
    case "right":
      return { x: distance, y: 0 };
  }
}

/** Opens one browser or program as a macro device over the same driver host as agents use. */
export async function openSessionDevice(options: OpenSessionDeviceOptions): Promise<SessionMacroDevice> {
  const choice = "choice" in options ? options.choice : options;
  const actor = options.actor;
  if (actor.kind === "user") {
    if (options.kind === "browser") return openBrowserDevice(options, actor, USER_SESSION, choice.device);
    return openDesktopDevice(options, actor, USER_SESSION, choice.device);
  }
  const agent = options.agent;
  if (agent === undefined || agent.id.trim() === "") {
    throw new MacroStepError("An agent macro needs the agent's own session. Start the macro from that agent again.", false, false);
  }
  if (options.kind === "browser") return openBrowserDevice(options, actor, agent, choice.device);
  return openDesktopDevice(options, actor, agent, choice.device);
}

async function openBrowserDevice(
  options: OpenSessionDeviceOptions,
  actor: MacroActor,
  session: AgentSession,
  requested: string,
): Promise<SessionMacroDevice> {
  const browsers = options.browsers;
  if (browsers === undefined) throw new MacroStepError("Browsers aren't turned on in Ghosthands. Turn them on in Settings, then try again.", false, false);
  const service = browsers;
  const signal = options.signal;
  if (isAborted(signal)) throw new MacroStepError("The macro stopped before this step ran.", false, true);
  let id: string;
  let name: string;
  let opened = false;
  const openBrowser = async (sessionName: string | undefined): Promise<{ readonly id: string; readonly name: string }> => {
    const starting = service.macroOpen(actor, session, sessionName);
    if (signal === undefined) return starting;
    if (signal.aborted) {
      void starting.then((created) => service.macroRelease(actor, session, created.id, true)).catch(() => undefined);
      throw new MacroStepError("The macro stopped before this step ran.", false, true);
    }
    let onAbort: (() => void) | undefined;
    const stopped = new Promise<never>((_resolve, reject) => {
      onAbort = () => reject(new MacroStepError("The macro stopped before this step ran.", false, true));
      signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      return await Promise.race([starting, stopped]);
    } catch (error) {
      if (signal.aborted) {
        void starting.then((created) => service.macroRelease(actor, session, created.id, true)).catch(() => undefined);
      }
      throw error;
    } finally {
      if (onAbort !== undefined) signal.removeEventListener("abort", onAbort);
    }
  };
  try {
    if (requested === "new") {
      const created = await openBrowser(undefined);
      id = created.id;
      name = created.name;
      opened = true;
    } else if (requested.startsWith("saved:")) {
      const saved = requested.slice("saved:".length);
      const created = await openBrowser(saved);
      id = created.id;
      name = created.name;
      opened = true;
    } else {
      const existing = service.list().find((browser) => browser.id === requested);
      if (existing === undefined) {
        throw new MacroStepError(`${requested} isn't an open browser. Open one first, or choose new for an empty one.`, false, false);
      }
      id = existing.id;
      name = existing.name;
    }
  } catch (error) {
    if (error instanceof MacroStepError) throw error;
    throw new MacroStepError(messageOf(error), false, false);
  }
  if (isAborted(signal)) {
    if (opened) await service.macroRelease(actor, session, id, true).catch(() => undefined);
    throw new MacroStepError("The macro stopped before this step ran.", false, true);
  }
  try {
    await service.macroHold(actor, session, id);
  } catch (error) {
    await service.macroRelease(actor, session, id, opened).catch(() => undefined);
    if (error instanceof MacroStepError) throw error;
    throw new MacroStepError(messageOf(error), false, false);
  }
  if (isAborted(signal)) {
    await service.macroRelease(actor, session, id, opened).catch(() => undefined);
    throw new MacroStepError("The macro stopped before this step ran.", false, true);
  }
  let lastLook: MacroLook | undefined;
  let closed = false;
  const device: SessionMacroDevice = {
    kind: "browser",
    name,
    async look(lookSignal: AbortSignal): Promise<MacroLook> {
      checkSignal(lookSignal);
      const result = await service.macroObserve(actor, session, id, {}, lookSignal);
      checkSignal(lookSignal);
      if (!result.ok) throw observationError(result);
      const seen = lookOf(result.observation);
      lastLook = seen;
      return seen;
    },
    async click(look: MacroLook, element: MacroElement, how: "double" | "right" | "long" | undefined, actionSignal: AbortSignal): Promise<void> {
      checkSignal(actionSignal);
      await runBrowserAction(look.state, { do: "click", element: element.ref, ...(how === undefined ? {} : { how }) }, actionSignal);
    },
    async fill(look: MacroLook, element: MacroElement, text: string, actionSignal: AbortSignal): Promise<void> {
      checkSignal(actionSignal);
      await runBrowserAction(look.state, { do: "fill", element: element.ref, text }, actionSignal);
    },
    async select(look: MacroLook, element: MacroElement, option: string, actionSignal: AbortSignal): Promise<void> {
      checkSignal(actionSignal);
      await runBrowserAction(look.state, { do: "select", element: element.ref, option }, actionSignal);
    },
    async press(key: string, actionSignal: AbortSignal): Promise<void> {
      checkSignal(actionSignal);
      await runBrowserAction(await stateFor(actionSignal), { do: "press", key }, actionSignal);
    },
    async scroll(direction: "up" | "down" | "left" | "right", amount: number, actionSignal: AbortSignal): Promise<void> {
      checkSignal(actionSignal);
      await runBrowserAction(await stateFor(actionSignal), { do: "scroll", by: scrollBy(direction, amount) }, actionSignal);
    },
    async open(what: string, actionSignal: AbortSignal): Promise<void> {
      checkSignal(actionSignal);
      const address = normalizeAddress(what);
      await runBrowserAction(await stateFor(actionSignal), { do: "goto", address }, actionSignal);
    },
    async special(step: MacroSpecialStep, actionSignal: AbortSignal): Promise<void> {
      checkSignal(actionSignal);
      if (step.kind !== "helper") {
        throw new MacroStepError(stepProblem(step, "browser") ?? "This step doesn't work in a browser.", false, false);
      }
      try {
        await service.macroHelper(actor, session, id, step, actionSignal);
      } catch (error) {
        if (error instanceof MacroStepError) throw error;
        throw new MacroStepError(messageOf(error), false, false);
      }
    },
    check(): void {
      service.macroCheck(actor, session, id);
    },
    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      await service.macroRelease(actor, session, id, opened);
    },
  };
  async function stateFor(actionSignal: AbortSignal): Promise<string> {
    if (lastLook !== undefined) return lastLook.state;
    const seen = await device.look(actionSignal);
    return seen.state;
  }
  async function runBrowserAction(state: string, action: Action, actionSignal: AbortSignal): Promise<void> {
    checkSignal(actionSignal);
    const result = await service.macroAct(actor, session, id, state, [action], actionSignal);
    // The next key or scroll needs the state after this one. What happened counts, also when the macro was stopped meanwhile.
    lastLook = result.observation === undefined ? undefined : lookOf(result.observation);
    actResult(result);
  }
  return device;
}

function lookOf(observation: {
  readonly stateId: string;
  readonly scope?: string;
  readonly elements: readonly { readonly ref: number; readonly role: string; readonly name: string; readonly value?: string; readonly secret?: boolean }[];
  readonly text: string;
}): MacroLook {
  return {
    state: observation.stateId,
    ...(observation.scope === undefined ? {} : { scope: observation.scope }),
    elements: observation.elements.map((element) => ({
      ref: element.ref,
      role: element.role,
      name: element.name,
      ...(element.value === undefined ? {} : { value: element.value }),
      ...(element.secret === true ? { secret: true } : {}),
    })),
    text: observation.text,
  };
}

async function openDesktopDevice(
  options: OpenSessionDeviceOptions,
  actor: MacroActor,
  session: AgentSession,
  requested: string,
): Promise<SessionMacroDevice> {
  const desktops = options.desktops;
  if (desktops === undefined) throw new MacroStepError("Programs on this computer aren't turned on in Ghosthands. Turn them on in Settings, then try again.", false, false);
  const service = desktops;
  const signal = options.signal;
  if (isAborted(signal)) throw new MacroStepError("The macro stopped before this step ran.", false, true);
  let id = requested;
  let name = service.list().find((app) => app.id === requested)?.name ?? requested;
  let lastLook: MacroLook | undefined;
  let closed = false;
  const device: SessionMacroDevice = {
    kind: "desktop",
    get name() {
      return name;
    },
    async look(lookSignal: AbortSignal): Promise<MacroLook> {
      checkSignal(lookSignal);
      const result = await service.macroObserve(actor, session, id, {}, lookSignal);
      checkSignal(lookSignal);
      if (!result.ok) throw observationError(result);
      lastLook = lookOf(result.observation);
      return lastLook;
    },
    async click(look: MacroLook, element: MacroElement, how: "double" | "right" | "long" | undefined, actionSignal: AbortSignal): Promise<void> {
      checkSignal(actionSignal);
      await runDesktopAction(look.state, { do: "click", element: element.ref, ...(how === undefined ? {} : { how }) }, actionSignal);
    },
    async fill(look: MacroLook, element: MacroElement, text: string, actionSignal: AbortSignal): Promise<void> {
      checkSignal(actionSignal);
      await runDesktopAction(look.state, { do: "fill", element: element.ref, text }, actionSignal);
    },
    async select(look: MacroLook, element: MacroElement, option: string, actionSignal: AbortSignal): Promise<void> {
      checkSignal(actionSignal);
      await runDesktopAction(look.state, { do: "select", element: element.ref, option }, actionSignal);
    },
    async press(key: string, actionSignal: AbortSignal): Promise<void> {
      checkSignal(actionSignal);
      await runDesktopAction(await stateFor(actionSignal), { do: "press", key }, actionSignal);
    },
    async scroll(direction: "up" | "down" | "left" | "right", amount: number, actionSignal: AbortSignal): Promise<void> {
      checkSignal(actionSignal);
      await runDesktopAction(await stateFor(actionSignal), { do: "scroll", by: scrollBy(direction, amount) }, actionSignal);
    },
    async open(what: string, actionSignal: AbortSignal): Promise<void> {
      checkSignal(actionSignal);
      if (lastLook === undefined) await device.look(actionSignal);
      try {
        const activated = await service.macroActivate(actor, session, what, actionSignal);
        if (activated.id !== id) service.macroRelease(actor, session, id);
        id = activated.id;
        name = activated.name;
        lastLook = undefined;
      } catch (error) {
        if (error instanceof MacroStepError) throw error;
        throw new MacroStepError(messageOf(error), false, false);
      }
    },
    async special(step: MacroSpecialStep, actionSignal: AbortSignal): Promise<void> {
      checkSignal(actionSignal);
      if (step.kind !== "helper") {
        throw new MacroStepError(stepProblem(step, "desktop") ?? "This step doesn't work in a program.", false, false);
      }
      try {
        await service.macroHelper(actor, session, id, step, actionSignal);
      } catch (error) {
        if (error instanceof MacroStepError) throw error;
        throw new MacroStepError(messageOf(error), false, false);
      }
    },
    check(): void {
      service.macroCheck(actor, session, id);
    },
    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      service.macroRelease(actor, session, id);
    },
  };
  async function stateFor(actionSignal: AbortSignal): Promise<string> {
    if (lastLook !== undefined) return lastLook.state;
    const seen = await device.look(actionSignal);
    return seen.state;
  }
  async function runDesktopAction(state: string, action: Action, actionSignal: AbortSignal): Promise<void> {
    checkSignal(actionSignal);
    const result = await service.macroAct(actor, session, id, state, [action], actionSignal);
    // The next key or scroll needs the state after this one. What happened counts, also when the macro was stopped meanwhile.
    lastLook = result.observation === undefined ? undefined : lookOf(result.observation);
    actResult(result);
  }
  return device;
}

/** True when a step can run on a browser or program at all. */
export function sessionStepSupported(step: MacroStep, kind: "browser" | "desktop"): boolean {
  return stepProblem(step, kind) === undefined;
}
