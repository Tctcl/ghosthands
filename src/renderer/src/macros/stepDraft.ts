import {
  macroStepSchema,
  stepProblem,
  type MacroDeviceKind,
  type MacroStep,
  type MacroTarget,
} from "../../../shared/macros.js";

export interface StepDraftMove {
  readonly control: string;
  readonly direction: string;
  readonly holdMs: string;
  readonly startMs: string;
}

/** All editable fields of a step as text, so half-typed values can stay in the form. */
export interface StepDraft {
  readonly on: string;
  readonly retries: string;
  readonly timeoutMs: string;
  readonly role: string;
  readonly name: string;
  readonly targetText: string;
  readonly text: string;
  readonly desc: string;
  readonly resourceId: string;
  readonly className: string;
  readonly posX: string;
  readonly posY: string;
  readonly fromX: string;
  readonly fromY: string;
  readonly toX: string;
  readonly toY: string;
  readonly durationMs: string;
  readonly how: string;
  readonly allowPositionFallback: boolean;
  readonly option: string;
  readonly key: string;
  readonly direction: string;
  readonly amount: string;
  readonly what: string;
  readonly do: string;
  readonly when: string;
  readonly goal: string;
  readonly doneWhen: string;
  readonly place: string;
  readonly camera: string;
  readonly lens: string;
  readonly macro: string;
  readonly ms: string;
  readonly packageName: string;
  readonly alt: boolean;
  readonly ctrl: boolean;
  readonly shift: boolean;
  readonly moves: readonly StepDraftMove[];
}

export type StepDraftResult =
  | { readonly ok: true; readonly step: MacroStep }
  | { readonly ok: false; readonly problem: string };

function percent(value: number): string {
  return String(Math.round(value * 10_000) / 100);
}

function baseDraft(): StepDraft {
  return {
    on: "",
    retries: "",
    timeoutMs: "",
    role: "",
    name: "",
    targetText: "",
    text: "",
    desc: "",
    resourceId: "",
    className: "",
    posX: "",
    posY: "",
    fromX: "",
    fromY: "",
    toX: "",
    toY: "",
    durationMs: "300",
    how: "",
    allowPositionFallback: false,
    option: "",
    key: "",
    direction: "down",
    amount: "1",
    what: "",
    do: "",
    when: "",
    goal: "",
    doneWhen: "",
    place: "",
    camera: "back",
    lens: "",
    macro: "",
    ms: "500",
    packageName: "",
    alt: false,
    ctrl: false,
    shift: false,
    moves: [],
  };
}

function targetDraft(from: MacroTarget | undefined): Partial<StepDraft> {
  if (from === undefined) return {};
  return {
    role: from.role ?? "",
    name: from.name ?? "",
    targetText: from.text ?? "",
    desc: from.desc ?? "",
    resourceId: from.resourceId ?? "",
    className: from.className ?? "",
  };
}

/** Reads a saved step into editable text fields. */
export function draftFromStep(step: MacroStep, defaultOn?: string): StepDraft {
  const base = baseDraft();
  const target = targetDraft;
  const common: Partial<StepDraft> = {
    on: step.on ?? defaultOn ?? "",
    retries: step.retries === undefined ? "" : String(step.retries),
    timeoutMs: step.timeoutMs === undefined ? "" : String(step.timeoutMs),
  };
  switch (step.kind) {
    case "tap":
      return {
        ...base,
        ...common,
        ...target(step.target),
        posX: step.position === undefined ? "" : percent(step.position.x),
        posY: step.position === undefined ? "" : percent(step.position.y),
        how: step.how ?? "",
        allowPositionFallback: step.allowPositionFallback === true,
      };
    case "swipe":
      return {
        ...base,
        ...common,
        ...target(step.target),
        fromX: percent(step.from.x),
        fromY: percent(step.from.y),
        toX: percent(step.to.x),
        toY: percent(step.to.y),
        durationMs: String(step.durationMs),
        allowPositionFallback: step.allowPositionFallback === true,
      };
    case "type":
    case "checkpoint":
    case "voice":
      return { ...base, ...common, text: step.text };
    case "key":
      return {
        ...base,
        ...common,
        key: step.key,
        alt: step.modifiers?.alt === true,
        ctrl: step.modifiers?.ctrl === true,
        shift: step.modifiers?.shift === true,
      };
    case "wait":
      return { ...base, ...common, ms: String(step.ms) };
    case "launch_app":
      return { ...base, ...common, packageName: step.package };
    case "wait_for_element":
      return { ...base, ...common, ...target(step.target) };
    case "assert":
      return { ...base, ...common, ...target(step.target), text: step.text ?? "" };
    case "game":
      return {
        ...base,
        ...common,
        packageName: step.package,
        moves: step.moves.map((move) => ({
          control: move.control,
          direction: typeof move.direction === "string" ? move.direction : "",
          holdMs: move.holdMs === undefined ? "" : String(move.holdMs),
          startMs: move.startMs === undefined ? "" : String(move.startMs),
        })),
      };
    case "fill":
      return { ...base, ...common, ...target(step.target), text: step.text };
    case "select":
      return { ...base, ...common, ...target(step.target), option: step.option };
    case "press":
      return { ...base, ...common, key: step.key };
    case "scroll":
      return { ...base, ...common, direction: step.direction, amount: String(step.amount) };
    case "open":
      return { ...base, ...common, what: step.what };
    case "helper":
      return { ...base, ...common, do: step.do, when: step.when ?? "" };
    case "goal":
      return { ...base, ...common, goal: step.goal, doneWhen: step.doneWhen };
    case "go_to":
      return { ...base, ...common, place: step.place };
    case "photo":
      return { ...base, ...common, camera: step.camera, lens: step.lens ?? "" };
    case "macro":
      return { ...base, ...common, macro: step.macro };
  }
}

