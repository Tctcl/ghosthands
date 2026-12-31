import type { ActivityEntry } from "../../../shared/agents.js";
import { displayName, isReady, type Device } from "../../../shared/devices.js";
import {
  macroParameterNamesDeep,
  macroSchema,
  type Macro,
  type MacroDeviceChoice,
  type MacroDeviceKind,
  type MacroDeviceSlot,
  type MacroRunProgress,
  type MacroStep,
} from "../../../shared/macros.js";
import { macroStepInstruction } from "../../../shared/rescue.js";
import { scopeCovers, scopeLabel } from "../../../shared/scope.js";
import { describeSchedule, type Schedule, type ScheduleInput } from "../../../shared/schedules.js";
import type { IconName } from "../Icons";

export const MACRO_KIND_LABELS: Readonly<Record<MacroDeviceKind, string>> = {
  phone: "Phone",
  browser: "Browser",
  desktop: "Program",
};

const ANY_KIND_WORDS: Readonly<Record<MacroDeviceKind, string>> = {
  phone: "Any phone",
  browser: "Any browser",
  desktop: "Any program",
};

/** One icon for each kind of device a macro can use. */
export function macroKindIcon(kind: MacroDeviceKind): IconName {
  if (kind === "browser") return "globe";
  if (kind === "desktop") return "monitor";
  return "phone";
}

/** What the selected panel is for: its app, website or program, or the device itself. */
export interface MacroPanelTarget {
  readonly kind: MacroDeviceKind;
  readonly name: string;
  readonly scope?: string | undefined;
}

interface MacroWithDevices {
  readonly devices: readonly MacroDeviceSlot[];
}

/** Whether a macro belongs to the selected panel. One made for certain apps, websites or programs only fits those. */
export function macroFitsTarget(macro: MacroWithDevices, target: MacroPanelTarget): boolean {
  const scoped = macro.devices.some(({ scope }) => scope !== undefined);
  return macro.devices.some(({ kind, scope }) => {
    if (kind !== target.kind) return false;
    if (scope === undefined) return !scoped;
    return target.scope !== undefined && scopeCovers(scope, target.scope);
  });
}

export interface GroupedMacros {
  /** Macros that fit the selected panel, in their original order. */
  readonly forTarget: readonly Macro[];
  /** Everything else, in its original order. */
  readonly other: readonly Macro[];
}

/** Splits macros into those for the selected panel and all the others. */
export function groupMacros(
  macros: readonly Macro[],
  target: MacroPanelTarget | undefined,
): GroupedMacros {
  if (target === undefined) return { forTarget: [], other: [...macros] };
  const forTarget: Macro[] = [];
  const other: Macro[] = [];
  for (const macro of macros) {
    if (macroFitsTarget(macro, target)) forTarget.push(macro);
    else other.push(macro);
  }
  return { forTarget, other };
}

/** Macros whose name, description, kind or scope mentions the search text. */
export function filterMacros(macros: readonly Macro[], query: string): Macro[] {
  const wanted = query.trim().toLowerCase();
  if (wanted === "") return [...macros];
  return macros.filter((macro) => {
    const texts = [
      macro.name,
      macro.about ?? "",
      macro.createdBy,
      ...macro.devices.flatMap((slot) => [slot.scope ?? "", slot.kind, MACRO_KIND_LABELS[slot.kind]]),
    ];
    return texts.some((text) => text.toLowerCase().includes(wanted));
  });
}

/** Where a macro belongs in words: the scopes of its devices, or any device of their kind. */
export function macroWhereText(macro: MacroWithDevices): string {
  if (macro.devices.length === 0) return "No device";
  const places = new Set(macro.devices.map(({ kind, scope }) => (scope === undefined ? ANY_KIND_WORDS[kind] : scopeLabel(scope))));
  return [...places].join(" + ");
}

export function macroStepCountText(count: number): string {
  return `${count} step${count === 1 ? "" : "s"}`;
}

/** The quiet line under a macro's name: where it belongs, its steps, and who made it. */
export function macroQuietLine(macro: {
  readonly devices: readonly MacroDeviceSlot[];
  readonly steps: readonly MacroStep[];
  readonly createdBy: string;
}): string {
  const parts = [macroWhereText(macro), macroStepCountText(macro.steps.length)];
  if (macro.createdBy !== "user") parts.push(`made by ${macro.createdBy}`);
  return parts.join(" · ");
}

