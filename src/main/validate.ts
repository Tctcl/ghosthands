import { z } from "zod";
import type { CameraSettings, CameraSource } from "../shared/camera.js";
import { proChangeSchema } from "../shared/pro-camera.js";
import type { PermissionAnswer } from "../shared/agents.js";
import type { QuestionReply } from "../shared/questions.js";
import {
  macroDeviceSchema,
  macroIdSchema,
  macroKeyModifiersSchema,
  macroKeySchema,
  macroNameSchema,
  macroStepListSchema,
  normalizedPointSchema,
} from "../shared/macros.js";
import type { ScreenInput } from "../shared/screen.js";
import { isWifiAddress } from "../shared/wifi.js";
import { CLIENT_IDS } from "./clients/clients.js";
import { packageNameSchema, roomIdSchema, serialSchema } from "../shared/actions/schemas.js";
import { deviceOrientationSchema } from "../shared/orientation.js";
import { pinSchema } from "../shared/device-pins.js";
import { isSafeAndroidPath } from "../shared/files.js";
import { SIGNATURE_LENGTH } from "../shared/screen-signature.js";

export {
  broadcastInputSchema,
  broadcastRequestSchema,
  emulatorCreateSchema,
  fastbootIdentifySchema,
  fastbootRebootSchema,
  pullFolderSchema,
  rescueFolderSchema,
  rescueSerialSchema,
  roomIdSchema,
  serialSchema,
  setOrientationInputSchema,
  settingsPageSchema,
  speakSchema,
  uriSchema,
  wifiPairSchema,
  switchBackupSavesSchema,
  switchChooseFilesSchema,
  switchChooseFolderSchema,
  switchCopyFromSchema,
  switchCopyToSchema,
  switchHbmenuFixSchema,
  switchInputActionSchema,
  switchInstallHomebrewSchema,
  switchListFilesSchema,
  switchNetworkInstallSchema,
  switchOpenHbmenuSchema,
  switchProbeSchema,
  switchPullAlbumSchema,
  switchReleaseCheckSchema,
  switchRestoreSavesSchema,
  switchScreenshotSchema,
  switchSdInstallSchema,
  doctorListInputSchema,
  doctorCheckInputSchema,
  doctorFixInputSchema,
  type SettingsPage,
} from "../shared/actions/schemas.js";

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

export const promptIdSchema = z.string().uuid();
export const copyTextSchema = z.string().min(1).max(10_000);
export const tokenNameSchema = z.string().min(1).max(64);
export const namedTokenIdSchema = z.string().uuid();
export const permissionAnswerSchema: z.ZodType<PermissionAnswer | boolean> = z.union([
  z.boolean(),
  z.enum(["allow", "deny", "always", "yolo_light"]),
]);
export const questionReplySchema: z.ZodType<QuestionReply> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("decline") }).strict(),
  z.object({ kind: z.literal("choice"), index: z.number().int().min(0).max(5) }).strict(),
  z.object({ kind: z.literal("text"), text: z.string().min(1).max(10_000) }).strict(),
]);
export const clientIdSchema = z.enum(CLIENT_IDS);
export const configureClientsSchema = z.array(clientIdSchema).max(CLIENT_IDS.length);
export const clientPreviewRequestSchema = z
  .object({
    id: clientIdSchema,
    action: z.enum(["setup", "remove"]),
  })
  .strict();

const macroAboutSchema = z.string().trim().min(1).max(300);
const macroDevicesSchema = z.array(macroDeviceSchema).min(1).max(6);

export const createMacroSchema = z
  .object({
    name: macroNameSchema,
    steps: macroStepListSchema,
    about: macroAboutSchema.optional(),
    devices: macroDevicesSchema.optional(),
  })
  .strict();

