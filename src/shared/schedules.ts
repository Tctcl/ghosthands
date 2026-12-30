import { z } from "zod";
import { macroIdSchema } from "./macros.js";

/** A schedule id, generated as a UUID. */
export const scheduleIdSchema = z.string().uuid();

/** adb serials: USB serials, host:port, emulator-NNNN, mDNS names with dots and underscores. */
export const scheduleSerialSchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9._:-]+$/, "not an adb serial");

/** A local time of day, 00:00 to 23:59. */
export const scheduleTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "a time like 07:30");

export const scheduleEveryMinutesSchema = z.number().int().min(1).max(1440);

/** One slot's chosen device for a schedule, the same shape the window sends to startMacro. */
export const scheduleDeviceChoiceSchema = z
  .object({
    slot: z.string().regex(/^[a-z0-9][a-z0-9-]{0,30}$/, "a short device name such as phone"),
    device: z.string().min(1).max(300),
    display: z.string().min(1).max(200).optional(),
  })
  .strict();

const scheduleDevicesSchema = z.array(scheduleDeviceChoiceSchema).min(1).max(6).optional();

function hasScheduleDevice(value: { readonly serials: readonly string[]; readonly devices?: readonly unknown[] | undefined }): boolean {
  return value.serials.length > 0 || (value.devices?.length ?? 0) > 0;
}

const noDeviceIssue = { message: "Give at least one phone or device.", path: ["serials"] };

const dailyScheduleSchema = z
  .object({
    id: scheduleIdSchema,
    macroId: macroIdSchema,
    mode: z.literal("daily"),
    time: scheduleTimeSchema,
    /** Phone serials the macro runs on, in order. Older files use only this. Empty when `devices` is set. */
    serials: z.array(scheduleSerialSchema).max(32),
    /** One device choice per macro device slot, for browsers, programs and macros with several devices. */
    devices: scheduleDevicesSchema,
    enabled: z.boolean(),
  })
  .strict()
  .refine(hasScheduleDevice, noDeviceIssue);

const intervalScheduleSchema = z
  .object({
    id: scheduleIdSchema,
    macroId: macroIdSchema,
    mode: z.literal("interval"),
    everyMinutes: scheduleEveryMinutesSchema,
    serials: z.array(scheduleSerialSchema).max(32),
    devices: scheduleDevicesSchema,
    enabled: z.boolean(),
  })
  .strict()
  .refine(hasScheduleDevice, noDeviceIssue);

/** One saved schedule, stored in the app's data folder. */
export const scheduleSchema = z.discriminatedUnion("mode", [dailyScheduleSchema, intervalScheduleSchema]);
export type Schedule = z.infer<typeof scheduleSchema>;

/** What the window sends to create a schedule. The main process adds the id and enabled flag. */
export const scheduleInputSchema = z.discriminatedUnion("mode", [
  z
    .object({
      macroId: macroIdSchema,
      mode: z.literal("daily"),
      time: scheduleTimeSchema,
      serials: z.array(scheduleSerialSchema).max(32),
      devices: scheduleDevicesSchema,
      enabled: z.boolean().optional(),
    })
    .strict()
    .refine(hasScheduleDevice, noDeviceIssue),
  z
    .object({
      macroId: macroIdSchema,
      mode: z.literal("interval"),
      everyMinutes: scheduleEveryMinutesSchema,
      serials: z.array(scheduleSerialSchema).max(32),
      devices: scheduleDevicesSchema,
      enabled: z.boolean().optional(),
    })
    .strict()
    .refine(hasScheduleDevice, noDeviceIssue),
]);
export type ScheduleInput = z.infer<typeof scheduleInputSchema>;

/** Toggles a schedule on or off. */
export const scheduleUpdateSchema = z
  .object({
    id: scheduleIdSchema,
    enabled: z.boolean(),
  })
  .strict();
export type ScheduleUpdateInput = z.infer<typeof scheduleUpdateSchema>;

export type ScheduleResult =
  | { readonly ok: true; readonly schedule: Schedule }
  | { readonly ok: false; readonly error: string };

export type ScheduleDeleteResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string };

/** The next time a schedule should run, strictly after the given moment. */
export function nextScheduleRun(schedule: Schedule, after: Date): Date {
  if (schedule.mode === "interval") {
    return new Date(after.getTime() + schedule.everyMinutes * 60_000);
  }
  const [hoursText, minutesText] = schedule.time.split(":");
  const hours = Number(hoursText ?? "0");
  const minutes = Number(minutesText ?? "0");
  const candidate = new Date(after.getFullYear(), after.getMonth(), after.getDate(), hours, minutes, 0, 0);
  if (candidate.getTime() <= after.getTime()) {
    candidate.setDate(candidate.getDate() + 1);
  }
  return candidate;
}

/** Plain-words summary of when a schedule runs, for the window. */
export function describeSchedule(schedule: Schedule): string {
  if (schedule.mode === "daily") return `Daily at ${schedule.time}`;
  return `Every ${schedule.everyMinutes} minute${schedule.everyMinutes === 1 ? "" : "s"}`;
}