/** The distinct kinds of device a macro uses, in the order its devices are listed. */
export function macroDeviceKinds(macro: MacroWithDevices): MacroDeviceKind[] {
  const kinds: MacroDeviceKind[] = [];
  for (const slot of macro.devices) {
    if (!kinds.includes(slot.kind)) kinds.push(slot.kind);
  }
  return kinds;
}

/** The device slot a step belongs to; steps without `on` use the macro's first device. */
export function macroStepDevice(
  macro: MacroWithDevices,
  step: { readonly on?: string | undefined },
): MacroDeviceSlot | undefined {
  const first = macro.devices[0];
  const id = step.on ?? first?.id;
  return macro.devices.find((slot) => slot.id === id) ?? first;
}

/** One device the user can pick for a macro slot when it runs. */
export interface MacroRunCandidate {
  readonly device: string;
  readonly label: string;
  readonly scope?: string | undefined;
  readonly display?: string | undefined;
}

export interface MacroRunPhone {
  readonly serial: string;
  readonly name: string;
  readonly display?: string | undefined;
}

export interface MacroRunSession {
  readonly id: string;
  readonly name: string;
  readonly scope?: string | undefined;
}

/** What the window knows about ready devices, so it can pick devices for a run. */
export interface MacroRunContext {
  readonly selectedTarget?: MacroPanelTarget | undefined;
  readonly selectedDeviceKey?: string | undefined;
  readonly selectedDisplay?: string | undefined;
  readonly phones: readonly MacroRunPhone[];
  readonly browsers: readonly MacroRunSession[];
  readonly apps: readonly MacroRunSession[];
  readonly savedSessions: readonly string[];
}

export interface MacroSlotPlan {
  readonly slot: MacroDeviceSlot;
  readonly candidates: readonly MacroRunCandidate[];
  /** Chosen without asking: the selected panel when it fits, or the only device that fits. */
  readonly choice?: MacroDeviceChoice | undefined;
  readonly needsChoice: boolean;
  readonly problem?: string | undefined;
}

export interface MacroRunPlan {
  readonly slots: readonly MacroSlotPlan[];
  /** Blank names ({{name}}) to ask for before the run. */
  readonly blanks: readonly string[];
  readonly needsPrompt: boolean;
  /** Why the run cannot start, when no device fits a slot. */
  readonly problem?: string | undefined;
}

function targetFitsSlot(target: MacroPanelTarget, slot: MacroDeviceSlot): boolean {
  if (target.kind !== slot.kind) return false;
  if (slot.scope === undefined) return true;
  return target.scope !== undefined && scopeCovers(slot.scope, target.scope);
}

function candidateFitsSlot(slot: MacroDeviceSlot, candidate: MacroRunCandidate): boolean {
  if (slot.scope === undefined) return true;
  // Saved sessions, an empty browser and a phone device carry no website or app of their own.
  if (candidate.scope === undefined) return true;
  return scopeCovers(slot.scope, candidate.scope);
}

function candidatesForSlot(slot: MacroDeviceSlot, context: MacroRunContext): MacroRunCandidate[] {
  if (slot.kind === "phone") {
    return context.phones.map((phone) => ({
      device: phone.serial,
      label: phone.name,
      ...(phone.display === undefined ? {} : { display: phone.display }),
    }));
  }
  if (slot.kind === "browser") {
    return [
      ...context.browsers.map((browser) => ({
        device: browser.id,
        label: browser.name,
        ...(browser.scope === undefined ? {} : { scope: browser.scope }),
      })),
      { device: "new", label: "Empty browser" },
      ...context.savedSessions.map((name) => ({ device: `saved:${name}`, label: `Saved session: ${name}` })),
    ];
  }
  return context.apps.map((app) => ({
    device: app.id,
    label: app.name,
    ...(app.scope === undefined ? {} : { scope: app.scope }),
  }));
}

function choiceFor(slot: MacroDeviceSlot, candidate: MacroRunCandidate): MacroDeviceChoice {
  return {
    slot: slot.id,
    device: candidate.device,
    ...(candidate.display === undefined ? {} : { display: candidate.display }),
  };
}

