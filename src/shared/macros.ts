import { z } from "zod";
import { gameMoveListSchema } from "./game-play.js";
import type { Point, Size } from "./geometry.js";
import { canonicalScope } from "./scope.js";

/** Version written into every macro file. */
export const MACRO_SCHEMA_VERSION = 2 as const;

/** The kinds of device a macro can use. */
export const MACRO_DEVICE_KINDS = ["phone", "browser", "desktop"] as const;
export type MacroDeviceKind = (typeof MACRO_DEVICE_KINDS)[number];

const deviceSlotSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,30}$/, "a short name such as phone or shop-tab");

/** One device a macro uses. Which one it really is gets chosen when the macro starts. */
export const macroDeviceSchema = z
  .object({
    id: deviceSlotSchema,
    kind: z.enum(MACRO_DEVICE_KINDS),
    /** The app, website or program it is for, such as web:example.com. */
    scope: z
      .string()
      .max(300)
      .refine((value) => canonicalScope(value) !== undefined, { message: "a scope such as web:example.com" })
      .optional(),
  })
  .strict();
export type MacroDeviceSlot = z.infer<typeof macroDeviceSchema>;

export const DEFAULT_MACRO_DEVICES: readonly MacroDeviceSlot[] = [{ id: "phone", kind: "phone" }];

/** Android keys a macro step may press. */
export const MACRO_KEYS = [
  "back",
  "home",
  "recents",
  "enter",
  "backspace",
  "delete",
  "tab",
  "escape",
  "up",
  "down",
  "left",
  "right",
  "page_up",
  "page_down",
  "move_home",
  "move_end",
  "search",
  "menu",
] as const;
export type MacroKey = (typeof MACRO_KEYS)[number];

/** Android key codes for MACRO_KEYS, matching the hub's AGENT_KEYS. */
export const MACRO_KEY_CODES: Readonly<Record<MacroKey, number>> = {
  back: 4,
  home: 3,
  recents: 187,
  enter: 66,
  backspace: 67,
  delete: 112,
  tab: 61,
  escape: 111,
  up: 19,
  down: 20,
  left: 21,
  right: 22,
  page_up: 92,
  page_down: 93,
  move_home: 122,
  move_end: 123,
  search: 84,
  menu: 82,
};

const keyCodeToMacroKey = new Map<number, MacroKey>(
  MACRO_KEYS.map((key) => [MACRO_KEY_CODES[key], key] as const),
);

/** Maps an Android key code back to a macro key name, for the recorder. */
export function macroKeyFromCode(keycode: number): MacroKey | undefined {
  return keyCodeToMacroKey.get(keycode);
}

/** A position on the screen as a fraction from 0 to 1. */
export const normalizedPointSchema = z
  .object({
    x: z.number().finite().min(0).max(1),
    y: z.number().finite().min(0).max(1),
  })
  .strict();
export type NormalizedPoint = z.infer<typeof normalizedPointSchema>;

/** Fields that identify a UI-tree element. Every given field must match. */
export const macroTargetSchema = z
  .object({
    resourceId: z.string().min(1).max(300).optional(),
    text: z.string().min(1).max(500).optional(),
    desc: z.string().min(1).max(500).optional(),
    className: z.string().min(1).max(200).optional(),
    /** What agents see on every device: the role and the visible name. On a phone the name is the text or description. */
    role: z.string().min(1).max(100).optional(),
    name: z.string().min(1).max(500).optional(),
  })
  .strict()
  .refine((target) => Object.values(target).some((value) => value !== undefined), {
    message: "Give at least one of name, role, resourceId, text, desc or className.",
  });
export type MacroTarget = z.infer<typeof macroTargetSchema>;

export const macroIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, "An id of letters, digits, hyphens or underscores, at most 64 characters.");
export const macroNameSchema = z.string().trim().min(1).max(100);
export const macroCreatedBySchema = z.string().trim().min(1).max(64);
export const macroPackageSchema = z
  .string()
  .regex(/^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$/, "a package name such as com.android.chrome");
export const macroKeySchema = z.enum(MACRO_KEYS);

/** Modifier keys held with a key step, such as Alt+Right arrow for TalkBack. */
export const macroKeyModifiersSchema = z
  .object({
    alt: z.boolean().optional(),
    ctrl: z.boolean().optional(),
    shift: z.boolean().optional(),
  })
  .strict();
export type MacroKeyModifiers = z.infer<typeof macroKeyModifiersSchema>;

