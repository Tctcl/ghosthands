import { z } from "zod";
import { ACTION_PERMISSIONS, ACTIONS } from "../actions/registry.js";
import {
  ACTION_OUTCOMES,
  ADB_SOURCES,
  AGENT_PROGRAMS,
  APP_LANGUAGES,
  CAPABILITY_STATUSES,
  CONNECTION_TYPES,
  COUNT_RANGES,
  CRASH_PLACES,
  FAILURE_AREAS,
  FAILURE_CODES,
  FEATURES,
  FIRST_PICTURE_RANGES,
  INSTALL_TYPES,
  NONZERO_COUNT_RANGES,
  OPERATING_SYSTEMS,
  PERMISSION_ANSWERS,
  PHONES_AT_ONCE_RANGES,
  RECONNECT_RANGES,
  RUN_LENGTH_RANGES,
  SETUP_STEPS,
  SETUP_TIME_RANGES,
  SMOOTHNESS_RANGES,
  TIME_SINCE_INSTALL_RANGES,
  TIMELINE_CONTROLS,
  TIMELINE_PAGES,
  UPDATE_RESULTS,
} from "./enums.js";

export const MAX_REPORT_BYTES = 256 * 1024;
export const MAX_TIMELINE_EVENTS_PER_PART = 2000;
export const MAX_TIMELINE_EVENTS_PER_RUN = 20000;
export const MAX_PART = 100000;
export const MAX_TIMELINE_SECONDS = 7 * 24 * 60 * 60;
export const MAX_TIMELINE_SEQUENCE = 1_000_000;

const boundedInt = (max: number) => z.number().int().min(0).max(max);

export const runIdSchema = z.string().regex(/^[0-9a-f]{32}$/, "a 128-bit lowercase hex run code");

/** Phone models: max 40 characters of letters, digits, space and a few safe symbols. Never a name or note. */
export const phoneModelSchema = z
  .string()
  .min(1)
  .max(40)
  .regex(/^[A-Za-z0-9 ._+()-]+$/, "not a phone model code");

export const appVersionSchema = z
  .string()
  .regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}(-(alpha|beta|rc)\.\d{1,4})?$/, "an app version such as 1.2.3 or 0.1.0-alpha.1");
export const androidVersionSchema = z.string().regex(/^\d{1,2}(\.\d{1,2}){0,2}$/, "numeric Android version");

export const failureCodeSchema = z.enum(FAILURE_CODES);
export const featureSchema = z.enum(FEATURES);
export const agentProgramSchema = z.enum(AGENT_PROGRAMS);

export const ACTION_IDS: readonly string[] = ACTIONS.map((action) => action.id);
const ACTION_ID_SET = new Set(ACTION_IDS);

export const actionIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]*$/, "an action id")
  .refine((value) => ACTION_ID_SET.has(value), "an action id from the registry");

/** A phone is only a number within one run, never a serial. */
export const MAX_PHONES = 50;
const phoneNumberSchema = z.number().int().min(1).max(MAX_PHONES);

const capabilityResultSchema = z
  .object({
    status: z.enum(CAPABILITY_STATUSES),
    failure: failureCodeSchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.status === "failed" && value.failure === undefined) {
      context.addIssue({
        code: "custom",
        path: ["failure"],
        message: "a failed capability needs a failure code",
      });
    }
    if (value.status !== "failed" && value.failure !== undefined) {
      context.addIssue({
        code: "custom",
        path: ["failure"],
        message: "only a failed capability has a failure code",
      });
    }
  });

const capabilitiesSchema = z
  .object({
    screen: capabilityResultSchema,
    files: capabilityResultSchema,
    camera: capabilityResultSchema,
    "dual-camera": capabilityResultSchema,
    "virtual-camera": capabilityResultSchema,
    "extra-screen": capabilityResultSchema,
    sound: capabilityResultSchema,
  })
  .strict();

export const usagePhoneSchema = z
  .object({
    phone: phoneNumberSchema,
    model: phoneModelSchema,
    android: androidVersionSchema,
    connection: z.enum(CONNECTION_TYPES),
    capabilities: capabilitiesSchema,
  })
  .strict();

export const usagePhonesSchema = z
  .array(usagePhoneSchema)
  .max(MAX_PHONES)
  .superRefine((phones, context) => {
    const seen = new Set<number>();
    for (const [index, phone] of phones.entries()) {
      if (seen.has(phone.phone)) {
        context.addIssue({ code: "custom", path: [index, "phone"], message: "phone numbers must be unique" });
      }
      seen.add(phone.phone);
    }
  });

