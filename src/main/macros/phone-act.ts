import type { PhoneActAction } from "../../shared/actions/schemas.js";
import type { NormalizedPoint } from "../../shared/macros.js";
import { findAgain, type ListedElement } from "../agents/listed.js";
import { MacroStepError, type MacroDevice, type MacroElement, type MacroLook } from "./device.js";
import { matchElement } from "./match.js";

const WAIT_POLL_MS = 200;
const TARGET_TIMEOUT_MS = 5000;

export type PhoneActOutcome = "done" | "stale" | "refused" | "held" | "failed" | "unknown";

export interface PhoneActStepResult {
  readonly do: PhoneActAction["do"];
  readonly outcome: PhoneActOutcome;
  readonly message?: string;
}

export interface PhoneActDone {
  readonly action: PhoneActAction;
  readonly element?: MacroElement | undefined;
  readonly look?: MacroLook | undefined;
  readonly scope?: string | undefined;
}

export interface PhoneActRunOptions {
  /** The elements from the agent's last ui_tree. Numbers in actions refer to these. */
  readonly listed?: readonly ListedElement[] | undefined;
  readonly now?: (() => number) | undefined;
  readonly sleep?: ((ms: number) => Promise<void>) | undefined;
  /** Called after each step that worked. */
  readonly onDone?: ((done: PhoneActDone) => void) | undefined;
}

export interface PhoneActRunResult {
  readonly steps: readonly PhoneActStepResult[];
  readonly notRun: number;
}

class PhoneActFailure extends Error {
  constructor(
    message: string,
    readonly outcome: Exclude<PhoneActOutcome, "done">,
  ) {
    super(message);
    this.name = "PhoneActFailure";
  }
}

const KEY_ALIASES: Readonly<Record<string, string>> = {
  return: "enter",
  esc: "escape",
  app_switch: "recents",
};

/** Key names in the words the phone macro steps use, such as enter and page_up. */
export function phoneActKey(raw: string): string {
  const key = raw.trim().toLowerCase().replaceAll(/[\s-]+/g, "_");
  return KEY_ALIASES[key] ?? key;
}

function keyOfListed(element: ListedElement): string {
  return JSON.stringify([element.class, element.id, element.text, element.desc]);
}

function keyOfElement(element: MacroElement): string {
  return JSON.stringify([element.className ?? "", element.resourceId ?? "", element.text ?? "", element.desc ?? ""]);
}

function distanceTo(element: MacroElement, at: NormalizedPoint): number {
  const pos = element.at ?? { x: 0, y: 0 };
  return Math.hypot(pos.x - at.x, pos.y - at.y);
}

function closestElement(elements: readonly MacroElement[], at: NormalizedPoint): MacroElement | undefined {
  return [...elements].toSorted((a, b) => distanceTo(a, at) - distanceTo(b, at))[0];
}

function findNumbered(
  listed: readonly ListedElement[],
  index: number,
  look: MacroLook,
  deviceName: string,
): MacroElement {
  const chosen = listed[index - 1];
  if (chosen === undefined) {
    throw new PhoneActFailure(
      `Element ${index} is not in your last ui_tree for ${deviceName}, which has ${listed.length} element${listed.length === 1 ? "" : "s"}. Call ui_tree again and use a number from the new list.`,
      "stale",
    );
  }
  if (look.listed === undefined) {
    throw new PhoneActFailure("The screen's elements could not be read. Call ui_tree and look again.", "stale");
  }
  const point = findAgain(listed, index, look.listed);
  if (point === undefined) {
    throw new PhoneActFailure(
      `Element ${index} from your last ui_tree is no longer on the screen, so nothing was done. Call ui_tree again.`,
      "stale",
    );
  }
  const shot = look.shot;
  const at: NormalizedPoint = shot === undefined ? { x: 0, y: 0 } : { x: point.x / shot.width, y: point.y / shot.height };
  const key = keyOfListed(chosen);
  const same = look.elements.filter((element) => keyOfElement(element) === key);
  const pool = same.length > 0
    ? same
    : look.elements.filter(
        (element) =>
          (element.className ?? "") === chosen.class &&
          (element.resourceId ?? "") === chosen.id &&
          (element.desc ?? "") === chosen.desc &&
          ((element.text ?? "") === chosen.text || chosen.text === ""),
      );
  const chosenElement = closestElement(pool, at);
  if (chosenElement === undefined) {
    throw new PhoneActFailure(
      `Element ${index} from your last ui_tree changed, so nothing was done. Call ui_tree again.`,
      "stale",
    );
  }
  return chosenElement;
}