/** Per-step options: how often to retry and how long one attempt may take. */
const stepOptions = {
  /** Which of the macro's devices the step is for. The first one when missing. */
  on: deviceSlotSchema.optional(),
  retries: z.number().int().min(0).max(10).optional(),
  timeoutMs: z.number().int().min(1).max(300_000).optional(),
};

const tapStepSchema = z
  .object({
    kind: z.literal("tap"),
    target: macroTargetSchema.optional(),
    position: normalizedPointSchema.optional(),
    how: z.enum(["double", "right", "long"]).optional(),
    /** Only use position when the target selector doesn't match if this is true. Default is to fail hard. */
    allowPositionFallback: z.boolean().optional(),
    ...stepOptions,
  })
  .strict()
  .refine((step) => step.target !== undefined || step.position !== undefined, { message: "Give a target or a position." });

/** Replaces the text of a field that is found by name. */
const fillStepSchema = z
  .object({ kind: z.literal("fill"), target: macroTargetSchema, text: z.string().max(2000), ...stepOptions })
  .strict();

const selectStepSchema = z
  .object({ kind: z.literal("select"), target: macroTargetSchema, option: z.string().min(1).max(500), ...stepOptions })
  .strict();

/** A key or combination by name, such as Enter, Escape or Ctrl+A. On a phone: the names in MACRO_KEYS. */
const pressStepSchema = z
  .object({ kind: z.literal("press"), key: z.string().trim().min(1).max(60), ...stepOptions })
  .strict();

const scrollStepSchema = z
  .object({
    kind: z.literal("scroll"),
    direction: z.enum(["up", "down", "left", "right"]),
    /** In screens or pages. */
    amount: z.number().min(0.1).max(20).default(1),
    ...stepOptions,
  })
  .strict();

/** Opens an app by package, a website by address or a program by name. */
const openStepSchema = z
  .object({ kind: z.literal("open"), what: z.string().trim().min(1).max(2000), ...stepOptions })
  .strict();

/** An action of the helper or adapter that belongs to the app, website or program in front. */
const helperStepSchema = z
  .object({
    kind: z.literal("helper"),
    do: z.string().trim().min(1).max(300),
    when: z.string().trim().min(1).max(500).optional(),
    ...stepOptions,
  })
  .strict();

/** Something Ghosthands already knows how to reach. Never uses a model. */
const goalStepSchema = z
  .object({
    kind: z.literal("goal"),
    goal: z.string().trim().min(1).max(300),
    doneWhen: z.string().trim().min(1).max(500),
    ...stepOptions,
  })
  .strict();

/** A page on the app's map. */
const goToStepSchema = z
  .object({ kind: z.literal("go_to"), place: z.string().trim().min(1).max(200), ...stepOptions })
  .strict();

const photoStepSchema = z
  .object({
    kind: z.literal("photo"),
    camera: z.enum(["front", "back"]).default("back"),
    /** A lens as agents name it, such as 5x or auto. */
    lens: z.string().trim().min(1).max(40).optional(),
    ...stepOptions,
  })
  .strict();

/** Runs another saved macro on the same devices. */
const macroStepRefSchema = z
  .object({ kind: z.literal("macro"), macro: z.string().trim().min(1).max(100), ...stepOptions })
  .strict();

const swipeStepSchema = z
  .object({
    kind: z.literal("swipe"),
    target: macroTargetSchema.optional(),
    from: normalizedPointSchema,
    to: normalizedPointSchema,
    durationMs: z.number().int().min(50).max(10_000).default(300),
    /** Only start from the stored position when the target selector doesn't match if this is true. */
    allowPositionFallback: z.boolean().optional(),
    ...stepOptions,
  })
  .strict();

const typeStepSchema = z
  .object({
    kind: z.literal("type"),
    text: z.string().min(1).max(2000),
    ...stepOptions,
  })
  .strict();

const keyStepSchema = z
  .object({
    kind: z.literal("key"),
    key: macroKeySchema,
    modifiers: macroKeyModifiersSchema.optional(),
    ...stepOptions,
  })
  .strict();

const waitStepSchema = z
  .object({
    kind: z.literal("wait"),
    ms: z.number().int().min(1).max(60_000),
    ...stepOptions,
  })
  .strict();

const launchAppStepSchema = z
  .object({
    kind: z.literal("launch_app"),
    package: macroPackageSchema,
    ...stepOptions,
  })
  .strict();

/** A checkpoint: the expected visible or spoken text that confirms the step before it worked. */
const checkpointStepSchema = z
  .object({
    kind: z.literal("checkpoint"),
    text: z.string().trim().min(1).max(500),
    ...stepOptions,
  })
  .strict();

