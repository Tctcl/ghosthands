import { z } from "zod";
import { flowIdSchema, flowNodes, flowSchema, flowShapeProblems } from "./format.js";
import { isRecord, issueMessage, nodeIdAtPath, type SchemaIssue } from "./issue.js";
import { modelNameSchema } from "./pieces.js";

export const RECORDING_FORMAT = 1;

export const MAX_GOAL_LENGTH = 2000;
export const MAX_DONE_TEXT_LENGTH = 500;
export const MAX_DEVICE_NAME_LENGTH = 200;
export const MAX_DIMENSION = 20_000;
export const MAX_RESULT_STEPS = 10_000;
export const MAX_DURATION_MS = 24 * 60 * 60 * 1000;
export const MAX_RESULT_MESSAGE_LENGTH = 4000;
export const MAX_EVENTS = 5000;
export const MAX_EVENT_ROUND = 10_000;
export const MAX_STATUS_LENGTH = 40;
export const MAX_PICTURE_NAME_LENGTH = 200;
export const MAX_READS = 1000;
export const MAX_SCREEN_TEXTS = 1000;
export const MAX_SCREEN_TEXT_LENGTH = 1000;
export const MAX_CHOICES = 1000;
export const MAX_CHOICE_TEXT_LENGTH = 1000;
export const MAX_LEFT_OUT = 1000;
export const MAX_WHY_LENGTH = 200;
export const MAX_COORDINATE = 100_000;
export const MAX_CHOICE_NUMBER = 100_000;
export const MAX_TOP_ENTRIES = 100;
export const MAX_EVENT_MESSAGE_LENGTH = 4000;

export const RECORDING_STATES = [
  "done",
  "stuck",
  "risky",
  "invalid_answer",
  "same_screen",
  "max_steps",
  "error",
  "cancelled",
] as const;
export type RecordingState = (typeof RECORDING_STATES)[number];

function count(max: number): z.ZodNumber {
  return z
    .number("Use a whole number.")
    .int("Use a whole number.")
    .min(0, "Must be 0 or more.")
    .max(max, `Must be at most ${max}.`);
}

const positiveInt = (max: number, label: string): z.ZodNumber =>
  z
    .number(`Give ${label} as a whole number.`)
    .int(`Use a whole number for ${label}.`)
    .min(1, `${label} must be at least 1.`)
    .max(max, `${label} must be at most ${max}.`);

const coordinateSchema = z
  .number("Give coordinates as whole numbers.")
  .int("Use whole numbers for coordinates.")
  .min(0, "Coordinates must be 0 or more.")
  .max(MAX_COORDINATE, `Coordinates must be at most ${MAX_COORDINATE}.`);

const choiceNumberSchema = positiveInt(MAX_CHOICE_NUMBER, "a choice number");

const textSchema = z
  .string("Write the text as a string.")
  .min(1, "Add some text.")
  .max(MAX_CHOICE_TEXT_LENGTH, "Keep the text to 1000 characters or fewer.");

export const doneWhenSchema = z
  .object(
    {
      text: z
        .string("Give the done condition some text.")
        .min(1, "Give the done condition some text.")
        .max(MAX_DONE_TEXT_LENGTH, "Keep the done text to 500 characters or fewer."),
      checked: z.boolean("Set checked to true or false.").optional(),
    },
    "Write done_when as an object.",
  )
  .strict();
export type DoneWhen = z.infer<typeof doneWhenSchema>;

export const recordingTaskSchema = z
  .object(
    {
      goal: z
        .string("Give the task a goal.")
        .min(1, "Give the task a goal.")
        .max(MAX_GOAL_LENGTH, "Keep the goal to 2000 characters or fewer."),
      done_when: doneWhenSchema.optional(),
    },
    "Write the task as an object.",
  )
  .strict();
export type RecordingTask = z.infer<typeof recordingTaskSchema>;

