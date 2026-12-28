import { z } from "zod";

/** What a piece can need from the pieces before it, or give to the pieces after it. */
export const PIECE_DATA = ["screen", "choices", "answer"] as const;
export type PieceData = (typeof PIECE_DATA)[number];

export const PIECE_KINDS = ["order", "look", "decide", "do", "end"] as const;
export type PieceKind = (typeof PIECE_KINDS)[number];

export const PIECE_IDS = [
  "first_that_works",
  "all_in_order",
  "repeat",
  "replay",
  "read_screen",
  "check_done",
  "list_choices",
  "decision_model",
  "chat_model",
  "act",
  "hand_back",
] as const;
export type PieceId = (typeof PIECE_IDS)[number];

export const MAX_MODEL_NAME_LENGTH = 80;

export const modelNameSchema = z
  .string("Use a model name.")
  .min(1, "Use a model name.")
  .max(MAX_MODEL_NAME_LENGTH, "Keep the model name to 80 characters or fewer.")
  .refine((value) => !value.includes("://"), "Use a model name, not a web address.");

export const repeatSettingsSchema = z
  .object({
    max_steps: z
      .number("Set max_steps to a whole number.")
      .int("Set max_steps to a whole number.")
      .min(1, "max_steps must be at least 1.")
      .max(30, "max_steps must be at most 30.")
      .default(12),
  })
  .strict();

export const readScreenSettingsSchema = z
  .object({
    wait_for_page: z.boolean("Set wait_for_page to true or false.").default(true),
  })
  .strict();

export const decisionModelSettingsSchema = z
  .object({
    model: modelNameSchema.default("d1-2B"),
    needs: z
      .number("Set needs to a number from 0 to 1.")
      .min(0, "needs must be between 0 and 1.")
      .max(1, "needs must be between 0 and 1.")
      .default(0.5),
  })
  .strict();

export const chatModelSettingsSchema = z
  .object({
    model: modelNameSchema.default("Qwen3.5-4B"),
  })
  .strict();

const noSettingsSchema = z.object({}).strict();

export interface PieceChildren {
  readonly min: number;
}

export interface PieceDefinition<S extends z.ZodType = z.ZodType> {
  readonly title: string;
  readonly about: string;
  readonly kind: PieceKind;
  readonly needs: readonly PieceData[];
  readonly gives: readonly PieceData[];
  readonly uses_up: readonly PieceData[];
  readonly children?: PieceChildren | undefined;
  readonly settings: S;
}

export const PIECES = {
  first_that_works: {
    title: "First that works",
    about: "Tries each child from top to bottom until one works.",
    kind: "order",
    needs: [],
    gives: [],
    uses_up: [],
    children: { min: 1 },
    settings: noSettingsSchema,
  },
  all_in_order: {
    title: "All in order",
    about: "Runs each child in order.",
    kind: "order",
    needs: [],
    gives: [],
    uses_up: [],
    children: { min: 1 },
    settings: noSettingsSchema,
  },
  repeat: {
    title: "Repeat",
    about: "Repeats its children, at most the set number of steps.",
    kind: "order",
    needs: [],
    gives: [],
    uses_up: [],
    children: { min: 1 },
    settings: repeatSettingsSchema,
  },
  replay: {
    title: "Remembered steps",
    about: "Repeats what worked before, checked against the screen.",
    kind: "do",
    needs: [],
    gives: [],
    uses_up: ["screen", "choices", "answer"],
    settings: noSettingsSchema,
  },
  read_screen: {
    title: "Read the screen",
    about: "Lists what is on the screen as text.",
    kind: "look",
    needs: [],
    gives: ["screen"],
    uses_up: ["choices", "answer"],
    settings: readScreenSettingsSchema,
  },
  check_done: {
    title: "Goal met?",
    about: "Code compares the screen with done_when. No model decides this.",
    kind: "decide",
    needs: ["screen"],
    gives: [],
    uses_up: [],
    settings: noSettingsSchema,
  },
  list_choices: {
    title: "List choices",
    about: "Everything that can be done here, without what was tried before.",
    kind: "decide",
    needs: ["screen"],
    gives: ["choices"],
    uses_up: ["answer"],
    settings: noSettingsSchema,
  },
  decision_model: {
    title: "Decision model",
    about: "A small fast model that says how sure it is.",
    kind: "decide",
    needs: ["choices"],
    gives: ["answer"],
    uses_up: [],
    settings: decisionModelSettingsSchema,
  },
  chat_model: {
    title: "Chat model",
    about: "A slower chat model, asked when the fast one is not sure.",
    kind: "decide",
    needs: ["choices"],
    gives: ["answer"],
    uses_up: [],
    settings: chatModelSettingsSchema,
  },
  act: {
    title: "Do it",
    about: "Taps, scrolls or goes back.",
    kind: "do",
    needs: ["choices", "answer"],
    gives: [],
    uses_up: ["screen", "choices", "answer"],
    settings: noSettingsSchema,
  },
  hand_back: {
    title: "Hand back to the agent",
    about: "Hands back with what was tried, what is on the screen and why it stopped.",
    kind: "end",
    needs: [],
    gives: [],
    uses_up: [],
    settings: noSettingsSchema,
  },
} satisfies Record<PieceId, PieceDefinition>;

export function isPieceId(value: string): value is PieceId {
  return PIECE_IDS.some((piece) => piece === value);
}

export function getPiece(id: string): PieceDefinition | undefined {
  return isPieceId(id) ? PIECES[id] : undefined;
}
