import {
  macroStepSchema,
  stepProblem,
  type MacroDeviceKind,
  type MacroStep,
  type MacroStepKind,
} from "../../../shared/macros.js";

/** Names of all step kinds, in the order the editor offers them. */
export const STEP_KINDS: readonly MacroStepKind[] = [
  "tap",
  "fill",
  "select",
  "press",
  "scroll",
  "open",
  "wait",
  "wait_for_element",
  "assert",
  "checkpoint",
  "helper",
  "macro",
  "type",
  "key",
  "swipe",
  "voice",
  "game",
  "goal",
  "go_to",
  "photo",
  "launch_app",
];

export const STEP_KIND_LABELS: Readonly<Record<MacroStepKind, string>> = {
  tap: "Tap or click",
  fill: "Fill in a field",
  select: "Choose from a list",
  press: "Press a key",
  scroll: "Scroll",
  open: "Open an app or address",
  wait: "Wait",
  wait_for_element: "Wait for an element",
  assert: "Check the screen",
  checkpoint: "Checkpoint",
  helper: "Use a helper",
  macro: "Run another macro",
  type: "Type text",
  key: "Press a phone key",
  swipe: "Swipe",
  voice: "Say out loud",
  game: "Game controls",
  goal: "Reach a goal",
  go_to: "Go to a place",
  photo: "Take a photo",
  launch_app: "Open an app by package",
};

export interface RoleChoice {
  readonly value: string;
  readonly label: string;
}

/** Common roles in plain words, plus whatever role is already set on the step. */
export function roleChoices(current: string): readonly RoleChoice[] {
  const listValue = current === "listbox" ? "listbox" : "combobox";
  const choices: RoleChoice[] = [
    { value: "", label: "Any role" },
    { value: "button", label: "Button" },
    { value: "link", label: "Link" },
    { value: "textbox", label: "Field" },
    { value: "checkbox", label: "Tick box" },
    { value: listValue, label: "List" },
    { value: "tab", label: "Tab" },
    { value: "menuitem", label: "Menu entry" },
  ];
  if (current !== "" && !choices.some((choice) => choice.value === current)) {
    return [...choices, { value: current, label: current }];
  }
  return choices;
}

const onSlot = (slotId: string | undefined): { on?: string } => (slotId === undefined ? {} : { on: slotId });

/** A new step of this kind that already works on this device. */
export function defaultStep(kind: MacroStepKind, deviceKind: MacroDeviceKind, slotId?: string): MacroStep {
  const base = buildDefault(kind, deviceKind, slotId);
  return macroStepSchema.parse(base);
}

function buildDefault(kind: MacroStepKind, deviceKind: MacroDeviceKind, slotId: string | undefined): MacroStep {
  const on = onSlot(slotId);
  switch (kind) {
    case "tap":
      return { kind: "tap", target: { role: "button", name: "Button" }, ...on };
    case "fill":
      return { kind: "fill", target: { role: "textbox", name: "Field" }, text: "Text", ...on };
    case "select":
      return { kind: "select", target: { role: "combobox", name: "List" }, option: "Option", ...on };
    case "press":
      return { kind: "press", key: deviceKind === "phone" ? "enter" : "Enter", ...on };
    case "scroll":
      return { kind: "scroll", direction: "down", amount: 1, ...on };
    case "open":
      return { kind: "open", what: "https://example.com", ...on };
    case "wait":
      return { kind: "wait", ms: 500, ...on };
    case "wait_for_element":
      return { kind: "wait_for_element", target: { role: "button", name: "Button" }, ...on };
    case "assert":
      return { kind: "assert", text: "Text", ...on };
    case "checkpoint":
      return { kind: "checkpoint", text: "Text", ...on };
    case "helper":
      return { kind: "helper", do: "Action", ...on };
    case "macro":
      return { kind: "macro", macro: "Macro", ...on };
    case "type":
      return { kind: "type", text: "Text", ...on };
    case "key":
      return { kind: "key", key: "back", ...on };
    case "swipe":
      return {
        kind: "swipe",
        from: { x: 0.5, y: 0.8 },
        to: { x: 0.5, y: 0.2 },
        durationMs: 300,
        ...on,
      };
    case "voice":
      return { kind: "voice", text: "Hey Google, open settings", ...on };
    case "game":
      return { kind: "game", package: "com.example.game", moves: [{ control: "A" }], ...on };
    case "goal":
      return { kind: "goal", goal: "Open the settings", doneWhen: "Settings are on screen", ...on };
    case "go_to":
      return { kind: "go_to", place: "Home", ...on };
    case "photo":
      return { kind: "photo", camera: "back", ...on };
    case "launch_app":
      return { kind: "launch_app", package: "com.example.app", ...on };
  }
}

/** The step kinds `stepProblem` allows for this kind of device. */
export function allowedStepKinds(kind: MacroDeviceKind): MacroStepKind[] {
  return STEP_KINDS.filter((stepKind) => stepProblem(defaultStep(stepKind, kind), kind) === undefined);
}

/** Why a step cannot run on this device, or undefined when it can. */
export function stepEditProblem(step: MacroStep, kind: MacroDeviceKind): string | undefined {
  return stepProblem(step, kind);
}

/** Moves one item up (-1) or down (1), returning a new list. Out of range leaves it unchanged. */
export function moveItem<T>(items: readonly T[], index: number, offset: -1 | 1): readonly T[] {
  const target = index + offset;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return items;
  const next = [...items];
  const current = next[index];
  const other = next[target];
  if (current === undefined || other === undefined) return items;
  next[index] = other;
  next[target] = current;
  return next;
}

export function moveStep(steps: readonly MacroStep[], index: number, offset: -1 | 1): readonly MacroStep[] {
  return moveItem(steps, index, offset);
}

export function removeStep(steps: readonly MacroStep[], index: number): readonly MacroStep[] {
  if (index < 0 || index >= steps.length) return steps;
  return steps.filter((_step, position) => position !== index);
}

/** Replaces one step, or leaves the list as it was when there is no step at the index. */
export function replaceStep(
  steps: readonly MacroStep[],
  index: number,
  step: MacroStep,
): readonly MacroStep[] {
  if (index < 0 || index >= steps.length) return steps;
  return steps.map((item, position) => (position === index ? step : item));
}

/** Adds a step at the end, unless the list is already at the schema's limit. */
export function addStep(steps: readonly MacroStep[], step: MacroStep): readonly MacroStep[] {
  if (steps.length >= 200) return steps;
  return [...steps, step];
}

/** The steps the user kept ticked before saving a draft. */
export function keptDraftSteps(
  steps: readonly MacroStep[],
  unticked: ReadonlySet<number>,
): MacroStep[] {
  return steps.filter((_step, index) => !unticked.has(index));
}

/** Toggles one step in the unticked set, returning a new set. */
export function toggleUnticked(unticked: ReadonlySet<number>, index: number): ReadonlySet<number> {
  const next = new Set(unticked);
  if (next.has(index)) next.delete(index);
  else next.add(index);
  return next;
}