/** A voice step: a command spoken out loud to the phone, such as "Hey Google, open developer options". */
const voiceStepSchema = z
  .object({
    kind: z.literal("voice"),
    text: z.string().trim().min(1).max(500),
    ...stepOptions,
  })
  .strict();

/** Waits until a UI-tree element matching the target appears. timeoutMs is the wait limit (default 5000). */
const waitForElementStepSchema = z
  .object({
    kind: z.literal("wait_for_element"),
    target: macroTargetSchema,
    ...stepOptions,
  })
  .strict();

/** Asserts that an element is present or that text is visible, polling until timeoutMs (default 2000). */
const assertStepSchema = z
  .object({
    kind: z.literal("assert"),
    target: macroTargetSchema.optional(),
    text: z.string().trim().min(1).max(500).optional(),
    ...stepOptions,
  })
  .strict()
  .refine((step) => step.target !== undefined || step.text !== undefined, {
    message: "Give a target element or text to assert.",
  });

/** Uses the phone's game controls, by label. Moves in one step can overlap, like running while jumping. */
const gameStepSchema = z
  .object({
    kind: z.literal("game"),
    package: macroPackageSchema,
    moves: gameMoveListSchema,
    ...stepOptions,
  })
  .strict();

export const macroStepSchema = z.discriminatedUnion("kind", [
  tapStepSchema,
  swipeStepSchema,
  typeStepSchema,
  keyStepSchema,
  waitStepSchema,
  launchAppStepSchema,
  checkpointStepSchema,
  voiceStepSchema,
  waitForElementStepSchema,
  assertStepSchema,
  gameStepSchema,
  fillStepSchema,
  selectStepSchema,
  pressStepSchema,
  scrollStepSchema,
  openStepSchema,
  helperStepSchema,
  goalStepSchema,
  goToStepSchema,
  photoStepSchema,
  macroStepRefSchema,
]);
export type MacroStep = z.infer<typeof macroStepSchema>;
export type MacroStepKind = MacroStep["kind"];

const PHONE_ONLY: ReadonlySet<MacroStepKind> = new Set([
  "type",
  "key",
  "swipe",
  "voice",
  "game",
  "goal",
  "go_to",
  "photo",
  "launch_app",
]);

const KIND_WORDS: Readonly<Record<MacroDeviceKind, string>> = { phone: "phones", browser: "browsers", desktop: "programs" };

/** Why a step can't run on this kind of device, or undefined when it can. */
export function stepProblem(step: MacroStep, kind: MacroDeviceKind): string | undefined {
  if (kind === "phone") {
    if (step.kind === "select") return "Phones have no select step. Tap the list and then the entry.";
    if (step.kind === "press" && !MACRO_KEYS.some((key) => key === step.key)) {
      return `Phones don't know the key ${step.key}. Use one of: ${MACRO_KEYS.join(", ")}.`;
    }
    if (step.kind === "tap" && step.how === "right") return "Phones have no right click.";
    return undefined;
  }
  if (PHONE_ONLY.has(step.kind)) return `The step ${step.kind} works on phones, not on ${KIND_WORDS[kind]}.`;
  if (step.kind === "tap") {
    if (step.target === undefined) return `On ${KIND_WORDS[kind]} a click needs the name of what to click.`;
    if (step.how === "long") return "A long press works only on phones.";
    if (step.how !== undefined && kind === "browser") return "Browsers have only the plain click.";
  }
  if ("target" in step && step.target !== undefined && step.target.name === undefined && step.target.role === undefined) {
    return `On ${KIND_WORDS[kind]} things are found by role and name.`;
  }
  return undefined;
}

/** Human-readable summary of a target selector for error messages and the editor. */
export function formatMacroTarget(target: MacroTarget): string {
  const parts: string[] = [];
  if (target.role !== undefined) parts.push(target.role);
  if (target.name !== undefined) parts.push(JSON.stringify(target.name));
  if (target.resourceId !== undefined) parts.push(`resource id ${target.resourceId}`);
  if (target.text !== undefined) parts.push(`text ${JSON.stringify(target.text)}`);
  if (target.desc !== undefined) parts.push(`description ${JSON.stringify(target.desc)}`);
  if (target.className !== undefined) parts.push(`class ${target.className}`);
  return parts.join(", ");
}

export const macroStepListSchema = z.array(macroStepSchema).min(1).max(200);

