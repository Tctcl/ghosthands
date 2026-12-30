import { z } from "zod";
import { gamePackageSchema } from "../games.js";
import { MAX_EXPRESSION_LENGTH, namesIn, parseExpression } from "./expression.js";
import { PICTURE_SIDE, SHAPE_HEIGHT, SHAPE_WIDTH, TEXT_CROP_HEIGHT } from "./readers.js";

export const ADAPTER_SCHEMA_VERSION = 1 as const;
const WORDS: ReadonlySet<string> = new Set(["and", "or", "not", "true", "false"]);

/** Names used in conditions and actions: a letter, then letters, digits or underscores. */
export const adapterNameSchema = z
  .string()
  .regex(/^[A-Za-z]\w{0,39}$/, "a name of letters, digits and underscores, starting with a letter, at most 40 characters")
  .refine((name) => !WORDS.has(name), "a name other than and, or, not, true and false");

const fraction = z.number().finite().min(0).max(1);
/** Left, top, width and height as fractions of the screen. */
export const areaSchema = z
  .tuple([fraction, fraction, z.number().finite().gt(0).max(1), z.number().finite().gt(0).max(1)])
  .refine(([x, y, w, h]) => x + w <= 1.0001 && y + h <= 1.0001, "a box inside the screen: [left, top, width, height], each from 0 to 1");
export type Area = z.infer<typeof areaSchema>;

export const pointSchema = z.tuple([fraction, fraction]);
const channel = z.number().int().min(0).max(255);
const rgb = z.tuple([channel, channel, channel]);
const tolerance = z.number().int().min(1).max(128).default(40);
const inkSchema = z.enum(["light", "dark"]).default("light");

export const conditionSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_EXPRESSION_LENGTH)
  .superRefine((source, context) => {
    try {
      parseExpression(source);
    } catch (error) {
      context.addIssue({ code: "custom", message: error instanceof Error ? error.message : String(error) });
    }
  });

/** An element of a normal app, as ui_tree shows it. In actions, $name stands for a parameter. */
const elementSchema = z
  .object({
    text: z.string().min(1).max(200).optional(),
    id: z.string().min(1).max(200).optional(),
    description: z.string().min(1).max(200).optional(),
  })
  .strict()
  .refine((element) => Object.keys(element).length > 0, "an element with at least one of text, id and description");
export type AdapterElement = z.infer<typeof elementSchema>;

const readerSchema = z.discriminatedUnion("read", [
  /** The text of an element, for normal apps. */
  z.object({ read: z.literal("element"), element: elementSchema }).strict(),
  /** One line of any text, read by a small text model. Nothing to teach. */
  z.object({ read: z.literal("text"), area: areaSchema, range: z.tuple([z.number(), z.number()]).optional() }).strict(),
  z
    .object({
      read: z.literal("shapes"),
      area: areaSchema,
      set: adapterNameSchema,
      ink: inkSchema,
      /** Readings outside this range are thrown away. */
      range: z.tuple([z.number(), z.number()]).optional(),
    })
    .strict(),
  z
    .object({
      read: z.literal("picture"),
      area: areaSchema,
      set: adapterNameSchema,
      /** How many equal readings a value needs while rules run. */
      looks: z.union([z.literal(1), z.literal(2)]).default(2),
    })
    .strict(),
  z
    .object({
      read: z.literal("color"),
      area: areaSchema,
      color: rgb,
      tolerance,
      /** How many equal readings a value needs while rules run. */
      looks: z.union([z.literal(1), z.literal(2)]).default(2),
    })
    .strict(),
  z.object({ read: z.literal("bar"), area: areaSchema, color: rgb, tolerance, upright: z.boolean().default(false) }).strict(),
]);
export type AdapterReader = z.infer<typeof readerSchema>;
/** Readers that look at a box of the picture. */
export type BoxReader = Exclude<AdapterReader, { readonly read: "element" }>;

const markSchema = z.union([
  z.object({ area: areaSchema, set: adapterNameSchema, label: z.string().min(1).max(40) }).strict(),
  z.object({ area: areaSchema, color: rgb, tolerance }).strict(),
  z.object({ element: elementSchema }).strict(),
]);
export type AdapterMark = z.infer<typeof markSchema>;

/** A place: a named point, $parameter, or a position as fractions. */
const placeSchema = z.union([pointSchema, z.string().regex(/^\$?[A-Za-z]\w{0,39}$/, "a point's name, $parameter or [x, y]")]);

