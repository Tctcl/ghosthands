import { isNotAWay } from "../adapters/maps.js";
import { riskyButton, riskyTapAt } from "../agents/risky.js";
import type { UiNode } from "../ui-tree.js";
import type { PickerAction, PickerChoice } from "./choices.js";

/** Coming back to a screen is fine while something there is untried, but not for ever. */
export const MAX_RETURNS = 4;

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

/** Why a choice is not offered, or undefined when it is. */
export function leftOutReason(
  choice: PickerChoice,
  wanted: WantedSwitch | undefined,
): "code_checks_done" | "switch_not_asked_for" | undefined {
  if (choice.action.kind === "done") return "code_checks_done";
  if (isUnaskedSwitch(choice, wanted)) return "switch_not_asked_for";
  return undefined;
}

/**
 * The choices a model gets to see. "Done" is left out: isDone already said no, and small models say
 * it far too early. Switches nobody asked for are left out as well.
 */
export function offeredChoices(choices: readonly PickerChoice[], wanted: WantedSwitch | undefined): PickerChoice[] {
  return numbered(choices.filter((choice) => leftOutReason(choice, wanted) === undefined));
}

/** Numbers choices from 1 again after filtering. */
export function numbered(choices: readonly PickerChoice[]): PickerChoice[] {
  return choices.map((choice, index) => ({ ...choice, number: index + 1 }));
}

/** The same screen by what can be done on it, so a changed clock doesn't make it a new one. */
export function placeKey(choices: readonly PickerChoice[]): string {
  return JSON.stringify(
    choices.map((choice) => [choice.text, "target" in choice.action ? choice.action.target.packageName : ""]),
  );
}