export const recordingDeviceSchema = z
  .object(
    {
      name: z
        .string("Give the device a name.")
        .min(1, "Give the device a name.")
        .max(MAX_DEVICE_NAME_LENGTH, "Keep the device name to 200 characters or fewer."),
      width: positiveInt(MAX_DIMENSION, "the width"),
      height: positiveInt(MAX_DIMENSION, "the height"),
    },
    "Write the device as an object.",
  )
  .strict();
export type RecordingDevice = z.infer<typeof recordingDeviceSchema>;

export const recordingResultSchema = z
  .object(
    {
      state: z.enum(RECORDING_STATES, "Use one of the recording result states."),
      steps: count(MAX_RESULT_STEPS),
      took_ms: count(MAX_DURATION_MS),
      message: z
        .string("Write the message as a string.")
        .max(MAX_RESULT_MESSAGE_LENGTH, "Keep the message to 4000 characters or fewer.")
        .optional(),
    },
    "Write the result as an object.",
  )
  .strict();
export type RecordingResult = z.infer<typeof recordingResultSchema>;

const isoDateTimeSchema = z
  .string("Give the time as an ISO date and time.")
  .min(1, "Give the time as an ISO date and time.")
  .max(40, "Keep the time to 40 characters or fewer.")
  .refine(
    (value) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
      !Number.isNaN(Date.parse(value)),
    "Use an ISO date and time, such as 2026-12-28T10:30:00Z.",
  );

