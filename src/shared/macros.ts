import { z } from "zod";
import type { Point, Size } from "./geometry.js";

/** Version written into every macro file. */
export const MACRO_SCHEMA_VERSION = 1 as const;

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
  })
  .strict()
  .refine((target) => Object.values(target).some((value) => value !== undefined), {
    message: "Give at least one of resourceId, text, desc or className.",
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

const tapStepSchema = z
  .object({
    kind: z.literal("tap"),
    target: macroTargetSchema.optional(),
    position: normalizedPointSchema,
  })
  .strict();

const swipeStepSchema = z
  .object({
    kind: z.literal("swipe"),
    target: macroTargetSchema.optional(),
    from: normalizedPointSchema,
    to: normalizedPointSchema,
    durationMs: z.number().int().min(50).max(10_000).default(300),
  })
  .strict();

const typeStepSchema = z
  .object({
    kind: z.literal("type"),
    text: z.string().min(1).max(2000),
  })
  .strict();

const keyStepSchema = z
  .object({
    kind: z.literal("key"),
    key: macroKeySchema,
    modifiers: macroKeyModifiersSchema.optional(),
  })
  .strict();

const waitStepSchema = z
  .object({
    kind: z.literal("wait"),
    ms: z.number().int().min(1).max(60_000),
  })
  .strict();

const launchAppStepSchema = z
  .object({
    kind: z.literal("launch_app"),
    package: macroPackageSchema,
  })
  .strict();

/** A checkpoint: the expected visible or spoken text that confirms the step before it worked. */
const checkpointStepSchema = z
  .object({
    kind: z.literal("checkpoint"),
    text: z.string().trim().min(1).max(500),
  })
  .strict();

/** A voice step: a command spoken out loud to the phone, such as "Hey Google, open developer options". */
const voiceStepSchema = z
  .object({
    kind: z.literal("voice"),
    text: z.string().trim().min(1).max(500),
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
]);
export type MacroStep = z.infer<typeof macroStepSchema>;

export const macroStepListSchema = z.array(macroStepSchema).min(1).max(200);

/** A saved macro, as stored in its JSON file. */
export const macroSchema = z
  .object({
    schemaVersion: z.literal(MACRO_SCHEMA_VERSION).default(MACRO_SCHEMA_VERSION),
    id: macroIdSchema,
    name: macroNameSchema,
    createdBy: macroCreatedBySchema,
    steps: macroStepListSchema,
  })
  .strict();
export type Macro = z.infer<typeof macroSchema>;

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

/** The parameter names referenced by type steps, in order of first use. */
export function macroParameterNames(steps: readonly MacroStep[]): string[] {
  const names: string[] = [];
  for (const step of steps) {
    if (step.kind !== "type") continue;
    for (const match of step.text.matchAll(/\{\{\s*([A-Za-z0-9_-]+)\s*\}\}/g)) {
      const name = match[1];
      if (name !== undefined && !names.includes(name)) names.push(name);
    }
  }
  return names;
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