function noDeviceProblem(slot: MacroDeviceSlot): string {
  if (slot.kind === "phone") return "Connect a phone first, then run this macro.";
  if (slot.kind === "browser") return "No browser fits this macro yet.";
  if (slot.scope !== undefined) return `Open ${scopeLabel(slot.scope)} first, then run this macro.`;
  return "Open the program first, then run this macro.";
}

/** The macro a "run another macro" step means: by id, or by name in any case. */
export function findMacro(macros: readonly Macro[], reference: string): Macro | undefined {
  const wanted = reference.trim().toLowerCase();
  return macros.find(({ id }) => id === reference) ?? macros.find(({ name }) => name.trim().toLowerCase() === wanted);
}

/** Works out which devices run on their own and which need the user to pick one. */
export function planMacroRun(
  macro: MacroWithDevices & { readonly id?: string | undefined; readonly steps: readonly MacroStep[] },
  context: MacroRunContext,
  find: (reference: string) => Macro | undefined = () => undefined,
): MacroRunPlan {
  const slots: MacroSlotPlan[] = [];
  for (const slot of macro.devices) {
    const candidates = candidatesForSlot(slot, context).filter((candidate) => candidateFitsSlot(slot, candidate));
    if (candidates.length === 0) {
      slots.push({ slot, candidates, needsChoice: false, problem: noDeviceProblem(slot) });
      continue;
    }
    let selectedCandidate: MacroRunCandidate | undefined;
    const target = context.selectedTarget;
    const selectedKey = context.selectedDeviceKey;
    if (target !== undefined && selectedKey !== undefined && targetFitsSlot(target, slot)) {
      selectedCandidate = candidates.find((candidate) => candidate.device === selectedKey);
    }
    const onlyCandidate = candidates.length === 1 ? candidates[0] : undefined;
    const chosen = selectedCandidate ?? onlyCandidate;
    if (chosen !== undefined) {
      slots.push({ slot, candidates, choice: choiceFor(slot, chosen), needsChoice: false });
    } else {
      slots.push({ slot, candidates, needsChoice: true });
    }
  }
  const blanks = macroParameterNamesDeep(macro, find);
  const firstProblem = slots.find((slot) => slot.problem !== undefined)?.problem;
  return {
    slots,
    blanks,
    needsPrompt: slots.some((slot) => slot.needsChoice) || blanks.length > 0,
    ...(firstProblem === undefined ? {} : { problem: firstProblem }),
  };
}

export type MacroRunChoiceResult =
  | { readonly ok: true; readonly devices: readonly MacroDeviceChoice[] }
  | { readonly ok: false; readonly error: string };

/** Builds the one choice per slot that startMacro expects from the user's picks. */
export function resolveRunChoices(
  plan: MacroRunPlan,
  selections: Readonly<Record<string, string>>,
): MacroRunChoiceResult {
  const devices: MacroDeviceChoice[] = [];
  for (const slotPlan of plan.slots) {
    if (slotPlan.choice !== undefined) {
      devices.push(slotPlan.choice);
      continue;
    }
    const chosen = selections[slotPlan.slot.id];
    const candidate = slotPlan.candidates.find((item) => item.device === chosen);
    if (candidate === undefined) {
      return { ok: false, error: `Choose a ${MACRO_KIND_LABELS[slotPlan.slot.kind].toLowerCase()} for ${slotPlan.slot.id}.` };
    }
    devices.push(choiceFor(slotPlan.slot, candidate));
  }
  return { ok: true, devices };
}

/** Whether a blank name looks like a password or another secret, so the field hides its text. */
export function isPasswordLikeName(name: string): boolean {
  return (
    /pass(word|phrase|code|wort)|pwd|secret|token|api[-_ ]?key|one[-_ ]?time/i.test(name) || /(^|[_-])(pass|pin|code|cvv|cvc|otp)\d*($|[_-])/i.test(name)
  );
}

/** A blank's name in words: text_input becomes "Text input". */
export function blankLabel(name: string): string {
  const words = name.replace(/[_-]+/g, " ").trim();
  return words === "" ? name : words.charAt(0).toUpperCase() + words.slice(1);
}