function targetValue(draft: StepDraft): Record<string, string> | undefined {
  const target: Record<string, string> = {};
  if (draft.role !== "") target["role"] = draft.role;
  if (draft.name !== "") target["name"] = draft.name;
  if (draft.targetText !== "" && draft.targetText.trim() !== "") target["text"] = draft.targetText;
  if (draft.desc !== "" && draft.desc.trim() !== "") target["desc"] = draft.desc;
  if (draft.resourceId !== "") target["resourceId"] = draft.resourceId;
  if (draft.className !== "") target["className"] = draft.className;
  return Object.keys(target).length === 0 ? undefined : target;
}

type NumberResult =
  | { readonly ok: true; readonly value: number | undefined }
  | { readonly ok: false; readonly problem: string };

function optionalNumber(raw: string, label: string, min: number, max: number, integer = false): NumberResult {
  const trimmed = raw.trim();
  if (trimmed === "") return { ok: true, value: undefined };
  const value = Number(trimmed);
  if (!Number.isFinite(value) || (integer && !Number.isInteger(value)) || value < min || value > max) {
    const kind = integer ? "whole number" : "number";
    return { ok: false, problem: `${label} must be a ${kind} from ${min} to ${max}.` };
  }
  return { ok: true, value };
}

function requiredNumber(raw: string, label: string, min: number, max: number, integer = false): NumberResult {
  if (raw.trim() === "") return { ok: false, problem: `Enter ${label.toLowerCase()}.` };
  const result = optionalNumber(raw, label, min, max, integer);
  if (!result.ok) return result;
  if (result.value === undefined) return { ok: false, problem: `Enter ${label.toLowerCase()}.` };
  return result;
}

function fraction(raw: string, label: string): NumberResult {
  const result = requiredNumber(raw, label, 0, 100, false);
  if (!result.ok) return result;
  return { ok: true, value: result.value === undefined ? undefined : result.value / 100 };
}

function addOptions(candidate: Record<string, unknown>, draft: StepDraft): string | undefined {
  if (draft.on.trim() !== "") candidate["on"] = draft.on.trim();
  const retries = optionalNumber(draft.retries, "Retries", 0, 10, true);
  if (!retries.ok) return retries.problem;
  if (retries.value !== undefined) candidate["retries"] = retries.value;
  const timeout = optionalNumber(draft.timeoutMs, "Timeout", 1, 300_000, true);
  if (!timeout.ok) return timeout.problem;
  if (timeout.value !== undefined) candidate["timeoutMs"] = timeout.value;
  return undefined;
}

function point(x: string, y: string, label: string): { ok: true; value: { x: number; y: number } } | { ok: false; problem: string } {
  const xValue = fraction(x, `${label} X`);
  if (!xValue.ok) return xValue;
  const yValue = fraction(y, `${label} Y`);
  if (!yValue.ok) return yValue;
  if (xValue.value === undefined || yValue.value === undefined) {
    return { ok: false, problem: `Enter ${label.toLowerCase()} X and Y.` };
  }
  return { ok: true, value: { x: xValue.value, y: yValue.value } };
}