const stepSchema = z.union([
  z.object({ tap: z.union([placeSchema, z.object({ element: elementSchema }).strict()]) }).strict(),
  z.object({ hold: placeSchema, ms: z.number().int().min(100).max(10_000) }).strict(),
  z.object({ swipe: z.object({ from: placeSchema, to: placeSchema, ms: z.number().int().min(20).max(5000).default(300) }).strict() }).strict(),
  z.object({ wait: z.number().int().min(10).max(5000) }).strict(),
  z.object({ type: z.string().min(1).max(1000) }).strict(),
  z.object({ key: z.enum(["back", "enter"]) }).strict(),
  /** Walks to a screen of a normal app that is on its map. */
  z.object({ goTo: z.string().min(1).max(120) }).strict(),
]);
export type AdapterStep = z.infer<typeof stepSchema>;

const actionSchema = z
  .object({
    about: z.string().max(200).optional(),
    /** Parameters in order, each with the values it can have. Without values, it takes any text. */
    params: z
      .array(z.object({ name: adapterNameSchema, values: z.array(adapterNameSchema).min(1).max(40).optional() }).strict())
      .max(6)
      .default([]),
    /** Must be true before the action starts. */
    needs: conditionSchema.optional(),
    do: z.array(stepSchema).min(1).max(20),
    /** What shows that it worked, checked for up to two seconds. */
    expect: conditionSchema.optional(),
  })
  .strict();
export type AdapterAction = z.infer<typeof actionSchema>;

const screenSchema = z
  .object({
    /** Every mark must be there. */
    when: z.array(markSchema).min(1).max(6),
    /** Everything stops here: purchases, sign-in, matches against real people. */
    stop: z.boolean().default(false),
    values: z.record(adapterNameSchema, readerSchema).default({}),
    actions: z.record(adapterNameSchema, actionSchema).default({}),
  })
  .strict();
export type AdapterScreen = z.infer<typeof screenSchema>;

export const adapterRuleSchema = z
  .object({
    when: conditionSchema,
    /** An action and its parameters, such as "play card1 left". */
    do: z.string().trim().min(1).max(200),
    /** Never more often than this. */
    atMostEveryMs: z.number().int().min(50).max(600_000).default(1000),
    /** False lets other rules act as soon as this rule's steps were sent. */
    wait: z.boolean().default(true),
  })
  .strict()
  .superRefine((rule, context) => {
    if (rule.wait !== false && rule.atMostEveryMs < 200) {
      context.addIssue({
        code: "custom",
        path: ["atMostEveryMs"],
        message: "atMostEveryMs must be at least 200 unless wait is false",
      });
    }
  });
export type AdapterRule = z.infer<typeof adapterRuleSchema>;

const hex = (length: number) => z.string().regex(new RegExp(`^[0-9a-f]{${length}}$`));
const setSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("shapes"),
      items: z
        .array(z.object({ label: z.string().min(1).max(4), ratio: z.number().positive().max(4), cells: hex(SHAPE_WIDTH * SHAPE_HEIGHT) }).strict())
        .max(400),
    })
    .strict(),
  z
    .object({
      kind: z.literal("pictures"),
      items: z.array(z.object({ label: z.string().min(1).max(40), cells: hex(PICTURE_SIDE * PICTURE_SIDE * 6) }).strict()).max(400),
    })
    .strict(),
]);
export type AdapterSet = z.infer<typeof setSchema>;

export const adapterSchema = z
  .object({
    schemaVersion: z.literal(ADAPTER_SCHEMA_VERSION).default(ADAPTER_SCHEMA_VERSION),
    package: gamePackageSchema,
    name: z.string().trim().min(1).max(80),
    madeBy: z.string().max(80).optional(),
    notes: z.string().max(2000).default(""),
    /** Look on every new frame while rules run, up to 60 times a second. */
    fast: z.boolean().default(false),
    points: z.record(adapterNameSchema, pointSchema).default({}),
    tables: z.record(adapterNameSchema, z.record(z.string().min(1).max(40), z.union([z.number(), z.string().max(80)]))).default({}),
    screens: z.record(adapterNameSchema, screenSchema).default({}),
    rules: z.array(adapterRuleSchema).max(30).default([]),
    /** Shapes and pictures learned on this PC. */
    sets: z.record(adapterNameSchema, setSchema).default({}),
  })
  .strict()
  .superRefine((adapter, context) => {
    const problem = (path: (string | number)[], message: string) => context.addIssue({ code: "custom", path, message });
    const everyValue = new Set(Object.values(adapter.screens).flatMap((screen) => Object.keys(screen.values)));
    for (const [screenName, screen] of Object.entries(adapter.screens)) {
      for (const [actionName, action] of Object.entries(screen.actions)) {
        const at = ["screens", screenName, "actions", actionName];
        const params = new Map(action.params.map((param) => [param.name, param.values]));
        for (const step of action.do) {
          const places = "tap" in step ? [step.tap] : "hold" in step ? [step.hold] : "swipe" in step ? [step.swipe.from, step.swipe.to] : [];
          for (const name of textsOf(step).flatMap((text) => [...text.matchAll(PARAMETER)].map((match) => match[1] ?? ""))) {
            if (!params.has(name)) problem([...at, "do"], `$${name} is not a parameter of ${actionName}`);
          }
          for (const place of places) {
            if (typeof place !== "string") continue;
            const names = place.startsWith("$") ? params.get(place.slice(1)) : [place];
            if (names === undefined) problem([...at, "do"], `${place} is not a parameter of ${actionName} with fixed values`);
            for (const name of names ?? []) {
              if (adapter.points[name] === undefined) problem([...at, "do"], `there is no point named ${name}`);
            }
          }
        }
        for (const key of ["needs", "expect"] as const) {
          for (const name of conditionNames(action[key])) {
            if (!params.has(name) && screen.values[name] === undefined) problem([...at, key], `${name} is not a value of the ${screenName} screen`);
          }
        }
      }
    }
    adapter.rules.forEach((rule, index) => {
      for (const name of conditionNames(rule.when)) {
        if (name !== "screen" && !everyValue.has(name)) problem(["rules", index, "when"], `there is no value named ${name}`);
      }
      try {
        parseCall(adapter, rule.do);
      } catch (error) {
        problem(["rules", index, "do"], error instanceof Error ? error.message : String(error));
      }
    });
  });