function targetNameError(name: string, timeoutMs: number, lastReadError: string | undefined): PhoneActFailure {
  const note = lastReadError === undefined ? "" : ` Last read error: ${lastReadError}`;
  return new PhoneActFailure(`No element matching ${JSON.stringify(name)} appeared within ${timeoutMs} ms.${note}`, "stale");
}

async function lookupByName(
  device: MacroDevice,
  name: string,
  action: "click" | "fill",
  signal: AbortSignal,
  options: PhoneActRunOptions,
): Promise<{ readonly look: MacroLook; readonly element: MacroElement }> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const timeout = TARGET_TIMEOUT_MS;
  const deadline = now() + timeout;
  const maxPolls = Math.max(1, Math.ceil(timeout / WAIT_POLL_MS) + 1);
  let lastReadError: string | undefined;
  for (let poll = 0; poll < maxPolls; poll += 1) {
    device.check();
    try {
      const look = await device.look(signal);
      lastReadError = undefined;
      const match = matchElement({ name }, look.elements, action);
      if (match.kind === "found") return { look, element: match.element };
      if (match.kind === "ambiguous") throw new PhoneActFailure(match.message, "stale");
    } catch (error) {
      if (error instanceof PhoneActFailure) throw error;
      if (error instanceof MacroStepError && error.stops) throw error;
      lastReadError = error instanceof Error ? error.message : String(error);
    }
    const remaining = deadline - now();
    if (remaining <= 0) break;
    await sleep(Math.min(WAIT_POLL_MS, remaining));
  }
  throw targetNameError(name, timeout, lastReadError);
}

async function locateElement(
  device: MacroDevice,
  element: number | string,
  action: "click" | "fill",
  signal: AbortSignal,
  options: PhoneActRunOptions,
): Promise<{ readonly look: MacroLook; readonly element: MacroElement }> {
  if (typeof element === "number") {
    const listed = options.listed;
    if (listed === undefined) {
      throw new PhoneActFailure(
        "There is no ui_tree for this device yet. Call ui_tree first, then pass an element number.",
        "stale",
      );
    }
    if (element < 1 || element > listed.length) {
      throw new PhoneActFailure(
        `Element ${element} is not in your last ui_tree for ${device.name}, which has ${listed.length} element${listed.length === 1 ? "" : "s"}. Call ui_tree again and use a number from the new list.`,
        "stale",
      );
    }
    const look = await device.look(signal);
    return { look, element: findNumbered(listed, element, look, device.name) };
  }
  return lookupByName(device, element, action, signal, options);
}

async function waitForText(
  device: MacroDevice,
  text: string,
  timeoutMs: number,
  signal: AbortSignal,
  options: PhoneActRunOptions,
): Promise<MacroLook> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const timeout = Math.max(1, timeoutMs);
  const deadline = now() + timeout;
  const maxPolls = Math.max(1, Math.ceil(timeout / WAIT_POLL_MS) + 1);
  const wanted = text.toLocaleLowerCase();
  let lastReadError: string | undefined;
  for (let poll = 0; poll < maxPolls; poll += 1) {
    device.check();
    try {
      const look = await device.look(signal);
      lastReadError = undefined;
      if (look.text.toLocaleLowerCase().includes(wanted)) return look;
    } catch (error) {
      if (error instanceof MacroStepError && error.stops) throw error;
      lastReadError = error instanceof Error ? error.message : String(error);
    }
    const remaining = deadline - now();
    if (remaining <= 0) break;
    await sleep(Math.min(WAIT_POLL_MS, remaining));
  }
  const note = lastReadError === undefined ? "" : ` Last read error: ${lastReadError}`;
  throw new PhoneActFailure(`The text ${JSON.stringify(text)} did not show up within ${timeout} ms.${note}`, "failed");
}