/** Where a run goes when the user has nothing to pick, such as "Pixel 7 Pro and shop.example". */
export function chosenPlaces(plan: MacroRunPlan): string {
  const names = plan.slots.flatMap(({ choice, candidates }) => {
    const label = candidates.find(({ device }) => device === choice?.device)?.label;
    return label === undefined ? [] : [label];
  });
  return names.join(" and ");
}

/** The blanks that still need a value before a run can start. */
export function missingBlanks(blanks: readonly string[], params: Readonly<Record<string, string>>): string[] {
  return blanks.filter((name) => (params[name] ?? "").trim() === "");
}

/** When plain numbers are enough: 500 ms -> "0.5 s", 1000 ms -> "1 s". */
export function waitWords(ms: number): string {
  const seconds = ms / 1000;
  return `${Number(seconds.toFixed(3))} s`;
}

/** One step in the panel's words: device-aware and with waits in seconds. */
export function panelStepInstruction(step: MacroStep, deviceKind: MacroDeviceKind): string {
  if (step.kind === "wait") return `Wait ${waitWords(step.ms)}.`;
  return macroStepInstruction(step, deviceKind);
}

export type StepTextPart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "blank"; readonly name: string };

/** Splits a step instruction into plain text and named blanks, for drawing blanks as chips. */
export function splitBlanks(text: string): StepTextPart[] {
  const parts: StepTextPart[] = [];
  let at = 0;
  for (const match of text.matchAll(/\{\{\s*([A-Za-z0-9_-]+)\s*\}\}/g)) {
    const start = match.index ?? 0;
    if (start > at) parts.push({ kind: "text", text: text.slice(at, start) });
    const name = match[1];
    if (name !== undefined) parts.push({ kind: "blank", name });
    at = start + match[0].length;
  }
  if (at < text.length) parts.push({ kind: "text", text: text.slice(at) });
  if (parts.length === 0) return [{ kind: "text", text }];
  // A blank that is the whole quoted text reads better without the quotes around the chip.
  const adjusted: StepTextPart[] = parts.map((part) => ({ ...part }));
  for (let index = 1; index < adjusted.length - 1; index += 1) {
    const current = adjusted[index];
    if (current?.kind !== "blank") continue;
    const previous = adjusted[index - 1];
    const next = adjusted[index + 1];
    if (
      previous?.kind === "text" &&
      next?.kind === "text" &&
      previous.text.endsWith('"') &&
      next.text.startsWith('"')
    ) {
      adjusted[index - 1] = { kind: "text", text: previous.text.slice(0, -1) };
      adjusted[index + 1] = { kind: "text", text: next.text.slice(1) };
    }
  }
  return adjusted.filter((part) => part.kind === "blank" || part.text !== "");
}

export function runInstructionAt(
  macro: { readonly steps: readonly MacroStep[]; readonly devices?: readonly MacroDeviceSlot[] } | undefined,
  step: number,
): string | undefined {
  const instruction = macro?.steps[Math.max(0, step - 1)];
  if (instruction === undefined) return undefined;
  const slot = macro?.devices === undefined ? undefined : macroStepDevice({ devices: macro.devices }, instruction);
  const kind = slot?.kind ?? "phone";
  return panelStepInstruction(instruction, kind).replace(/\.$/, "");
}

/** What a running or finished macro says in one plain line. */
export function runProgressLine(
  run: Pick<MacroRunProgress, "state" | "step" | "totalSteps" | "error">,
  macro?: { readonly steps: readonly MacroStep[]; readonly devices?: readonly MacroDeviceSlot[] } | undefined,
): string {
  if (run.state === "done") return "Done.";
  if (run.state === "stopped") return "Stopped.";
  const total = Math.max(1, run.totalSteps);
  const step = Math.min(Math.max(1, run.step), total);
  const instruction = runInstructionAt(macro, step);
  if (run.state === "running") {
    return instruction === undefined ? `Step ${step} of ${total}` : `Step ${step} of ${total}: ${instruction}`;
  }
  const what = instruction ?? "A step";
  const sentence = /[.!?]$/.test(what) ? what : `${what}.`;
  const reason = run.error === undefined || run.error.trim() === "" ? "It stopped without a reason." : run.error.trim();
  return `Step ${step} of ${total} failed: ${sentence} ${reason}`;
}

