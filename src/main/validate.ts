import { z } from "zod";
import type { CameraSettings, CameraSource } from "../shared/camera.js";
import {
  macroIdSchema,
  macroNameSchema,
  macroStepListSchema,
  normalizedPointSchema,
} from "../shared/macros.js";
import type { ScreenInput } from "../shared/screen.js";
import { CLIENT_IDS } from "./clients/clients.js";

/** adb serials: USB serials, host:port, emulator-NNNN, mDNS names with dots and underscores. */
export const serialSchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9._:-]+$/, "not an adb serial");

/** A room id or display id: "main" or a room such as room-1. */
export const roomIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9._:-]+$/, "not a room or display id");

const coordinate = z.number().finite().min(0).max(16384);

export const screenInputSchema: z.ZodType<ScreenInput> = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("touch"),
    action: z.enum(["down", "move", "up"]),
    x: coordinate,
    y: coordinate,
    pointerId: z.number().int().min(0).max(9).optional(),
  }),
  z.object({
    kind: z.literal("scroll"),
    x: coordinate,
    y: coordinate,
    dx: z.number().finite().min(-16).max(16),
    dy: z.number().finite().min(-16).max(16),
  }),
  z.object({ kind: z.literal("key"), keycode: z.number().int().min(0).max(400), ctrl: z.boolean() }),
  z.object({ kind: z.literal("text"), text: z.string().min(1).max(2000) }),
  z.object({ kind: z.literal("clipboard"), action: z.enum(["paste", "copy", "cut"]) }),
]);

/** A deep link or web URL: a lowercase scheme, no whitespace or quotes, at most 2000 characters. */
export const uriSchema = z
  .string()
  .min(1)
  .max(2000)
  .regex(
    /^[a-z][a-z0-9+.-]*:[^\s"'`]+$/,
    "a URI with a lowercase scheme and no spaces or quotes, such as https://example.com",
  )
  .refine(
    (value) => !Array.from(value).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127),
    "a URI with no control characters",
  );

export const SETTINGS_PAGES = [
  "SETTINGS",
  "WIFI_SETTINGS",
  "BLUETOOTH_SETTINGS",
  "APPLICATION_SETTINGS",
  "DISPLAY_SETTINGS",
  "SOUND_SETTINGS",
  "LOCATION_SOURCE_SETTINGS",
  "SECURITY_SETTINGS",
  "DATE_SETTINGS",
  "ACCESSIBILITY_SETTINGS",
  "DEVELOPMENT_SETTINGS",
  "INTERNAL_STORAGE_SETTINGS",
] as const;

export const settingsPageSchema = z.enum(SETTINGS_PAGES);
export type SettingsPage = z.infer<typeof settingsPageSchema>;

export const promptIdSchema = z.string().uuid();
export const copyTextSchema = z.string().min(1).max(10_000);
export const clientIdSchema = z.enum(CLIENT_IDS);
export const configureClientsSchema = z.array(clientIdSchema).max(CLIENT_IDS.length);

export const createMacroSchema = z
  .object({
    name: macroNameSchema,
    steps: macroStepListSchema,
  })
  .strict();

export const updateMacroSchema = z
  .object({
    id: macroIdSchema,
    name: macroNameSchema.optional(),
    steps: macroStepListSchema.optional(),
  })
  .strict()
  .refine((value) => value.name !== undefined || value.steps !== undefined, {
    message: "Give a new name or new steps.",
  });

export const runMacroSchema = z
  .object({
    serial: serialSchema,
    id: macroIdSchema,
    display: roomIdSchema.optional(),
  })
  .strict();

export const runMacroManySchema = z
  .object({
    targets: z
      .array(
        z
          .object({
            serial: serialSchema,
            display: roomIdSchema.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(32),
    id: macroIdSchema,
  })
  .strict();

export const screenQualitySchema = z
  .object({
    serial: serialSchema,
    display: roomIdSchema.optional(),
    quality: z.enum(["full", "grid"]),
  })
  .strict();

export const macroTargetAtSchema = z
  .object({
    serial: serialSchema,
    point: normalizedPointSchema,
  })
  .strict();

export const cameraSourceSchema: z.ZodType<CameraSource> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("facing"), facing: z.enum(["front", "back"]) }).strict(),
  z.object({ kind: z.literal("id"), id: z.string().max(64).regex(/^\d+(,\d+)*$/, "a camera id such as 0") }).strict(),
]);

export const cameraSettingsSchema: z.ZodType<CameraSettings> = z
  .object({
    serial: serialSchema,
    camera: cameraSourceSchema,
    width: z.number().int().min(160).max(7680),
    height: z.number().int().min(120).max(4320),
    fps: z.number().int().min(1).max(120),
    mic: z.boolean(),
    phoneSpeaker: z.boolean(),
  })
  .strict();

/** A screenshot from the window: JPEG bytes, at most 10 MB. */
export const captureResultSchema = z.union([
  z.object({
    id: promptIdSchema,
    ok: z.literal(true),
    data: z.instanceof(Uint8Array).refine((d) => d.length > 0 && d.length <= 10 * 1024 * 1024, "bad image size"),
  }),
  z.object({ id: promptIdSchema, ok: z.literal(false), error: z.string().max(500) }),
]);
