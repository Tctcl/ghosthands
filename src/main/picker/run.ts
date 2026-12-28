import { isNotAWay } from "../adapters/maps.js";
import { riskyButton, riskyTapAt } from "../agents/risky.js";
import type { UiNode } from "../ui-tree.js";
import { buildChoices, screenTexts, type PickerAction, type PickerChoice } from "./choices.js";
import { buildPickerPrompt } from "./prompt.js";

/** A run stops after this many actions. */
export const MAX_PICKER_STEPS = 12;
/** Coming back to a screen is fine while something there is untried, but not for ever. */
const MAX_RETURNS = 4;

export type PickerStopReason =
  | "done"
  | "stuck"
  | "risky"
  | "invalid_answer"
  | "same_screen"
  | "max_steps"
  | "error";

export interface PickRequest {
  readonly goal: string;
  /** At most the last five steps. */
  readonly steps: readonly string[];
  readonly choices: readonly PickerChoice[];
  readonly prompt: string;
}

/** Returns a choice number, or undefined when it gave no valid number. */
export type PickerPick = (request: PickRequest) => Promise<number | undefined> | number | undefined;

export interface WantedSwitch {
  readonly text: string;
  readonly checked: boolean;
}

export interface PickerRunOptions {
  readonly goal: string;
  readonly values?: Readonly<Record<string, string>>;
  readonly read: () => Promise<readonly UiNode[]> | readonly UiNode[];
  readonly act: (action: PickerAction, choice: PickerChoice) => Promise<void> | void;
  readonly pick: PickerPick;
  readonly isDone: (nodes: readonly UiNode[]) => boolean;
  /** The one switch this run may change, and how it should end up. Other switches are never offered. */
  readonly wantedSwitch?: WantedSwitch;
  readonly maxSteps?: number;
}