export function runProgressPercent(run: Pick<MacroRunProgress, "state" | "step" | "totalSteps">): number {
  if (run.state === "done") return 100;
  if (run.totalSteps <= 0) return 0;
  return Math.round(Math.min(1, Math.max(0, run.step / run.totalSteps)) * 100);
}

/** 0-based index of the step that failed, when the macro still has that step. */
export function failedStepIndex(
  run: Pick<MacroRunProgress, "state" | "step">,
  macro: { readonly steps: readonly MacroStep[] },
): number | undefined {
  if (run.state !== "failed") return undefined;
  const index = run.step - 1;
  return index >= 0 && index < macro.steps.length ? index : undefined;
}

/** First reason a macro cannot be saved, in plain words, or undefined when it is valid. */
export function macroSchemaProblem(macroLike: unknown): string | undefined {
  const parsed = macroSchema.safeParse(macroLike);
  if (parsed.success) return undefined;
  const issue = parsed.error.issues[0];
  if (issue === undefined) return "The macro is not valid.";
  return issue.message;
}

/** Plain names of the devices a schedule runs on, for one quiet line. */
export function scheduleDeviceLine(
  schedule: Pick<Schedule, "serials" | "devices">,
  macro: { readonly devices: readonly MacroDeviceSlot[] },
  nameForSerial: (serial: string) => string,
): string {
  if (schedule.devices !== undefined && schedule.devices.length > 0) {
    return schedule.devices
      .map((choice) => {
        const slot = macro.devices.find((item) => item.id === choice.slot);
        if (slot?.kind === "browser") {
          if (choice.device === "new") return "Empty browser";
          if (choice.device.startsWith("saved:")) return `Saved session: ${choice.device.slice("saved:".length)}`;
          return "A browser that was closed";
        }
        if (slot?.kind === "desktop") return "A program that was closed";
        return nameForSerial(choice.device);
      })
      .join(", ");
  }
  return schedule.serials.map((serial) => nameForSerial(serial)).join(", ");
}

/** True when a schedule names a browser or program whose id cannot be used again. */
export function scheduleUnavailable(
  schedule: Pick<Schedule, "devices">,
  macro: { readonly devices: readonly MacroDeviceSlot[] },
): boolean {
  if (schedule.devices === undefined) return false;
  return schedule.devices.some((choice) => {
    const slot = macro.devices.find((item) => item.id === choice.slot);
    if (slot === undefined) return true;
    if (slot.kind === "browser") return choice.device !== "new" && !choice.device.startsWith("saved:");
    return slot.kind === "desktop";
  });
}

/** Why an old schedule cannot be switched on again, in words for its switch tooltip. */
export function scheduleUnavailableTitle(
  schedule: Pick<Schedule, "devices">,
  macro: { readonly devices: readonly MacroDeviceSlot[] },
): string {
  const choice = schedule.devices?.find((candidate) => {
    const slot = macro.devices.find((item) => item.id === candidate.slot);
    if (slot === undefined) return true;
    if (slot.kind === "browser") return candidate.device !== "new" && !candidate.device.startsWith("saved:");
    return slot.kind === "desktop";
  });
  const slot = choice === undefined ? undefined : macro.devices.find((item) => item.id === choice.slot);
  if (slot?.kind === "desktop") return "This program was closed. It can't be switched on again.";
  if (slot?.kind === "browser") return "This browser was closed. It can't be switched on again.";
  return "This device was closed. It can't be switched on again.";
}

/** One plain line for a saved schedule, such as "Daily at 09:00 on Pixel 7 Pro". */
export function scheduleLine(
  schedule: Schedule,
  macro: { readonly devices: readonly MacroDeviceSlot[] },
  nameForSerial: (serial: string) => string,
): string {
  const when = describeSchedule(schedule);
  const names = scheduleDeviceLine(schedule, macro, nameForSerial);
  return names === "" ? when : `${when} on ${names}`;
}

/** Preselects a slot's only choice when there is just one. */
export function defaultScheduleSelection(options: readonly { readonly value: string }[]): string[] {
  const only = options.length === 1 ? options[0] : undefined;
  return only === undefined ? [] : [only.value];
}