export const usageBasicsSchema = z
  .object({
    app_version: appVersionSchema,
    os: z.enum(OPERATING_SYSTEMS),
    language: z.enum(APP_LANGUAGES),
    install_type: z.enum(INSTALL_TYPES),
    first_open_today: z.boolean(),
    first_open_week: z.boolean(),
    first_open_month: z.boolean(),
    time_since_install: z.enum(TIME_SINCE_INSTALL_RANGES),
    run_length: z.enum(RUN_LENGTH_RANGES),
    phones_at_once: z.enum(PHONES_AT_ONCE_RANGES),
    last_run_crashed: z.boolean(),
  })
  .strict();

export const usageFailureSchema = z
  .object({
    code: failureCodeSchema,
    area: z.enum(FAILURE_AREAS),
    count: z.enum(NONZERO_COUNT_RANGES),
  })
  .strict();

export const usageSetupSchema = z
  .object({
    last_step: z.enum(SETUP_STEPS),
    help_shown: z.boolean(),
    first_phone_connected: z.boolean(),
    time_taken: z.enum(SETUP_TIME_RANGES),
    adb_source: z.enum(ADB_SOURCES),
    last_update_result: z.enum(UPDATE_RESULTS),
  })
  .strict();

export const usageProblemsSchema = z
  .object({
    failures: z.array(usageFailureSchema).max(100),
    crash_place: z.enum(CRASH_PLACES).optional(),
    setup: usageSetupSchema.optional(),
  })
  .strict();

export const usageFeatureResultSchema = z
  .object({
    feature: featureSchema,
    opened: z.boolean(),
    worked: z.boolean(),
    failed: z.boolean(),
  })
  .strict();

export const usageFeatureTotalsSchema = z
  .object({
    screen_minutes: boundedInt(1_000_000),
    people_taps: boundedInt(1_000_000_000),
    agent_taps: boundedInt(1_000_000_000),
    macros_run: boundedInt(1_000_000),
    files_copied: boundedInt(10_000_000),
  })
  .strict();

export const usageFeaturesSchema = z
  .object({
    items: z.array(usageFeatureResultSchema).max(FEATURES.length),
    time_to_first_picture: z.enum(FIRST_PICTURE_RANGES).optional(),
    smoothness: z.enum(SMOOTHNESS_RANGES).optional(),
    reconnects: z.enum(RECONNECT_RANGES).optional(),
    totals: usageFeatureTotalsSchema,
  })
  .strict();

export const usageActionCountSchema = z
  .object({
    action: actionIdSchema,
    worked: z.enum(COUNT_RANGES),
    failed: z.enum(COUNT_RANGES),
  })
  .strict();

export const usagePermissionsSchema = z
  .object({
    allowed: boundedInt(1_000_000),
    denied: boundedInt(1_000_000),
    unanswered: boundedInt(1_000_000),
  })
  .strict();

export const usageAgentsSchema = z
  .object({
    programs: z.array(agentProgramSchema).max(AGENT_PROGRAMS.length),
    actions: z.array(usageActionCountSchema).max(300),
    permissions: usagePermissionsSchema,
  })
  .strict();

const eventBase = {
  t: boundedInt(MAX_TIMELINE_SECONDS),
  n: boundedInt(MAX_TIMELINE_SEQUENCE),
};

const phoneEventBase = {
  ...eventBase,
  phone: phoneNumberSchema,
};

export const usageTimelineEventSchema = z.discriminatedUnion("kind", [
  z.object({ ...eventBase, kind: z.literal("page_opened"), page: z.enum(TIMELINE_PAGES) }).strict(),
  z.object({ ...eventBase, kind: z.literal("setup_step"), step: z.enum(SETUP_STEPS) }).strict(),
  z.object({ ...phoneEventBase, kind: z.literal("phone_connected"), connection: z.enum(CONNECTION_TYPES) }).strict(),
  z.object({ ...phoneEventBase, kind: z.literal("phone_lost") }).strict(),
  z.object({ ...phoneEventBase, kind: z.literal("screen_started") }).strict(),
  z.object({ ...phoneEventBase, kind: z.literal("screen_first_picture") }).strict(),
  z.object({ ...phoneEventBase, kind: z.literal("screen_stopped") }).strict(),
  z.object({ ...phoneEventBase, kind: z.literal("screen_failed"), code: failureCodeSchema }).strict(),
  z.object({ ...eventBase, kind: z.literal("feature_opened"), feature: featureSchema }).strict(),
  z.object({ ...eventBase, kind: z.literal("feature_worked"), feature: featureSchema }).strict(),
  z.object({ ...eventBase, kind: z.literal("feature_failed"), feature: featureSchema, code: failureCodeSchema }).strict(),
  z.object({ ...eventBase, kind: z.literal("button"), control: z.enum(TIMELINE_CONTROLS) }).strict(),
  z.object({ ...eventBase, kind: z.literal("agent_connected"), program: agentProgramSchema }).strict(),
  z
    .object({
      ...eventBase,
      kind: z.literal("agent_action"),
      action: actionIdSchema,
      outcome: z.enum(ACTION_OUTCOMES),
    })
    .strict(),
  z
    .object({
      ...eventBase,
      kind: z.literal("permission_answered"),
      answer: z.enum(PERMISSION_ANSWERS),
      permission: z.enum(ACTION_PERMISSIONS),
    })
    .strict(),
  z.object({ ...eventBase, kind: z.literal("pause"), paused: z.boolean() }).strict(),
  z.object({ ...eventBase, kind: z.literal("problem"), code: failureCodeSchema }).strict(),
  z.object({ ...eventBase, kind: z.literal("quit") }).strict(),
]);

