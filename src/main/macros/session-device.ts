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
  /** The agent session when an agent runs the macro. Ignored for the user. */
  readonly agent?: AgentSession | undefined;
  readonly browsers?: Browsers | undefined;
  readonly desktops?: Desktops | undefined;
};

/** A macro device for a browser or program, which may also close what it opened. */
export interface SessionMacroDevice extends MacroDevice {
  /** Releases the browser from a user macro's hold and closes what the macro opened unless the user keeps it. */
  close(): Promise<void>;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function outcomeError(outcome: Stop["outcome"], message: string | undefined, reason?: Stop["reason"]): MacroStepError {
  const said = message ?? defaultMessage(outcome);
  if (outcome === "held") return new MacroStepError(said, false, true);
  if (outcome === "unknown") return new MacroStepError(said, "maybe");
  const declined = outcome === "refused" && reason === "permission" && /did not allow|nobody answered|declined/i.test(said);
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

function observationError(result: Extract<ObserveResult, { readonly ok: false }>): MacroStepError {
  return outcomeError(result.outcome, result.message, result.reason);
}

function actResult(result: HostActResult): void {
  const step = result.steps[0];
  if (step === undefined) {
    const stopped = result.stopped;
    if (stopped !== undefined) {
      const outcome = stopped.reason === "paused" || stopped.reason === "watcher" ? "held" : stopped.reason === "permission" ? "refused" : stopped.reason === "stale" ? "stale" : "failed";
      throw outcomeError(outcome, stopped.message, stopped.reason);
    }
    throw new MacroStepError(defaultMessage("unknown"), "maybe");
  }
  if (step.outcome === "done") return;
  throw outcomeError(step.outcome, step.message, result.stopped?.reason);
}

function normalizeAddress(what: string): string {
  const trimmed = what.trim();
  if (/^(?:https?:\/\/|about:|chrome:|file:|view-source:|data:|javascript:)/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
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
    if (options.kind === "browser") {
      return openBrowserDevice(options, actor, USER_SESSION, choice.device, choice.display);
    }
    return openDesktopDevice(options, actor, USER_SESSION, choice.device);
  }
  const session: AgentSession = options.agent ?? { id: actor.name, nickname: actor.name, slot: 1 };
  if (options.kind === "browser") return openBrowserDevice(options, actor, session, choice.device, choice.display);
  return openDesktopDevice(options, actor, session, choice.device);
}

async function openBrowserDevice(
  options: OpenSessionDeviceOptions,
  actor: MacroActor,
  session: AgentSession,
  requested: string,
  display: string | undefined,
): Promise<SessionMacroDevice> {
  const browsers = options.browsers;
  if (browsers === undefined) throw new MacroStepError("Browsers aren't turned on in Ghosthands. Turn them on in Settings, then try again.", false, false);
  const service = browsers;
  let id: string;
  let name: string;
  let opened = false;
  try {
    if (requested === "new") {
      const created = await service.macroOpen(actor, session, undefined);
      id = created.id;
      name = created.name;
      opened = true;
    } else if (requested.startsWith("saved:")) {
      const saved = requested.slice("saved:".length);
      const created = await service.macroOpen(actor, session, saved);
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
  await service.macroHold(actor, session, id);
  const device: SessionMacroDevice = {
    kind: "browser",
    name,
    async look(signal: AbortSignal): Promise<MacroLook> {
      checkSignal(signal);
      const result = await service.macroObserve(actor, session, id);
      checkSignal(signal);
      if (!result.ok) throw observationError(result);
      return lookOf(result.observation);
    },
    async click(look: MacroLook, element: MacroElement, how: "double" | "right" | "long" | undefined, signal: AbortSignal): Promise<void> {
      checkSignal(signal);
      await runBrowserAction({ do: "click", element: element.ref, ...(how === undefined ? {} : { how }) });
    },
    async fill(look: MacroLook, element: MacroElement, text: string, signal: AbortSignal): Promise<void> {
      checkSignal(signal);
      await runBrowserAction({ do: "fill", element: element.ref, text });
    },
    async select(look: MacroLook, element: MacroElement, option: string, signal: AbortSignal): Promise<void> {
      checkSignal(signal);
      await runBrowserAction({ do: "select", element: element.ref, option });
    },
    async press(key: string, signal: AbortSignal): Promise<void> {
      checkSignal(signal);
      await runBrowserAction({ do: "press", key });
    },
    async scroll(direction: "up" | "down" | "left" | "right", amount: number, signal: AbortSignal): Promise<void> {
      checkSignal(signal);
      await runBrowserAction({ do: "scroll", by: scrollBy(direction, amount) });
    },
    async open(what: string, signal: AbortSignal): Promise<void> {
      checkSignal(signal);
      await runBrowserAction({ do: "goto", address: normalizeAddress(what) });
    },
    async special(step: MacroSpecialStep, signal: AbortSignal): Promise<void> {
      checkSignal(signal);
      if (step.kind !== "helper") {
        throw new MacroStepError(stepProblem(step, "browser") ?? "This step doesn't work in a browser.", false, false);
      }
      try {
        await service.macroHelper(actor, session, id, step);
      } catch (error) {
        if (error instanceof MacroStepError) throw error;
        throw new MacroStepError(messageOf(error), false, false);
      }
    },
    check(): void {
      service.macroCheck(actor, session, id);
    },
    async close(): Promise<void> {
      await service.macroRelease(actor, session, id, opened);
    },
  };
  let lastLook: MacroLook | undefined;
  async function runBrowserAction(action: Action): Promise<void> {
    const state = lastLook?.state ?? (await device.look(new AbortController().signal)).state;
    const result = await service.macroAct(actor, session, id, state, [action]);
    actResult(result);
    if (result.observation !== undefined) lastLook = lookOf(result.observation);
  }
  const look = device.look.bind(device);
  device.look = async (signal) => {
    const seen = await look(signal);
    lastLook = seen;
    return seen;
  };
  void display;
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
  let id = requested;
  let name = service.list().find((app) => app.id === requested)?.name ?? requested;
  let lastLook: MacroLook | undefined;
  const device: SessionMacroDevice = {
    kind: "desktop",
    get name() {
      return name;
    },
    async look(signal: AbortSignal): Promise<MacroLook> {
      checkSignal(signal);
      const result = await service.macroObserve(actor, session, id);
      checkSignal(signal);
      if (!result.ok) throw observationError(result);
      lastLook = lookOf(result.observation);
      return lastLook;
    },
    async click(look: MacroLook, element: MacroElement, how: "double" | "right" | "long" | undefined, signal: AbortSignal): Promise<void> {
      checkSignal(signal);
      await runDesktopAction({ do: "click", element: element.ref, ...(how === undefined ? {} : { how }) });
    },
    async fill(look: MacroLook, element: MacroElement, text: string, signal: AbortSignal): Promise<void> {
      checkSignal(signal);
      await runDesktopAction({ do: "fill", element: element.ref, text });
    },
    async select(look: MacroLook, element: MacroElement, option: string, signal: AbortSignal): Promise<void> {
      checkSignal(signal);
      await runDesktopAction({ do: "select", element: element.ref, option });
    },
    async press(key: string, signal: AbortSignal): Promise<void> {
      checkSignal(signal);
      await runDesktopAction({ do: "press", key });
    },
    async scroll(direction: "up" | "down" | "left" | "right", amount: number, signal: AbortSignal): Promise<void> {
      checkSignal(signal);
      await runDesktopAction({ do: "scroll", by: scrollBy(direction, amount) });
    },
    async open(what: string, signal: AbortSignal): Promise<void> {
      checkSignal(signal);
      try {
        const activated = await service.macroActivate(actor, session, what);
        id = activated.id;
        name = activated.name;
        lastLook = undefined;
      } catch (error) {
        if (error instanceof MacroStepError) throw error;
        throw new MacroStepError(messageOf(error), false, false);
      }
    },
    async special(step: MacroSpecialStep, signal: AbortSignal): Promise<void> {
      checkSignal(signal);
      if (step.kind !== "helper") {
        throw new MacroStepError(stepProblem(step, "desktop") ?? "This step doesn't work in a program.", false, false);
      }
      try {
        await service.macroHelper(actor, session, id, step);
      } catch (error) {
        if (error instanceof MacroStepError) throw error;
        throw new MacroStepError(messageOf(error), false, false);
      }
    },
    check(): void {
      service.macroCheck(actor, session, id);
    },
    async close(): Promise<void> {
      // A program keeps running and stays open in Ghosthands.
    },
  };
  async function runDesktopAction(action: Action): Promise<void> {
    const state = lastLook?.state ?? (await device.look(new AbortController().signal)).state;
    const result = await service.macroAct(actor, session, id, state, [action]);
    actResult(result);
    if (result.observation !== undefined) lastLook = lookOf(result.observation);
  }
  return device;
}

/** True when a step can run on a browser or program at all. */
export function sessionStepSupported(step: MacroStep, kind: "browser" | "desktop"): boolean {
  return stepProblem(step, kind) === undefined;
}
