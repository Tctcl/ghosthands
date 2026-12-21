import { z } from "zod";
import type { CameraSettings, CameraSource } from "../shared/camera.js";
import type { PermissionAnswer } from "../shared/agents.js";
import {
  macroIdSchema,
  macroKeyModifiersSchema,
  macroKeySchema,
  macroNameSchema,
  macroStepListSchema,
  normalizedPointSchema,
} from "../shared/macros.js";
import type { BroadcastInput, ScreenInput } from "../shared/screen.js";
import { isWifiAddress } from "../shared/wifi.js";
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
  z
    .object({
      kind: z.literal("hidKey"),
      key: macroKeySchema,
      modifiers: macroKeyModifiersSchema.optional(),
    })
    .strict(),
  z.object({ kind: z.literal("hidText"), text: z.string().min(1).max(2000) }).strict(),
  z.object({ kind: z.literal("clipboard"), action: z.enum(["paste", "copy", "cut"]) }),
]);

export const broadcastInputSchema: z.ZodType<BroadcastInput> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("tap"), point: normalizedPointSchema }).strict(),
  z
    .object({
      kind: z.literal("swipe"),
      from: normalizedPointSchema,
      to: normalizedPointSchema,
      durationMs: z.number().int().min(50).max(10_000),
    })
    .strict(),
  z
    .object({
      kind: z.literal("scroll"),
      point: normalizedPointSchema,
      dx: z.number().finite().min(-16).max(16),
      dy: z.number().finite().min(-16).max(16),
    })
    .strict(),
  z.object({ kind: z.literal("key"), keycode: z.number().int().min(0).max(400), ctrl: z.boolean() }).strict(),
  z.object({ kind: z.literal("text"), text: z.string().min(1).max(2000) }).strict(),
  z
    .object({
      kind: z.literal("hidKey"),
      key: macroKeySchema,
      modifiers: macroKeyModifiersSchema.optional(),
    })
    .strict(),
  z.object({ kind: z.literal("hidText"), text: z.string().min(1).max(2000) }).strict(),
]);

export const broadcastRequestSchema = z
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
    input: broadcastInputSchema,
  })
  .strict();

export const wifiDeviceAddressSchema = z
  .string()
  .max(300)
  .refine(isWifiAddress, "a Wi-Fi device address such as 192.168.1.20:5555");

export const wifiDeviceEnabledSchema = z
  .object({
    address: wifiDeviceAddressSchema,
    enabled: z.boolean(),
  })
  .strict();

export const wifiDeviceAddressRequestSchema = z
  .object({
    address: wifiDeviceAddressSchema,
  })
  .strict();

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
export const tokenNameSchema = z.string().min(1).max(64);
export const namedTokenIdSchema = z.string().uuid();
export const permissionAnswerSchema: z.ZodType<PermissionAnswer | boolean> = z.union([
  z.boolean(),
  z.enum(["allow", "deny", "always"]),
]);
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

// ---- Rescue ----

const wifiHostSchema = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .regex(/^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/, "an IP address or host name such as 192.168.1.20");

const portSchema = z.number().int().min(1).max(65535);

export const wifiPairSchema = z
  .object({
    host: wifiHostSchema,
    pairingPort: portSchema,
    code: z.string().regex(/^\d{6}$/, "the 6-digit pairing code shown on the phone"),
    connectPort: portSchema,
  })
  .strict();

export const fastbootIdentifySchema = z
  .object({
    serial: serialSchema.optional(),
  })
  .strict();

export const fastbootRebootSchema = z
  .object({
    serial: serialSchema,
  })
  .strict();

export const emulatorCreateSchema = z
  .object({
    product: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_]{1,32}$/, "a codename such as cheetah")
      .optional(),
  })
  .strict();

/** A safe folder path under /sdcard, such as DCIM or Android/media/com.whatsapp/WhatsApp/Media. */
export const rescueFolderSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine(
    (value) =>
      !value.startsWith("/") &&
      !value.includes("\\") &&
      value
        .split("/")
        .every(
          (segment) =>
            segment !== "" &&
            segment !== "." &&
            segment !== ".." &&
            /^[A-Za-z0-9 ._+-]{1,100}$/.test(segment),
        ),
    "a folder name under /sdcard with no .. or leading slash",
  );

export const rescueSerialSchema = z
  .object({
    serial: serialSchema,
  })
  .strict();

export const pullFolderSchema = z
  .object({
    serial: serialSchema,
    folder: rescueFolderSchema,
  })
  .strict();

export const speakSchema = z
  .object({
    text: z.string().trim().min(1).max(500),
  })
  .strict();

export const cameraSourceSchema: z.ZodType<CameraSource> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("facing"), facing: z.enum(["front", "back"]) }).strict(),
  z.object({ kind: z.literal("id"), id: z.string().max(64).regex(/^\d+(,\d+)*$/, "a camera id such as 0") }).strict(),
]);

export const cameraSettingsSchema: z.ZodType<CameraSettings> = z
  .object({
    serial: serialSchema,
    audioOnly: z.boolean(),
    camera: cameraSourceSchema,
    width: z.number().int().min(160).max(7680),
    height: z.number().int().min(120).max(4320),
    fps: z.number().int().min(1).max(120),
    mic: z.boolean(),
    phoneSpeaker: z.boolean(),
    audioSampleRate: z.union([z.literal(48_000), z.literal(44_100), z.literal(32_000), z.literal(16_000)]),
    audioChannels: z.union([z.literal(1), z.literal(2)]),
    audioBufferMs: z.union([z.literal(40), z.literal(80), z.literal(160)]),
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