export const pictureNameSchema = z
  .string("Give the picture a file name.")
  .min(1, "Give the picture a file name.")
  .max(MAX_PICTURE_NAME_LENGTH, "Keep the picture file name to 200 characters or fewer.")
  .refine(
    (value) => /^[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(value),
    'Use letters, digits, "-" and "_" with a .jpg, .jpeg, .png or .webp ending.',
  )
  .refine((value) => {
    const dot = value.lastIndexOf(".");
    if (dot < 0) return false;
    return !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(value.slice(0, dot));
  }, "Do not use a Windows device name such as CON or NUL for a file name.");

const readScreenDataSchema = z
  .object(
    {
      picture: pictureNameSchema.optional(),
      reads: count(MAX_READS),
      changed: z.boolean("Set changed to true or false."),
      texts: z
        .array(
          z
            .string("Write each line of screen text as a string.")
            .max(MAX_SCREEN_TEXT_LENGTH, "Keep each line of screen text to 1000 characters or fewer."),
          "List the screen texts in an array.",
        )
        .max(MAX_SCREEN_TEXTS, `Keep the screen texts to ${MAX_SCREEN_TEXTS} lines or fewer.`),
    },
    "Write read_screen data as an object.",
  )
  .strict();

const checkDoneDataSchema = z
  .object({ done_when: doneWhenSchema.optional() }, "Write check_done data as an object.")
  .strict();

const choiceSchema = z
  .object(
    {
      number: choiceNumberSchema,
      text: textSchema,
      x: coordinateSchema.optional(),
      y: coordinateSchema.optional(),
    },
    "Write each choice as an object.",
  )
  .strict();

const leftOutSchema = z
  .object(
    {
      text: textSchema,
      why: z
        .string("Give the reason a name.")
        .min(1, "Give the reason a name.")
        .max(MAX_WHY_LENGTH, "Keep the reason to 200 characters or fewer."),
    },
    "Write each left-out choice as an object.",
  )
  .strict();

const listChoicesDataSchema = z
  .object(
    {
      choices: z
        .array(choiceSchema, "List the choices in an array.")
        .max(MAX_CHOICES, `Keep the choices to ${MAX_CHOICES} or fewer.`),
      left_out: z
        .array(leftOutSchema, "List the left-out choices in an array.")
        .max(MAX_LEFT_OUT, `Keep the left-out choices to ${MAX_LEFT_OUT} or fewer.`),
    },
    "Write list_choices data as an object.",
  )
  .strict();

const topEntrySchema = z
  .object(
    {
      number: choiceNumberSchema,
      probability: z
        .number("Give each probability as a number.")
        .min(0, "Probabilities must be between 0 and 1.")
        .max(1, "Probabilities must be between 0 and 1."),
    },
    "Write each top choice as an object.",
  )
  .strict();

const decisionModelDataSchema = z
  .object(
    {
      model: modelNameSchema,
      needs: z
        .number("Give needs as a number from 0 to 1.")
        .min(0, "needs must be between 0 and 1.")
        .max(1, "needs must be between 0 and 1."),
      top: z
        .array(topEntrySchema, "List the top choices in an array.")
        .max(MAX_TOP_ENTRIES, `Keep the top choices to ${MAX_TOP_ENTRIES} or fewer.`),
      number: choiceNumberSchema.optional(),
    },
    "Write decision_model data as an object.",
  )
  .strict();

const chatModelDataSchema = z
  .object(
    {
      model: modelNameSchema,
      number: choiceNumberSchema.optional(),
    },
    "Write chat_model data as an object.",
  )
  .strict();

const actDataSchema = z
  .object(
    {
      kind: z
        .string("Give the action a kind.")
        .min(1, "Give the action a kind.")
        .max(40, "Keep the action kind to 40 characters or fewer."),
      text: textSchema,
      x: coordinateSchema.optional(),
      y: coordinateSchema.optional(),
    },
    "Write act data as an object.",
  )
  .strict();

const endDataSchema = z
  .object(
    {
      message: z
        .string("Write the message as a string.")
        .max(MAX_EVENT_MESSAGE_LENGTH, "Keep the message to 4000 characters or fewer.")
        .optional(),
    },
    "Write this event's data as an object.",
  )
  .strict();

const emptyDataSchema = z.object({}, "Write this event's data as an empty object.").strict();

const eventStatusSchema = z
  .string("Give the event a status.")
  .min(1, "Give the event a status.")
  .max(MAX_STATUS_LENGTH, "Keep the event status to 40 characters or fewer.");

const eventBaseShape = {
  round: z
    .number("Give the event a round.")
    .int("Use a whole number for the round.")
    .min(1, "The round must be at least 1.")
    .max(MAX_EVENT_ROUND, `The round must be at most ${MAX_EVENT_ROUND}.`),
  node: z
    .string("Give the event a node id.")
    .min(1, "Give the event a node id.")
    .max(80, "Keep the node id to 80 characters or fewer."),
  at_ms: count(MAX_DURATION_MS),
  took_ms: count(MAX_DURATION_MS),
  status: eventStatusSchema,
};

function eventSchema<P extends string, D extends z.ZodType>(piece: P, data: D) {
  return z
    .object(
      {
        ...eventBaseShape,
        piece: z.literal(piece),
        data,
      },
      "Write each event as an object.",
    )
    .strict();
}

const readScreenEventSchema = eventSchema("read_screen", readScreenDataSchema);
const checkDoneEventSchema = eventSchema("check_done", checkDoneDataSchema);
const listChoicesEventSchema = eventSchema("list_choices", listChoicesDataSchema);
const decisionModelEventSchema = eventSchema("decision_model", decisionModelDataSchema);
const chatModelEventSchema = eventSchema("chat_model", chatModelDataSchema);
const actEventSchema = eventSchema("act", actDataSchema);
const replayEventSchema = eventSchema("replay", endDataSchema);
const handBackEventSchema = eventSchema("hand_back", endDataSchema);
const firstThatWorksEventSchema = eventSchema("first_that_works", emptyDataSchema);
const allInOrderEventSchema = eventSchema("all_in_order", emptyDataSchema);
const repeatEventSchema = eventSchema("repeat", emptyDataSchema);

export const flowEventSchema = z.discriminatedUnion("piece", [
  readScreenEventSchema,
  checkDoneEventSchema,
  listChoicesEventSchema,
  decisionModelEventSchema,
  chatModelEventSchema,
  actEventSchema,
  replayEventSchema,
  handBackEventSchema,
  firstThatWorksEventSchema,
  allInOrderEventSchema,
  repeatEventSchema,
]);
export type FlowEvent = z.infer<typeof flowEventSchema>;

export const recordingSchema = z
  .object(
    {
      format: z.literal(RECORDING_FORMAT, "Only recording format 1 is supported."),
      id: flowIdSchema,
      flow: flowSchema,
      task: recordingTaskSchema,
      device: recordingDeviceSchema,
      recorded: isoDateTimeSchema,
      result: recordingResultSchema,
      events: z
        .array(flowEventSchema, "List the events in an array.")
        .max(MAX_EVENTS, `Keep the recording to ${MAX_EVENTS} events or fewer.`),
    },
    "Write the recording as an object.",
  )
  .strict();
export type Recording = z.infer<typeof recordingSchema>;

export interface RecordingProblem {
  readonly event?: number;
  readonly node?: string;
  readonly message: string;
}

export type CheckRecordingResult =
  | { readonly ok: true; readonly recording: Recording }
  | { readonly ok: false; readonly problems: readonly RecordingProblem[] };

function makeProblem(event: number | undefined, node: string | undefined, message: string): RecordingProblem {
  if (event !== undefined && node !== undefined) return { event, node, message };
  if (event !== undefined) return { event, message };
  if (node !== undefined) return { node, message };
  return { message };
}

function schemaProblem(input: unknown, issue: SchemaIssue): RecordingProblem {
  const path = issue.path;
  let message = issueMessage(issue);
  if (path[0] === "flow") {
    const flow = isRecord(input) ? input.flow : undefined;
    const node = nodeIdAtPath(flow, path.slice(1));
    return makeProblem(undefined, node, `Flow: ${message}`);
  }
  if (path[0] === "events" && typeof path[1] === "number") {
    const index = path[1];
    let node: string | undefined;
    if (isRecord(input) && Array.isArray(input.events)) {
      const raw = input.events[index];
      if (isRecord(raw) && typeof raw.node === "string") node = raw.node;
    }
    return makeProblem(index, node, message);
  }
  const node = nodeIdAtPath(input, path);
  return makeProblem(undefined, node, message);
}

/** Checks a recording on disk: schema, node and piece in its flow, and event time order. Never throws. */
export function checkRecording(input: unknown): CheckRecordingResult {
  try {
    if (isRecord(input)) {
      const events = input.events;
      if (Array.isArray(events) && events.length > MAX_EVENTS) {
        return {
          ok: false,
          problems: [{ message: `Keep the recording to ${MAX_EVENTS} events or fewer.` }],
        };
      }
      const shape = flowShapeProblems(input.flow);
      if (shape.length > 0) {
        const problems = shape.map((problem) =>
          makeProblem(undefined, problem.node, `Flow: ${problem.message}`),
        );
        return { ok: false, problems };
      }
    }
    const parsed = recordingSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, problems: parsed.error.issues.map((issue) => schemaProblem(input, issue)) };
    }
    const recording = parsed.data;
    const problems: RecordingProblem[] = [];
    const nodes = new Map<string, { piece: string }>();
    for (const entry of flowNodes(recording.flow)) {
      if (!nodes.has(entry.node.id)) {
        nodes.set(entry.node.id, { piece: entry.node.piece });
      }
    }
    let previousAt: number | undefined;
    recording.events.forEach((event, index) => {
      const node = nodes.get(event.node);
      if (node === undefined) {
        problems.push({
          event: index,
          node: event.node,
          message: `Event ${index + 1} refers to node "${event.node}", which is not in the flow. Add the node to the flow or remove the event.`,
        });
      } else if (node.piece !== event.piece) {
        problems.push({
          event: index,
          node: event.node,
          message: `Event ${index + 1} is for piece "${event.piece}", but node "${event.node}" in the flow is "${node.piece}". Use the piece from the flow.`,
        });
      }
      if (previousAt !== undefined && event.at_ms < previousAt) {
        problems.push({
          event: index,
          node: event.node,
          message: `Event ${index + 1} starts at ${event.at_ms} ms, before the event before it. Put events in time order.`,
        });
      }
      previousAt = previousAt === undefined ? event.at_ms : Math.max(previousAt, event.at_ms);
    });
    if (problems.length > 0) return { ok: false, problems };
    return { ok: true, recording };
  } catch {
    return { ok: false, problems: [{ message: "The recording could not be read. Check that it is plain JSON." }] };
  }
}