export const updateMacroSchema = z
  .object({
    id: macroIdSchema,
    name: macroNameSchema.optional(),
    about: macroAboutSchema.optional(),
    devices: macroDevicesSchema.optional(),
    steps: macroStepListSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined ||
      value.about !== undefined ||
      value.devices !== undefined ||
      value.steps !== undefined,
    { message: "Give a new name, about text, devices or steps." },
  );

export const macroDeviceChoiceSchema = z
  .object({
    slot: z.string().regex(/^[a-z0-9][a-z0-9-]{0,30}$/, "a short name such as phone or shop-tab"),
    device: z.string().trim().min(1).max(200),
    display: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export const macroStartSchema = z
  .object({
    macroId: macroIdSchema,
    devices: z.array(macroDeviceChoiceSchema).min(1).max(6),
    params: z.record(z.string().min(1).max(100), z.string().max(2000)).optional(),
  })
  .strict();
export const macroStartInputSchema = macroStartSchema;

export const macroRunIdSchema = z.string().min(1).max(100);
export const macroStopSchema = macroRunIdSchema;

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

export const virtualDisplayConfigSchema = z
  .object({
    width: z.number().int().min(200).max(4096),
    height: z.number().int().min(200).max(4096),
    dpi: z.number().int().min(72).max(1000),
  })
  .strict();

export const screenStartOptionsSchema = z
  .object({
    keepScreenOff: z.boolean().optional(),
    app: packageNameSchema.optional(),
    androidDisplayId: z.number().int().min(0).max(64).optional(),
    virtualDisplay: virtualDisplayConfigSchema.optional(),
  })
  .strict();

export const startVirtualDisplayRequestSchema = z
  .object({
    serial: serialSchema.optional(),
    width: z.number().int().min(200).max(4096).optional(),
    height: z.number().int().min(200).max(4096).optional(),
    dpi: z.number().int().min(72).max(1000).optional(),
    app: packageNameSchema.optional(),
    keepScreenOff: z.boolean().optional(),
  })
  .strict();

export const unlockRequestSchema = z
  .object({
    serial: serialSchema,
  })
  .strict();

export const devicePinSetRequestSchema = z
  .object({
    serial: serialSchema,
    pin: pinSchema,
  })
  .strict();

export const devicePinClearRequestSchema = z
  .object({
    serial: serialSchema,
  })
  .strict();

export const popoutStageSchema = z
  .object({
    serial: serialSchema,
    display: roomIdSchema.optional(),
  })
  .strict();

export const popoutAlwaysOnTopSchema = z
  .object({
    serial: serialSchema,
    display: roomIdSchema.optional(),
    alwaysOnTop: z.boolean(),
  })
  .strict();

export const stageFullscreenSchema = z.boolean();

export const orientationRequestSchema = z
  .object({
    serial: serialSchema,
    orientation: deviceOrientationSchema,
  })
  .strict();

export const macroTargetAtSchema = z
  .object({
    serial: serialSchema,
    point: normalizedPointSchema,
  })
  .strict();

// ---- Rescue and Connect ----

export const qrPairSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9._-]+$/, "a QR service name with letters, digits, dots, dashes or underscores"),
    password: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9._-]+$/, "a QR password with letters, digits, dots, dashes or underscores"),
  })
  .strict();

export const manualConnectSchema = z
  .object({
    address: wifiDeviceAddressSchema,
  })
  .strict();

export const connectSerialSchema = z
  .object({
    serial: serialSchema,
  })
  .strict();

export const cameraSourceSchema: z.ZodType<CameraSource> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("facing"), facing: z.enum(["front", "back"]) }).strict(),
  z.object({ kind: z.literal("id"), id: z.string().max(64).regex(/^\d{1,4}(?::\d{1,4})?(?:,\d+)*$/, "a camera id such as 0 or 0:5"), facing: z.enum(["front", "back"]).optional() }).strict(),
]);

export const cameraSettingsSchema: z.ZodType<CameraSettings> = z
  .object({
    serial: serialSchema,
    audioOnly: z.boolean(),
    camera: cameraSourceSchema,
    width: z.number().int().min(160).max(7680),
    height: z.number().int().min(120).max(4320),
    fps: z.number().int().min(1).max(240),
    mic: z.boolean(),
    phoneSpeaker: z.boolean(),
    audioSampleRate: z.union([z.literal(48_000), z.literal(44_100), z.literal(32_000), z.literal(16_000)]),
    audioChannels: z.union([z.literal(1), z.literal(2)]),
    audioBufferMs: z.union([z.literal(40), z.literal(80), z.literal(160)]),
    pro: proChangeSchema.optional(),
  })
  .strict();

export const dualCameraStartSchema = z.object({ serial: serialSchema }).strict();

/** A screenshot from the window: JPEG bytes, at most 10 MB. */
export const captureResultSchema = z.union([
  z.object({
    id: promptIdSchema,
    ok: z.literal(true),
    data: z.instanceof(Uint8Array).refine((d) => d.length > 0 && d.length <= 10 * 1024 * 1024, "bad image size"),
  }),
  z.object({ id: promptIdSchema, ok: z.literal(false), error: z.string().max(500) }),
]);

/** A screen signature from the window: exactly 32 x 64 grayscale bytes. */
export const signatureResultSchema = z.union([
  z.object({
    id: promptIdSchema,
    ok: z.literal(true),
    data: z
      .instanceof(Uint8Array)
      .refine((d) => d.length === SIGNATURE_LENGTH, "bad signature size"),
  }),
  z.object({ id: promptIdSchema, ok: z.literal(false), error: z.string().max(500) }),
]);

const localBrowsePathSchema = z.string().min(1).max(1024);
const androidBrowsePathSchema = z
  .string()
  .max(1024)
  .refine(isSafeAndroidPath, "a path under /sdcard with no .. segments");

/** Lists a folder inside the chosen PC root. */
export const filesListLocalSchema = z.object({ path: localBrowsePathSchema.optional() }).strict();

/** Lists a folder on the phone under /sdcard. */
export const filesListAndroidSchema = z
  .object({ serial: serialSchema, path: androidBrowsePathSchema })
  .strict();

/** Copies a phone path into a folder inside the chosen PC root. */
export const filesPullAndroidSchema = z
  .object({ serial: serialSchema, remote_path: androidBrowsePathSchema, local_dir: localBrowsePathSchema })
  .strict();

/** Copies a file or folder from the chosen PC root onto the phone. */
export const filesPushAndroidSchema = z
  .object({ serial: serialSchema, local_path: localBrowsePathSchema, remote_dir: androidBrowsePathSchema })
  .strict();

/** Reads a preview of one file on this PC. */
export const filesPreviewLocalSchema = z.object({ path: localBrowsePathSchema }).strict();

/** Reads a preview of one file on the phone. */
export const filesPreviewAndroidSchema = z
  .object({ serial: serialSchema, path: androidBrowsePathSchema })
  .strict();