export type Adapter = z.infer<typeof adapterSchema>;

/** $name in a text that is typed or looked for. */
const PARAMETER = /\$([A-Za-z]\w{0,39})/g;

/** The texts of a step that may hold parameters. */
function textsOf(step: AdapterStep): string[] {
  if ("type" in step) return [step.type];
  if ("goTo" in step) return [step.goTo];
  if ("tap" in step && typeof step.tap === "object" && "element" in step.tap) return Object.values(step.tap.element).filter((text) => text !== undefined);
  return [];
}

export function fillIn(text: string, params: Readonly<Record<string, string>>): string {
  return text.replaceAll(PARAMETER, (whole, name: string) => params[name] ?? whole);
}

function conditionNames(source: string | undefined): ReadonlySet<string> {
  if (source === undefined) return new Set();
  try {
    return namesIn(parseExpression(source));
  } catch {
    // The field's own check already reports this.
    return new Set();
  }
}

export interface ActionCall {
  readonly action: string;
  readonly params: Readonly<Record<string, string>>;
  /** The screens that have this action. */
  readonly screens: readonly string[];
  /** The call for people to read. Free text is left out, because it can be private. */
  readonly shown: string;
}

type CallableAdapter = { readonly screens: Readonly<Record<string, Pick<AdapterScreen, "actions">>> };

/** Reads "play card1 left" or 'write "hello there"' and checks the action and its parameters. */
export function parseCall(adapter: CallableAdapter, call: string): ActionCall {
  const [name = "", ...given] = [...call.matchAll(/"((?:[^"\\]|\\.)*)"|([^\s,()"]+)/g)].map(
    (match) => match[1]?.replaceAll(/\\(.)/g, "$1") ?? match[2] ?? "",
  );
  const owners = Object.entries(adapter.screens).filter(([, screen]) => Object.hasOwn(screen.actions, name));
  const action = owners[0]?.[1].actions[name];
  if (action === undefined) {
    const known = [...new Set(Object.values(adapter.screens).flatMap((screen) => Object.keys(screen.actions)))];
    throw new Error(`There is no action named ${name}. ${known.length === 0 ? "This adapter has no actions yet." : `Use one of: ${known.join(", ")}.`}`);
  }
  if (given.length !== action.params.length) {
    throw new Error(`${name} needs ${action.params.length === 0 ? "no parameters" : action.params.map((param) => param.name).join(", ")}.`);
  }
  const params: Record<string, string> = {};
  action.params.forEach((param, index) => {
    const value = given[index] ?? "";
    if (param.values !== undefined && !param.values.includes(value)) throw new Error(`${param.name} can be ${param.values.join(", ")}, not ${value}.`);
    params[param.name] = value;
  });
  const shown = [name, ...action.params.map((param) => (param.values === undefined ? `(${param.name})` : params[param.name]))].join(" ");
  return { action: name, params, screens: owners.map(([screen]) => screen), shown };
}

/** The size a box is cut out at, so main receives few pixels and every phone gives the same shapes. */
export function cropSize(kind: BoxReader["read"], area: Area, video: { readonly width: number; readonly height: number }): { width: number; height: number } {
  if (kind === "picture") return { width: PICTURE_SIDE * 2, height: PICTURE_SIDE * 2 };
  if (kind === "color") return { width: 6, height: 6 };
  const ratio = (area[2] * video.width) / Math.max(1, area[3] * video.height);
  if (kind === "bar") return ratio >= 1 ? { width: 100, height: 5 } : { width: 5, height: 100 };
  return { width: Math.max(8, Math.min(kind === "text" ? 1600 : 640, Math.round(TEXT_CROP_HEIGHT * ratio))), height: TEXT_CROP_HEIGHT };
}