export interface PickerRunResult {
  readonly stopped: PickerStopReason;
  /** The steps that were acted on, in order. */
  readonly steps: readonly string[];
  /** The last choice when there was one, such as a risky choice handed back. */
  readonly choice?: PickerChoice;
  readonly answer?: number;
  readonly message?: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A stable key for what is on the screen, for spotting a screen that came back. */
export function screenKey(nodes: readonly UiNode[]): string {
  return JSON.stringify(
    nodes
      .filter((node) => node.visibleToUser)
      .map((node) => [
        node.packageName,
        node.className,
        node.resourceId,
        node.text,
        node.description,
        node.clickable,
        node.scrollable,
        node.enabled,
        node.checked ?? "?",
        node.bounds.left,
        node.bounds.top,
        node.bounds.right,
        node.bounds.bottom,
      ]),
  );
}

function idWords(resourceId: string): string {
  return resourceId
    .split("/")
    .at(-1)
    ?.replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll(/[_-]/g, " ") ?? "";
}

/** True when a choice's label or id reads as sending, buying, deleting, confirming and the like. */
export function isRiskyChoice(choice: PickerChoice, nodes: readonly UiNode[], wanted?: WantedSwitch): boolean {
  const { action } = choice;
  if (action.kind !== "tap" && action.kind !== "type") return false;
  const { target } = action;
  // The word list is broad: "format" is also in "Use 24-hour format". A switch the agent named itself
  // skips that list, but never the checks for buying, deleting, sending and the like below.
  const named = wanted !== undefined && target.checked !== undefined && !isUnaskedSwitch(choice, wanted);
  if (named) {
    // Goes on to the strict checks.
  } else if (isNotAWay(target.label) || isNotAWay(idWords(target.resourceId)) || isNotAWay(target.resourceId)) return true;
  if (riskyButton(target.label, [choice.text]) !== undefined) return true;
  return action.kind === "tap" && riskyTapAt(nodes, target.center) !== undefined;
}

/**
 * True when a tap would change a switch nobody asked for, or one that is already as wanted.
 * Models often tap a switch that is on when the goal says to turn it on.
 */
export function isUnaskedSwitch(choice: PickerChoice, wanted: WantedSwitch | undefined): boolean {
  const { action } = choice;
  if (action.kind !== "tap" || action.target.checked === undefined) return false;
  if (wanted === undefined || action.target.checked === wanted.checked) return true;
  const same = (label: string): string => label.trim().toLowerCase();
  return same(action.target.label.replace(/^switch of /u, "")) !== same(wanted.text);
}

/**
 * The choices a model gets to see. "Done" is left out: isDone already said no, and small models say
 * it far too early. Switches nobody asked for are left out as well.
 */
export function offeredChoices(choices: readonly PickerChoice[], wanted: WantedSwitch | undefined): PickerChoice[] {
  return numbered(choices.filter((choice) => choice.action.kind !== "done" && !isUnaskedSwitch(choice, wanted)));
}

function numbered(choices: readonly PickerChoice[]): PickerChoice[] {
  return choices.map((choice, index) => ({ ...choice, number: index + 1 }));
}

/** The same screen by what can be done on it, so a changed clock doesn't make it a new one. */
function placeKey(choices: readonly PickerChoice[]): string {
  return JSON.stringify(choices.map((choice) => [choice.text, "target" in choice.action ? choice.action.target.packageName : ""]));
}

/**
 * Runs one goal on an injected screen: read, let the picker choose, act. Stops on done, stuck,
 * a risky choice handed back, two invalid answers, a screen that keeps coming back,
 * or after 12 steps. It never acts on a risky choice.
 */
export async function runPicker(options: PickerRunOptions): Promise<PickerRunResult> {
  const maxSteps = options.maxSteps ?? MAX_PICKER_STEPS;
  const steps: string[] = [];
  const returned = new Map<string, number>();
  const tried = new Map<string, Set<string>>();
  let acted = false;
  let opened = 0;
  let invalid = 0;
  let nodes: readonly UiNode[];
  try {
    nodes = await options.read();
  } catch (error) {
    return { stopped: "error", steps, message: errorMessage(error) };
  }
  if (options.isDone(nodes)) return { stopped: "done", steps };
  let lastChoice: PickerChoice | undefined;
  let lastAnswer: number | undefined;
  for (;;) {
    if (acted) {
      if (options.isDone(nodes)) {
        return {
          stopped: "done",
          steps,
          ...(lastChoice === undefined ? {} : { choice: lastChoice }),
          ...(lastAnswer === undefined ? {} : { answer: lastAnswer }),
        };
      }
      if (steps.length >= maxSteps) {
        return {
          stopped: "max_steps",
          steps,
          ...(lastChoice === undefined ? {} : { choice: lastChoice }),
          ...(lastAnswer === undefined ? {} : { answer: lastAnswer }),
        };
      }
      const key = screenKey(nodes);
      const count = (returned.get(key) ?? 0) + 1;
      returned.set(key, count);
      if (count >= MAX_RETURNS) return { stopped: "same_screen", steps };
      acted = false;
    }
    const offered = offeredChoices(buildChoices(nodes, options.values ?? {}), options.wantedSwitch);
    const place = placeKey(offered);
    const before = tried.get(place) ?? new Set<string>();
    tried.set(place, before);
    // What was already tried on this screen led nowhere, so it isn't offered again.
    const choices = numbered(
      // Going back before anything was opened would only leave the app.
      offered.filter((choice) => !before.has(choice.text) && (choice.action.kind !== "back" || opened > 0)),
    );
    const recent = steps.slice(-5);
    const prompt = buildPickerPrompt({ goal: options.goal, steps: recent, choices, screenText: screenTexts(nodes) });
    let answer: number | undefined;
    try {
      answer = await options.pick({ goal: options.goal, steps: recent, choices, prompt });
    } catch (error) {
      return { stopped: "error", steps, message: errorMessage(error) };
    }
    let choice: PickerChoice | undefined;
    let validAnswer: number | undefined;
    if (typeof answer === "number" && Number.isInteger(answer)) {
      const found = choices[answer - 1];
      if (found !== undefined) {
        choice = found;
        validAnswer = answer;
      }
    }
    if (choice === undefined || validAnswer === undefined) {
      invalid += 1;
      if (invalid >= 2) {
        return { stopped: "invalid_answer", steps, ...(answer === undefined ? {} : { answer }) };
      }
      continue;
    }
    if (choice.action.kind === "stuck") {
      // Small models give up before looking further down. Scrolling is harmless, so do that first.
      const further = choices.find((item) => item.action.kind === "scroll" && item.action.direction === "down");
      if (further !== undefined && nodes.some((node) => node.scrollable && node.visibleToUser)) choice = further;
    }
    if (choice.action.kind === "stuck") {
      return { stopped: "stuck", steps, choice, answer: validAnswer };
    }
    if (isRiskyChoice(choice, nodes, options.wantedSwitch)) {
      return { stopped: "risky", steps, choice, answer: validAnswer };
    }
    try {
      await options.act(choice.action, choice);
    } catch (error) {
      return { stopped: "error", steps, choice, answer: validAnswer, message: errorMessage(error) };
    }
    if (choice.action.kind === "tap") opened += 1;
    if (choice.action.kind === "back") opened -= 1;
    before.add(choice.text);
    steps.push(choice.text);
    lastChoice = choice;
    lastAnswer = validAnswer;
    acted = true;
    try {
      nodes = await options.read();
    } catch (error) {
      return {
        stopped: "error",
        steps,
        ...(lastChoice === undefined ? {} : { choice: lastChoice }),
        ...(lastAnswer === undefined ? {} : { answer: lastAnswer }),
        message: errorMessage(error),
      };
    }
  }
}