/** A saved macro, as stored in its JSON file. */
export const macroSchema = z
  .object({
    /** Version 1 had phones only. It reads the same, and the store writes the current version. */
    schemaVersion: z.union([z.literal(1), z.literal(MACRO_SCHEMA_VERSION)]).default(MACRO_SCHEMA_VERSION),
    id: macroIdSchema,
    name: macroNameSchema,
    about: z.string().trim().min(1).max(300).optional(),
    createdBy: macroCreatedBySchema,
    /** Everyone who changed the steps later, without repeats. */
    changedBy: z.array(macroCreatedBySchema).max(20).optional(),
    devices: z.array(macroDeviceSchema).min(1).max(6).default([...DEFAULT_MACRO_DEVICES]),
    steps: macroStepListSchema,
  })
  .strict()
  .superRefine((macro, context) => {
    const slots = new Map(macro.devices.map((device) => [device.id, device]));
    if (slots.size !== macro.devices.length) {
      context.addIssue({ code: "custom", path: ["devices"], message: "Give every device its own id." });
    }
    for (const [index, step] of macro.steps.entries()) {
      const slot = step.on === undefined ? macro.devices[0] : slots.get(step.on);
      const problem = slot === undefined ? `There is no device named ${step.on ?? ""}.` : stepProblem(step, slot.kind);
      if (problem !== undefined) {
        context.addIssue({ code: "custom", path: ["steps", index], message: `Step ${index + 1}: ${problem}` });
      }
    }
  });
export type Macro = z.infer<typeof macroSchema>;

/** Only the user made and changed it, so their Run is also the OK for its risky steps. */
export function isUsersOwn(macro: Pick<Macro, "createdBy" | "changedBy">): boolean {
  return macro.createdBy === "user" && (macro.changedBy ?? []).every((name) => name === "user");
}

/** The device each of the macro's slots stands for in one run: a phone's serial, an open browser or an app. */
export interface MacroDeviceChoice {
  readonly slot: string;
  readonly device: string;
  /** Room id or "main", for phones. */
  readonly display?: string | undefined;
}

export interface MacroRunProgress {
  readonly runId: string;
  readonly macroId: string;
  readonly macroName: string;
  /** Who started it: "user", "schedule" or the agent's name. */
  readonly startedBy: string;
  readonly devices: readonly MacroDeviceChoice[];
  /** 1-based number of the step that runs or ran last. */
  readonly step: number;
  readonly totalSteps: number;
  readonly state: "running" | "done" | "failed" | "stopped";
  readonly error?: string | undefined;
}

/** Parameter values used to fill {{name}} placeholders in type steps. */
export type MacroParams = Readonly<Record<string, string>>;

/** Replaces {{name}} placeholders with parameter values. Throws when a value is missing. */
export function renderMacroText(template: string, params: MacroParams): string {
  return template.replace(/\{\{\s*([A-Za-z0-9_-]+)\s*\}\}/g, (_whole, rawName: string) => {
    const value = params[rawName];
    if (value === undefined) {
      throw new Error(`Missing parameter ${rawName}. Pass ${rawName} in params.`);
    }
    return value;
  });
}

/** Adds a recorded step, joining consecutive typing into one type step. */
export function appendRecordedStep(steps: readonly MacroStep[], step: MacroStep): readonly MacroStep[] {
  const last = steps.at(-1);
  if (last?.kind === "type" && step.kind === "type" && last.text.length + step.text.length <= 2000) {
    return [...steps.slice(0, -1), { kind: "type", text: `${last.text}${step.text}` }];
  }
  return [...steps, step];
}

/** The texts of a step that may hold blanks. */
function stepTexts(step: MacroStep): readonly string[] {
  if (step.kind === "type" || step.kind === "fill") return [step.text];
  if (step.kind === "select") return [step.option];
  if (step.kind === "open") return [step.what];
  return [];
}

/** The names of the blanks in a macro's texts, in order of first use. */
export function macroParameterNames(steps: readonly MacroStep[]): string[] {
  const names: string[] = [];
  for (const step of steps) {
    for (const text of stepTexts(step)) {
      for (const match of text.matchAll(/\{\{\s*([A-Za-z0-9_-]+)\s*\}\}/g)) {
        const name = match[1];
        if (name !== undefined && !names.includes(name)) names.push(name);
      }
    }
  }
  return names;
}

/** The names of the blanks in a macro and in the macros it runs, in order of first use. */
export function macroParameterNamesDeep(
  macro: { readonly id?: string | undefined; readonly steps: readonly MacroStep[] },
  find: (reference: string) => Macro | undefined,
  chain: ReadonlySet<string> = new Set(),
): string[] {
  const names = new Set(macroParameterNames(macro.steps));
  const inside = macro.id === undefined ? chain : new Set([...chain, macro.id]);
  for (const step of macro.steps) {
    if (step.kind !== "macro") continue;
    const nested = find(step.macro);
    if (nested === undefined || inside.has(nested.id)) continue;
    for (const name of macroParameterNamesDeep(nested, find, inside)) names.add(name);
  }
  return [...names];
}