function failureOf(action: PhoneActAction, error: unknown): PhoneActStepResult {
  const raw = error instanceof Error ? error.message : String(error);
  let outcome: Exclude<PhoneActOutcome, "done">;
  if (error instanceof PhoneActFailure) outcome = error.outcome;
  else if (error instanceof MacroStepError) {
    if (error.sent === true || error.sent === "maybe" || /may or may not have worked|dropped during this/i.test(raw)) {
      outcome = "unknown";
    } else if (error.stops) {
      outcome = /paused|held by user|user-only|took over|used this phone|using this phone/i.test(raw) ? "held" : "refused";
    } else {
      outcome = /changed|stale|no longer|not in your last ui_tree/i.test(raw) ? "stale" : "failed";
    }
  } else {
    outcome = "failed";
  }
  const message =
    outcome === "unknown" && !/may or may not|dropped during this/i.test(raw)
      ? `${raw} It may or may not have happened. Look at the screen with ui_tree before you do it again.`
      : raw;
  return { do: action.do, outcome, message };
}

async function runAction(
  device: MacroDevice,
  action: PhoneActAction,
  signal: AbortSignal,
  options: PhoneActRunOptions,
): Promise<PhoneActDone> {
  switch (action.do) {
    case "click": {
      const found = await locateElement(device, action.element, "click", signal, options);
      await device.click(found.look, found.element, action.how, signal);
      return {
        action,
        element: found.element,
        look: found.look,
        ...(found.look.scope === undefined ? {} : { scope: found.look.scope }),
      };
    }
    case "fill": {
      const found = await locateElement(device, action.element, "fill", signal, options);
      await device.fill(found.look, found.element, action.text, signal);
      return {
        action,
        element: found.element,
        look: found.look,
        ...(found.look.scope === undefined ? {} : { scope: found.look.scope }),
      };
    }
    case "type": {
      const touch = device.touch;
      if (touch === undefined) throw new PhoneActFailure("This device cannot type into a field.", "refused");
      await touch.type(action.text);
      return { action };
    }
    case "press":
      await device.press(phoneActKey(action.key), signal);
      return { action };
    case "scroll": {
      if (action.element === undefined) {
        await device.scroll(action.direction, 1, signal);
        return { action };
      }
      const found = await locateElement(device, action.element, "click", signal, options);
      await device.scroll(action.direction, 1, signal, found.element.at);
      return {
        action,
        element: found.element,
        look: found.look,
        ...(found.look.scope === undefined ? {} : { scope: found.look.scope }),
      };
    }
    case "open": {
      const value = action.what ?? action.app ?? action.address;
      if (value === undefined) throw new PhoneActFailure("Say which app or address to open.", "refused");
      await device.open(value, signal);
      return { action };
    }
    case "wait_for": {
      const look = await waitForText(device, action.text, action.timeoutMs ?? 10_000, signal, options);
      return { action, look, ...(look.scope === undefined ? {} : { scope: look.scope }) };
    }
  }
}

/** Runs phone_act actions in order through the phone macro device. Stops at the first failure. */
export async function runPhoneAct(
  device: MacroDevice,
  actions: readonly PhoneActAction[],
  options: PhoneActRunOptions = {},
): Promise<PhoneActRunResult> {
  const signal = new AbortController().signal;
  const steps: PhoneActStepResult[] = [];
  for (const action of actions) {
    try {
      device.check();
      const done = await runAction(device, action, signal, options);
      options.onDone?.(done);
      steps.push({ do: action.do, outcome: "done" });
    } catch (error) {
      steps.push(failureOf(action, error));
      break;
    }
  }
  return { steps, notRun: actions.length - steps.length };
}