export const usageTimelineSchema = z
  .array(usageTimelineEventSchema)
  .max(MAX_TIMELINE_EVENTS_PER_PART);

/** State categories of one run: a newer part replaces the whole state. */
export const usageStateSchema = z
  .object({
    basics: usageBasicsSchema.optional(),
    phones: usagePhonesSchema.optional(),
    problems: usageProblemsSchema.optional(),
    features: usageFeaturesSchema.optional(),
    agents: usageAgentsSchema.optional(),
  })
  .strict();

export const usageReportSchema = z
  .object({
    format: z.literal(1),
    run: runIdSchema,
    part: z.number().int().min(0).max(MAX_PART),
    final: z.boolean(),
    late: z.boolean(),
    basics: usageBasicsSchema.optional(),
    phones: usagePhonesSchema.optional(),
    problems: usageProblemsSchema.optional(),
    features: usageFeaturesSchema.optional(),
    agents: usageAgentsSchema.optional(),
    timeline: usageTimelineSchema.optional(),
  })
  .strict();

export type UsagePhone = z.infer<typeof usagePhoneSchema>;
export type UsageBasics = z.infer<typeof usageBasicsSchema>;
export type UsageProblems = z.infer<typeof usageProblemsSchema>;
export type UsageFeatures = z.infer<typeof usageFeaturesSchema>;
export type UsageAgents = z.infer<typeof usageAgentsSchema>;
export type UsageTimelineEvent = z.infer<typeof usageTimelineEventSchema>;
export type UsageState = z.infer<typeof usageStateSchema>;
export type UsageReport = z.infer<typeof usageReportSchema>;

export type UsageReportParse =
  | { readonly ok: true; readonly report: UsageReport }
  | { readonly ok: false; readonly error: string };

/** Parses an untrusted report value. Never includes input text in the error. */
export function parseUsageReport(input: unknown): UsageReportParse {
  const result = usageReportSchema.safeParse(input);
  if (result.success) return { ok: true, report: result.data };
  const first = result.error.issues[0];
  const where = first === undefined ? "" : ` at ${first.path.map(String).join(".") || "report"}`;
  return { ok: false, error: `The report is not valid${where}.` };
}

/** The state categories present in a report, and the sharing level they add up to. */
export function usageStateFromReport(report: UsageReport): UsageState {
  return {
    ...(report.basics === undefined ? {} : { basics: report.basics }),
    ...(report.phones === undefined ? {} : { phones: report.phones }),
    ...(report.problems === undefined ? {} : { problems: report.problems }),
    ...(report.features === undefined ? {} : { features: report.features }),
    ...(report.agents === undefined ? {} : { agents: report.agents }),
  };
}

export type SharingLevel = "all" | "basics" | "none" | "custom";

export function sharingLevelOfState(state: UsageState, hasTimeline = false): SharingLevel {
  const has = {
    basics: state.basics !== undefined,
    phones: state.phones !== undefined,
    problems: state.problems !== undefined,
    features: state.features !== undefined,
    agents: state.agents !== undefined,
    timeline: hasTimeline,
  };
  if (has.basics && has.phones && has.problems && has.features && has.agents && has.timeline) return "all";
  if (has.basics && has.phones && has.problems && !has.features && !has.agents && !has.timeline) return "basics";
  if (!has.basics && !has.phones && !has.problems && !has.features && !has.agents && !has.timeline) return "none";
  return "custom";
}