/** Converts a video pixel to a screen fraction from 0 to 1. */
export function pointToNormalized(point: Point, video: Size): NormalizedPoint {
  return {
    x: clampFraction(video.width <= 0 ? 0 : point.x / video.width),
    y: clampFraction(video.height <= 0 ? 0 : point.y / video.height),
  };
}

function clampFraction(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function clampVideo(value: number, max: number): number {
  return Math.min(Math.max(0, max - 1), Math.max(0, value));
}

/** Converts a screen fraction to video pixels, clamped inside the video. */
export function normalizedToPoint(point: NormalizedPoint, video: Size): Point {
  return {
    x: clampVideo(Math.round(clampFraction(point.x) * video.width), video.width),
    y: clampVideo(Math.round(clampFraction(point.y) * video.height), video.height),
  };
}

export type MacroFailedStep = {
  /** 1-based step number. */
  readonly index: number;
  readonly kind: MacroStep["kind"];
  readonly error: string;
};

export interface MacroRunResult {
  readonly macroId: string;
  readonly macroName: string;
  readonly completed: boolean;
  readonly stepsRun: number;
  readonly totalSteps: number;
  readonly failedStep?: MacroFailedStep;
  readonly serial?: string;
}

export type MacroResult =
  | { readonly ok: true; readonly macro: Macro }
  | { readonly ok: false; readonly error: string };

export type MacroDeleteResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string };

export type MacroExportResult =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly error: string; readonly cancelled?: boolean };

export type MacroRunOutcome =
  | { readonly ok: true; readonly result: MacroRunResult }
  | { readonly ok: false; readonly error: string };

/** One screen a bulk macro runs on. */
export interface BulkMacroTarget {
  readonly serial: string;
  /** Room id or "main"; omitted means the main screen. */
  readonly display?: string | undefined;
}

/** What happened on one screen of a bulk run. Failures stay per screen. */
export interface BulkMacroResult {
  readonly serial: string;
  readonly display: string;
  readonly ok: boolean;
  readonly result?: MacroRunResult;
  readonly error?: string;
}

export type MacroBulkOutcome =
  | { readonly ok: true; readonly results: readonly BulkMacroResult[] }
  | { readonly ok: false; readonly error: string };

export interface MacroStartInput {
  readonly macroId: string;
  /**
   * One choice per device of the macro. `device` is a phone's serial, an open browser's id or a program's id. For a
   * browser it can also be "new" for an empty one or "saved:<name>" for a saved session, which the run opens.
   */
  readonly devices: readonly MacroDeviceChoice[];
  readonly params?: MacroParams | undefined;
}
export type MacroStartResult = { readonly ok: true; readonly runId: string } | { readonly ok: false; readonly error: string };

/** Steps that were recorded or remembered, before they are saved under a name. */
export interface MacroDraft {
  readonly devices: readonly MacroDeviceSlot[];
  readonly steps: readonly MacroStep[];
  /** What the steps were done on, so the window can offer the same devices for a first run. */
  readonly choices: readonly MacroDeviceChoice[];
  /** Such as "Your password was left out. It is a blank now." */
  readonly notes: readonly string[];
}

export interface MacroRecordingState {
  readonly recording: boolean;
  /** Grows while the user records, and stays until it is saved or discarded. */
  readonly draft?: MacroDraft | undefined;
}

/** What the window can do with macros beyond keeping the files. */
export interface MacroWindowApi {
  /** Starts a run and answers at once. Its steps arrive through onMacroProgress. */
  startMacro(input: MacroStartInput): Promise<MacroStartResult>;
  stopMacro(runId: string): Promise<void>;
  /** Running macros and the last 20 finished ones, newest first. */
  macroRuns(): Promise<readonly MacroRunProgress[]>;
  /** A macro was saved, changed or deleted, also by an agent. */
  onMacrosChanged(listener: () => void): () => void;
  onMacroProgress(listener: (run: MacroRunProgress) => void): () => void;
  /** Records what the user and agents do on every device until it is stopped. */
  startMacroRecording(): Promise<void>;
  stopMacroRecording(): Promise<MacroRecordingState>;
  discardMacroRecording(): Promise<void>;
  onMacroRecording(listener: (state: MacroRecordingState) => void): () => void;
  /** The last steps that worked on one device, oldest first, at most 100. */
  lastMacroSteps(device: string): Promise<MacroDraft>;
}