/** Validates the editable fields and turns them into a saved step, or says what is wrong. */
export function stepFromDraft(step: MacroStep, draft: StepDraft, deviceKind: MacroDeviceKind): StepDraftResult {
  const candidate: Record<string, unknown> = { kind: step.kind };
  const optionProblem = addOptions(candidate, draft);
  if (optionProblem !== undefined) return { ok: false, problem: optionProblem };
  const target = targetValue(draft);

  switch (step.kind) {
    case "tap": {
      if (target !== undefined) candidate["target"] = target;
      if (draft.how !== "") candidate["how"] = draft.how;
      if (draft.allowPositionFallback) candidate["allowPositionFallback"] = true;
      if (draft.posX.trim() !== "" || draft.posY.trim() !== "") {
        const position = point(draft.posX, draft.posY, "Position");
        if (!position.ok) return position;
        candidate["position"] = position.value;
      }
      break;
    }
    case "swipe": {
      if (target !== undefined) candidate["target"] = target;
      if (draft.allowPositionFallback) candidate["allowPositionFallback"] = true;
      const from = point(draft.fromX, draft.fromY, "Start");
      if (!from.ok) return from;
      const to = point(draft.toX, draft.toY, "End");
      if (!to.ok) return to;
      const duration = requiredNumber(draft.durationMs, "Duration", 50, 10_000, true);
      if (!duration.ok) return duration;
      candidate["from"] = from.value;
      candidate["to"] = to.value;
      candidate["durationMs"] = duration.value;
      break;
    }
    case "fill": {
      if (target === undefined) return { ok: false, problem: "Name the element to fill in." };
      candidate["target"] = target;
      candidate["text"] = draft.text;
      break;
    }
    case "select": {
      if (target === undefined) return { ok: false, problem: "Name the element to choose from." };
      if (draft.option.trim() === "") return { ok: false, problem: "Enter the option to choose." };
      candidate["target"] = target;
      candidate["option"] = draft.option;
      break;
    }
    case "press": {
      if (draft.key.trim() === "") return { ok: false, problem: "Enter a key to press." };
      candidate["key"] = draft.key.trim();
      break;
    }
    case "scroll": {
      const amount = requiredNumber(draft.amount, "Amount", 0.1, 20, false);
      if (!amount.ok) return amount;
      candidate["direction"] = draft.direction;
      candidate["amount"] = amount.value;
      break;
    }
    case "open": {
      if (draft.what.trim() === "") return { ok: false, problem: "Enter an app, address or program to open." };
      candidate["what"] = draft.what;
      break;
    }
    case "helper": {
      if (draft.do.trim() === "") return { ok: false, problem: "Enter what the helper should do." };
      candidate["do"] = draft.do;
      if (draft.when.trim() !== "") candidate["when"] = draft.when;
      break;
    }
    case "goal": {
      if (draft.goal.trim() === "") return { ok: false, problem: "Enter the goal." };
      if (draft.doneWhen.trim() === "") return { ok: false, problem: "Enter what shows the goal is done." };
      candidate["goal"] = draft.goal;
      candidate["doneWhen"] = draft.doneWhen;
      break;
    }
    case "go_to": {
      if (draft.place.trim() === "") return { ok: false, problem: "Enter the place to go to." };
      candidate["place"] = draft.place;
      break;
    }
    case "photo": {
      candidate["camera"] = draft.camera;
      if (draft.lens.trim() !== "") candidate["lens"] = draft.lens;
      break;
    }
    case "macro": {
      if (draft.macro.trim() === "") return { ok: false, problem: "Enter the name of the macro to run." };
      candidate["macro"] = draft.macro;
      break;
    }
    case "type": {
      if (draft.text === "") return { ok: false, problem: "Enter the text to type." };
      candidate["text"] = draft.text;
      break;
    }
    case "key": {
      candidate["key"] = draft.key;
      const modifiers: Record<string, boolean> = {};
      if (draft.alt) modifiers["alt"] = true;
      if (draft.ctrl) modifiers["ctrl"] = true;
      if (draft.shift) modifiers["shift"] = true;
      if (Object.keys(modifiers).length > 0) candidate["modifiers"] = modifiers;
      break;
    }
    case "voice":
    case "checkpoint": {
      if (draft.text.trim() === "") {
        return {
          ok: false,
          problem: step.kind === "voice" ? "Enter what to say out loud." : "Enter the text to check for.",
        };
      }
      candidate["text"] = draft.text;
      break;
    }
    case "wait": {
      const ms = requiredNumber(draft.ms, "Wait time", 1, 60_000, true);
      if (!ms.ok) return ms;
      candidate["ms"] = ms.value;
      break;
    }
    case "launch_app": {
      if (draft.packageName.trim() === "") return { ok: false, problem: "Enter the app's package name." };
      candidate["package"] = draft.packageName.trim();
      break;
    }
    case "wait_for_element": {
      if (target === undefined) return { ok: false, problem: "Name the element to wait for." };
      candidate["target"] = target;
      break;
    }
    case "assert": {
      if (target !== undefined) candidate["target"] = target;
      if (draft.text.trim() !== "") candidate["text"] = draft.text;
      break;
    }
    case "game": {
      if (draft.packageName.trim() === "") return { ok: false, problem: "Enter the game's package name." };
      const moves: Record<string, unknown>[] = [];
      for (const move of draft.moves) {
        if (move.control.trim() === "") continue;
        const item: Record<string, unknown> = { control: move.control.trim() };
        if (move.direction !== "") item["direction"] = move.direction;
        const hold = optionalNumber(move.holdMs, "Hold time", 30, 30_000, true);
        if (!hold.ok) return hold;
        if (hold.value !== undefined) item["holdMs"] = hold.value;
        const start = optionalNumber(move.startMs, "Start time", 0, 30_000, true);
        if (!start.ok) return start;
        if (start.value !== undefined) item["startMs"] = start.value;
        moves.push(item);
      }
      if (moves.length === 0) return { ok: false, problem: "Add at least one move." };
      candidate["package"] = draft.packageName.trim();
      candidate["moves"] = moves;
      break;
    }
  }

  const parsed = macroStepSchema.safeParse(candidate);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, problem: issue?.message ?? "This step is not valid yet." };
  }
  const problem = stepProblem(parsed.data, deviceKind);
  if (problem !== undefined) return { ok: false, problem };
  return { ok: true, step: parsed.data };
}