/** The schedules to create for the ticked and chosen devices, one per combination. */
export function scheduleInputsFor(
  macro: { readonly id: string; readonly devices: readonly MacroDeviceSlot[] },
  selections: Readonly<Record<string, readonly string[]>>,
  timing:
    | { readonly mode: "daily"; readonly time: string }
    | { readonly mode: "interval"; readonly everyMinutes: number },
): ScheduleInput[] {
  const lists = macro.devices.map((slot) => selections[slot.id] ?? []);
  if (lists.length === 0 || lists.some((list) => list.length === 0)) return [];
  const base =
    timing.mode === "daily"
      ? { macroId: macro.id, mode: "daily" as const, time: timing.time }
      : { macroId: macro.id, mode: "interval" as const, everyMinutes: timing.everyMinutes };
  const legacyPhone = macro.devices.length === 1 && macro.devices[0]?.kind === "phone";
  if (legacyPhone) return [{ ...base, serials: [...(lists[0] ?? [])] }];
  let combinations: string[][] = [[]];
  for (const list of lists) {
    combinations = combinations.flatMap((combination) => list.map((value) => [...combination, value]));
  }
  if (combinations.length > 32) combinations = combinations.slice(0, 32);
  return combinations.map((values) => {
    const devices = macro.devices.flatMap((slot, index) => {
      const device = values[index];
      return device === undefined || device === "" ? [] : [{ slot: slot.id, device }];
    });
    return { ...base, serials: [], devices };
  });
}



function schedulesFor(macroId: string, schedules: readonly Schedule[]): Schedule[] {
  return schedules.filter((schedule) => schedule.macroId === macroId);
}

/** Plain-words summary of when a macro runs, or "No schedule". */
export function macroScheduleText(macroId: string, schedules: readonly Schedule[]): string {
  const matching = schedulesFor(macroId, schedules);
  const first = matching[0];
  if (first === undefined) return "No schedule";
  const text = describeSchedule(first);
  return matching.length === 1 ? text : `${text} +${matching.length - 1} more`;
}

export interface MacroDeviceInfo {
  readonly serial: string | undefined;
  readonly label: string;
}

/** The phone chip on a macro card: the first scheduled phone, or Any phone. */
export function macroDeviceInfo(
  macroId: string,
  schedules: readonly Schedule[],
  devices: readonly Device[],
): MacroDeviceInfo {
  const schedule = schedulesFor(macroId, schedules).find((entry) => entry.serials.length > 0);
  const serial = schedule?.serials[0];
  if (serial === undefined) return { serial: undefined, label: "Any phone" };
  const device = devices.find((item) => item.serial === serial);
  return { serial, label: device === undefined ? serial : displayName(device) };
}

/** The ready serial a Run button should use: a ready scheduled device, else any ready device. */
export function runSerialForMacro(
  macroId: string,
  schedules: readonly Schedule[],
  devices: readonly Device[],
): string | undefined {
  const ready = devices.filter(isReady);
  for (const schedule of schedulesFor(macroId, schedules)) {
    for (const serial of schedule.serials) {
      if (ready.some((device) => device.serial === serial)) return serial;
    }
  }
  return ready[0]?.serial;
}

/** The newest recorded run of this macro in the window's activity, if any. */
export function lastMacroRun(macro: Pick<Macro, "name">, activity: readonly ActivityEntry[]): ActivityEntry | undefined {
  const wanted = `ran macro ${macro.name}`.toLowerCase();
  return activity.find(
    (entry) => entry.tool === "run_macro" && entry.summary.trim().toLowerCase() === wanted,
  );
}

/** Short relative time and result for a last-run line. */
export function describeLastRun(entry: Pick<ActivityEntry, "time" | "ok">, now: number): string {
  const at = Date.parse(entry.time);
  const result = entry.ok ? "ok" : "failed";
  if (Number.isNaN(at)) return result;
  const diff = Math.max(0, now - at);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return `just now · ${result}`;
  if (minutes < 60) return `${minutes} min ago · ${result}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago · ${result}`;
  return `${Math.floor(hours / 24)} d ago · ${result}`;
}
