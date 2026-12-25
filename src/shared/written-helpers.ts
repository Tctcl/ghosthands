import { z } from "zod";
import { gamePackageSchema } from "./games.js";

/** Letters that are invisible or turn text around could hide code from the person who reviews it. */
const HIDDEN = /[\p{Cf}\p{Co}\p{Zl}\p{Zp}]|[^\P{Cc}\n\t]/u;
const visible = (text: string): boolean => !HIDDEN.test(text);
const HIDDEN_PROBLEM = "It contains invisible characters. Remove them.";

const fraction = z.number().min(0).max(1);
const pictureSchema = z
  .object({
    /** Left, top, width and height as fractions of the screen. */
    area: z.tuple([fraction, fraction, fraction, fraction]),
    width: z.int().min(1).max(128),
    height: z.int().min(1).max(128),
  })
  .strict()
  .refine(({ area: [left, top, width, height] }) => width > 0 && height > 0 && left + width <= 1.0001 && top + height <= 1.0001, "The area leaves the screen.");

/** A helper an agent wrote for one app: a little code that reads the screen's data and suggests taps. */
export const writtenHelperSchema = z
  .object({
    package: gamePackageSchema,
    name: z.string().trim().min(1).max(40).refine(visible, HIDDEN_PROBLEM),
    /** What it does and where it may be used, for the user who allows it. */
    about: z.string().trim().min(10).max(400).refine(visible, HIDDEN_PROBLEM),
    pictures: z.array(pictureSchema).max(4).default([]),
    code: z
      .string()
      .min(1)
      .max(60_000)
      .overwrite((code) => code.replaceAll("\r\n", "\n"))
      .refine(visible, HIDDEN_PROBLEM)
      .refine((code) => /\bfunction\s+read\s*\(/.test(code), "It needs a function read(input)."),
  })
  .strict();
export type WrittenHelperSource = z.infer<typeof writtenHelperSchema>;

const shortText = (most: number) => z.string().max(most);
const valueSchema = z.union([shortText(200), z.number(), z.boolean()]);
const cardSchema = z
  .object({
    message: shortText(160).optional(),
    facts: z.array(z.object({ name: shortText(30), value: z.union([shortText(60), z.number(), z.boolean()]).transform(String) }).strict()).max(6).default([]),
    warning: shortText(200).optional(),
    /** Rows of short texts, such as a puzzle's board. */
    grid: z.array(z.array(z.union([shortText(6), z.number()]).transform(String)).min(1).max(12)).min(1).max(12).optional(),
  })
  .strict();

/** What read(input) returns. null means it doesn't know this screen. */
export const helperReadingSchema = z
  .object({
    screen: z.string().min(1).max(40),
    stop: z.boolean().default(false),
    values: z.record(z.string().regex(/^[A-Za-z_]\w{0,39}$/), valueSchema).refine((values) => Object.keys(values).length <= 40, "At most 40 values.").default({}),
    actions: z.array(shortText(120)).max(30).default([]),
    text: shortText(8000).optional(),
    card: cardSchema.optional(),
    memory: z.unknown().optional(),
  })
  .strict();
export type HelperReading = z.infer<typeof helperReadingSchema>;

const pointSchema = z.tuple([fraction, fraction]);
const stepSchema = z.union([
  z.object({ tap: pointSchema }).strict(),
  z.object({ hold: pointSchema, ms: z.int().min(300).max(3000) }).strict(),
  z.object({ swipe: z.tuple([pointSchema, pointSchema]), ms: z.int().min(50).max(3000) }).strict(),
  z.object({ key: z.enum(["back", "enter"]) }).strict(),
  z.object({ wait: z.int().min(0).max(2000) }).strict(),
]);
export type HelperStep = z.infer<typeof stepSchema>;

/** What act(input, action) returns: steps for the agent's own hands, or why not. */
export const helperPlanSchema = z.union([
  z.object({ steps: z.array(stepSchema).min(1).max(20), memory: z.unknown().optional() }).strict(),
  z.object({ refuse: z.string().min(1).max(300) }).strict(),
]);

/** One version of a helper. The hash covers everything the user reviewed. */
export interface HelperVersion extends WrittenHelperSource {
  readonly hash: string;
  readonly madeBy: string;
  readonly date: string;
}

/** The helpers of one app: the version the user allowed, and one that waits for them. */
export interface WrittenHelper {
  readonly package: string;
  readonly allowed?: HelperVersion;
  readonly waiting?: HelperVersion;
}

export const helperChoiceSchema = z.object({ package: gamePackageSchema, hash: z.string().regex(/^[0-9a-f]{64}$/) }).strict();
export type HelperChoice = z.infer<typeof helperChoiceSchema>;
export type HelperChoiceResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

export const HELPER_GUIDE = `Helpers: save_helper stores a little JavaScript for one app when an adapter isn't enough, for example to read a whole board. It runs after the user allowed exactly this code in Settings, Helpers. Then read_state, wait_state and do_actions use it. A changed version needs a new OK, and the old one works until then.
It runs in a locked-down place: plain JavaScript with no network, files, timers or DOM. Every call starts fresh and has one second. Only what you return as memory (under 20,000 characters of JSON) comes back as input.memory while the helper runs.
input: { elements, pictures, size, memory }
  elements: what this app shows: { text, description, id, type, clickable, enabled, checked, focused, box: [left, top, width, height], center: [x, y] }. All positions are fractions of the screen from 0 to 1.
  pictures: one per entry in pictures of save_helper: { width, height, data }, 4 bytes per pixel (red, green, blue, unused).
function read(input) returns null when it doesn't know the screen, or { screen, values, actions, text, stop, card, memory }. Only screen is needed.
  values: names with texts, numbers or booleans, for wait_state. actions: what do_actions accepts, such as "slide(left|right)". text: more for the agent to read. stop: true where only the user may go on, such as a purchase.
  card: { message, facts: [{ name, value }], warning, grid: rows of short texts }. The user sees it. Show only what the helper really read.
function act(input, action) returns { steps } or { refuse: "why" }. Steps: { tap: [x, y] }, { hold: [x, y], ms }, { swipe: [[x, y], [x, y]], ms }, { key: "back" | "enter" }, { wait: ms }. They go through your own permissions.
Write short, plain code with clear names, because the user reads it. When the helper isn't sure, return null or refuse instead of guessing. Not for games against other people when their rules forbid help.`;
