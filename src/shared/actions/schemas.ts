import { KNOWLEDGE_SCOPES, KNOWLEDGE_TYPES, MAX_ENTRY_LENGTH } from "../knowledge.js";
import { parseScope } from "../scope.js";
import { z } from "zod";
import { CURSOR_COLORS, CURSOR_FACES, CURSOR_HATS } from "../cursors.js";
import { gamePlayDirectionSchema, MAX_GAME_MOVES, MAX_GAME_PLAY_MS } from "../game-play.js";
import { adapterNameSchema, adapterRuleSchema, areaSchema, conditionSchema } from "../adapters/schema.js";
import { gamePackageSchema } from "../games.js";
import {
  macroDeviceSchema,
  macroIdSchema,
  macroKeyModifiersSchema,
  macroKeySchema,
  macroNameSchema,
  macroSchema,
  macroStepListSchema,
  normalizedPointSchema,
} from "../macros.js";
import { deviceOrientationSchema } from "../orientation.js";
import {
  switchIpSchema,
  switchRelativePathSchema,
  switchRemotePathSchema,
} from "../switch.js";
import { writtenHelperSchema } from "../written-helpers.js";
import { isWifiAddress } from "../wifi.js";
import { isSafeAndroidPath } from "../files.js";
import { cameraProFieldSchemas, hasProSettings } from "./camera.js";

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

export const coordinateSchema = z.number().int().min(0).max(16384);
export const thenUiTreeSchema = z.boolean().optional();
export const packageNameSchema = z
  .string()
  .regex(/^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$/, "a package name such as com.android.chrome");

export const selectorFields = {
  text: z.string().min(1).max(500).optional(),
  resource_id: z.string().min(1).max(500).optional(),
  content_description: z.string().min(1).max(500).optional(),
  class: z.string().min(1).max(200).optional(),
};

export const selectorRefine = {
  message: "give at least one of text, resource_id, content_description or class",
  path: ["text"],
};

export function hasSelector(value: {
  readonly text?: string | undefined;
  readonly resource_id?: string | undefined;
  readonly content_description?: string | undefined;
  readonly class?: string | undefined;
}): boolean {
  return (
    value.text !== undefined ||
    value.resource_id !== undefined ||
    value.content_description !== undefined ||
    value.class !== undefined
  );
}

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

export const SCROLL_DIRECTIONS = ["up", "down", "left", "right"] as const;
export type ScrollDirection = (typeof SCROLL_DIRECTIONS)[number];
export const SCROLL_AMOUNTS = ["small", "page"] as const;
export type ScrollAmount = (typeof SCROLL_AMOUNTS)[number];

export const AGENT_KEY_NAMES = [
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
export type AgentKeyName = (typeof AGENT_KEY_NAMES)[number];

export const logcatTagSchema = z
  .string()
  .regex(/^[A-Za-z0-9._:-]{1,64}$/, "a tag of letters, digits, dots, colons, underscores or hyphens");

/** Accepts either a JSON boolean or the query-string spelling true/false. */
export const booleanishSchema = z.union([z.boolean(), z.literal("true"), z.literal("false")]);
export function booleanish(value: boolean | "true" | "false" | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value === "boolean") return value;
  return value === "true";
}

/** Accepts either a JSON number or its query-string spelling. */
export const numberishSchema = z.union([
  z.number().int(),
  z.string().regex(/^\d{1,10}$/, "a whole number"),
]);
export function numberish(value: number | string | undefined): number | undefined {
  if (value === undefined) return undefined;
  return typeof value === "number" ? value : Number.parseInt(value, 10);
}

// ---- Shared device action inputs ----

export const serialInputSchema = z
  .object({
    serial: serialSchema.optional(),
  })
  .strict();

export const deviceDisplayInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
  })
  .strict();

export const tapInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    x: coordinateSchema,
    y: coordinateSchema,
    then_ui_tree: thenUiTreeSchema,
  })
  .strict();

export const tapElementInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    index: z.number().int().min(1).optional(),
    ...selectorFields,
    then_ui_tree: thenUiTreeSchema,
  })
  .strict()
  .refine((value) => value.index !== undefined || hasSelector(value), selectorRefine);

export const longPressInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    x: coordinateSchema,
    y: coordinateSchema,
    duration_ms: z.number().int().min(100).max(10_000).default(600),
  })
  .strict();

export const swipeInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    x1: coordinateSchema,
    y1: coordinateSchema,
    x2: coordinateSchema,
    y2: coordinateSchema,
    duration_ms: z.number().int().min(50).max(10_000).default(300),
    then_ui_tree: thenUiTreeSchema,
  })
  .strict();

export const scrollInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    direction: z.enum(SCROLL_DIRECTIONS),
    amount: z.enum(SCROLL_AMOUNTS).default("page"),
    x: coordinateSchema.optional(),
    y: coordinateSchema.optional(),
    then_ui_tree: thenUiTreeSchema,
  })
  .strict()
  .refine((value) => (value.x === undefined) === (value.y === undefined), {
    message: "give both x and y, or neither",
    path: ["x"],
  });

export const typeTextInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    text: z.string().min(1).max(2000),
    then_ui_tree: thenUiTreeSchema,
  })
  .strict();

export const MAX_PHONE_ACT_ACTIONS = 20;

const phoneActElementSchema = z.union([z.number().int().positive(), z.string().min(1).max(300)]);

export const phoneActActionSchema = z.discriminatedUnion("do", [
  z.object({ do: z.literal("click"), element: phoneActElementSchema, how: z.enum(["long", "double"]).optional() }).strict(),
  z.object({ do: z.literal("fill"), element: phoneActElementSchema, text: z.string().max(2000) }).strict(),
  z.object({ do: z.literal("type"), text: z.string().min(1).max(2000) }).strict(),
  z.object({ do: z.literal("press"), key: z.string().min(1).max(60) }).strict(),
  z.object({ do: z.literal("scroll"), element: phoneActElementSchema.optional(), direction: z.enum(SCROLL_DIRECTIONS) }).strict(),
  z
    .object({
      do: z.literal("open"),
      what: z.string().trim().min(1).max(2000).optional(),
      app: z.string().trim().min(1).max(2000).optional(),
      address: z.string().trim().min(1).max(2000).optional(),
    })
    .strict()
    .refine(
      (value) => [value.what, value.app, value.address].filter((entry) => entry !== undefined).length === 1,
      { message: "give what, app or address", path: ["what"] },
    ),
  z
    .object({
      do: z.literal("wait_for"),
      text: z.string().min(1).max(300),
      timeoutMs: z.number().int().min(0).max(30_000).default(10_000),
    })
    .strict(),
]);

export type PhoneActAction = z.infer<typeof phoneActActionSchema>;

export const phoneActInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    actions: z.array(phoneActActionSchema).min(1).max(MAX_PHONE_ACT_ACTIONS),
  })
  .strict();

export const clearTextInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
  })
  .strict();

export const keyInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    key: z.enum(AGENT_KEY_NAMES),
    then_ui_tree: thenUiTreeSchema,
  })
  .strict();

export const launchAppInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    package: packageNameSchema,
    then_ui_tree: thenUiTreeSchema,
  })
  .strict();

export const openUriInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    uri: uriSchema,
  })
  .strict();

export const openSettingsInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    page: settingsPageSchema,
  })
  .strict();

export const findElementInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    ...selectorFields,
  })
  .strict()
  .refine((value) => hasSelector(value), selectorRefine);

export const waitForElementInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    ...selectorFields,
    timeout_ms: z.number().int().min(100).max(30_000).optional(),
    timeout: z.number().int().min(100).max(30_000).optional(),
  })
  .strict()
  .refine((value) => hasSelector(value), selectorRefine);

export const waitForChangeInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    timeout_ms: z.number().int().min(500).max(50_000).default(15_000),
  })
  .strict();

export const waitForIdleInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    quiet_ms: z.number().int().min(200).max(5000).default(800),
    timeout_ms: z.number().int().min(500).max(50_000).default(15_000),
  })
  .strict();

export const askUserInputSchema = z
  .object({
    question: z.string().min(1).max(500).optional(),
    choices: z.array(z.string().min(1).max(60)).min(2).max(6).optional(),
    allow_text: z.boolean().optional(),
    secret: z.boolean().optional(),
    serial: serialSchema.optional(),
    timeout_s: z.number().int().min(5).max(50).default(50),
    question_id: z.string().min(1).max(100).optional(),
  })
  .strict()
  .refine((value) => value.question !== undefined || value.question_id !== undefined, {
    message: "give a question of 1 to 500 characters, or a question_id from an earlier ask_user call",
    path: ["question"],
  });

export const listPackagesInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    third_party_only: booleanishSchema.optional(),
  })
  .strict();

export const logcatInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    lines: numberishSchema.optional(),
    tag: logcatTagSchema.optional(),
    package: packageNameSchema.optional(),
  })
  .strict();

export const installApkInputSchema = z
  .object({
    serial: serialSchema.optional(),
    path: z.string().min(1).max(4096),
  })
  .strict();

export const clearAppDataInputSchema = z
  .object({
    serial: serialSchema.optional(),
    package: packageNameSchema,
  })
  .strict();

export const setClipboardInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    text: z.string().max(100_000),
  })
  .strict();

export const notificationLimitSchema = z.union([
  z.number().int().min(1).max(50),
  z.string().regex(/^(?:[1-9]|[1-4][0-9]|50)$/, "a whole number from 1 to 50"),
]);

export const listNotificationsInputSchema = z
  .object({
    serial: serialSchema.optional(),
    package: packageNameSchema.optional(),
    limit: notificationLimitSchema.optional(),
  })
  .strict();

export const waitForNotificationInputSchema = z
  .object({
    serial: serialSchema.optional(),
    package: packageNameSchema.optional(),
    contains: z.string().min(1).max(100).optional(),
    timeout_ms: z.number().int().min(1000).max(50_000).default(30_000),
  })
  .strict();

/** An absolute Android path under /sdcard with no `..` segments or control characters. */
export const androidPathSchema = z
  .string()
  .min(1)
  .max(1024)
  .refine(isSafeAndroidPath, "a path under /sdcard with no .. segments");

export const listFilesInputSchema = z
  .object({
    serial: serialSchema.optional(),
    path: androidPathSchema.default("/sdcard"),
  })
  .strict();

export const readFileInputSchema = z
  .object({
    serial: serialSchema.optional(),
    path: androidPathSchema,
  })
  .strict();

export const copyFileToPcInputSchema = z
  .object({
    serial: serialSchema.optional(),
    path: androidPathSchema,
  })
  .strict();

export const copyFileToPhoneInputSchema = z
  .object({
    serial: serialSchema.optional(),
    file: z.string().min(1).max(255).optional(),
    text: z.string().max(4_000_000).optional(),
    name: z.string().min(1).max(255).optional(),
    path: androidPathSchema.default("/sdcard/Download"),
    overwrite: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) => {
      const hasFile = value.file !== undefined;
      const hasText = value.text !== undefined;
      if (hasFile === hasText) return false;
      if (hasText && value.name === undefined) return false;
      if (hasFile && value.name !== undefined) return false;
      return true;
    },
    { message: "give either file, or text with name", path: ["file"] },
  );

export const startCameraInputSchema = z
  .object({
    serial: serialSchema.optional(),
    camera: z.enum(["front", "back"]).optional(),
    audio_only: z.boolean().optional(),
    audio_source: z.enum(["mic", "output", "none"]).optional(),
    width: z.number().int().min(160).max(7680).optional(),
    height: z.number().int().min(120).max(4320).optional(),
    sample_rate: z.union([z.literal(48_000), z.literal(44_100), z.literal(32_000), z.literal(16_000)]).optional(),
    channels: z.union([z.literal(1), z.literal(2)]).optional(),
    buffer_ms: z.union([z.literal(40), z.literal(80), z.literal(160)]).optional(),
    ...cameraProFieldSchemas,
  })
  .strict();

export const cameraPictureInputSchema = z
  .object({
    serial: serialSchema.optional(),
    camera: z.enum(["front", "back"]).optional(),
  })
  .strict();

const cameraDeviceFields = {
  serial: serialSchema.optional(),
  device: serialSchema.optional(),
};

export const cameraLensesInputSchema = z.object(cameraDeviceFields).strict();

export const setCameraInputSchema = z
  .object({
    ...cameraDeviceFields,
    ...cameraProFieldSchemas,
  })
  .strict()
  .refine(hasProSettings, { message: "give at least one camera setting to change", path: ["lens"] });

export const takePhotoInputSchema = z
  .object({
    ...cameraDeviceFields,
    format: z.enum(["jpeg", "raw", "both"]).default("jpeg"),
    count: z.number().int().min(1).max(10).default(1),
    bracket: z.array(z.number().min(-6).max(6)).min(2).max(7).optional(),
    flash: z.boolean().default(false),
    quality: z.number().int().min(1).max(100).default(95),
    size: z.number().int().min(320).max(4096).optional(),
  })
  .strict()
  .refine((value) => value.bracket === undefined || value.count === 1, {
    message: "Use count or bracket, not both.",
    path: ["bracket"],
  });

export const recordCameraInputSchema = z
  .object({
    ...cameraDeviceFields,
    action: z.enum(["start", "stop"]),
  })
  .strict();

export const listenInputSchema = z
  .object({
    serial: serialSchema.optional(),
    source: z.enum(["mic", "output"]).optional(),
    seconds: z.number().min(1).max(30).optional(),
  })
  .strict();

export const transcribeInputSchema = listenInputSchema.extend({
  /** Two letters, such as de. Found out by itself when left out, which takes about twice as long. */
  language: z.string().regex(/^[a-z]{2}$/, "a two-letter language code such as en or de").optional(),
});

const onScreen = {
  serial: serialSchema.optional(),
  device: serialSchema.optional(),
  display: roomIdSchema.optional(),
  room: roomIdSchema.optional(),
};

export const readTextInputSchema = z.object({ ...onScreen, area: areaSchema.optional() }).strict();

/** The script API passes the box as "left,top,width,height". */
const queryAreaSchema = z.preprocess((value) => (typeof value === "string" ? value.split(",").map(Number) : value), areaSchema);
export const screenshotInputSchema = z.object({ ...onScreen, area: queryAreaSchema.optional() }).strict();

export const goToInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    destination: z.string().trim().min(1).max(120),
    package: gamePackageSchema.optional(),
  })
  .strict();

export const achieveValueKeySchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,30}$/, "a value key such as note or search_text");

export const achieveDoneWhenSchema = z
  .object({
    text: z.string().trim().min(1).max(200),
    checked: z.boolean().optional(),
  })
  .strict();

export const achieveInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    goal: z.string().trim().min(1).max(200),
    package: gamePackageSchema.optional(),
    done_when: achieveDoneWhenSchema,
    values: z
      .record(achieveValueKeySchema, z.string().min(1).max(500))
      .refine((value) => Object.keys(value).length <= 10, {
        message: "give at most 10 values",
        path: ["values"],
      })
      .optional(),
  })
  .strict();

export const listAdaptersInputSchema = z
  .object({
    package: gamePackageSchema.optional(),
    /** Also explains how to write an adapter. */
    guide: z.stringbool().or(z.boolean()).optional(),
  })
  .strict();

export const saveAdapterInputSchema = z.object({ adapter: z.record(z.string(), z.unknown()) }).strict();

export const saveHelperInputSchema = writtenHelperSchema.extend({ serial: serialSchema.optional() });

const knowledgeScopeSchema = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine((value) => parseScope(value) !== undefined, "a scope such as web:example.com or desktop:notepad.exe");
const knowledgeBrowserSchema = z.string().regex(/^browser-[1-9]$/, "a browser id such as browser-1");
const knowledgeAppSchema = z.string().regex(/^app-\d{1,5}$/, "an app id such as app-1");

export const readKnowledgeInputSchema = z
  .object({
    ...onScreen,
    package: gamePackageSchema.optional(),
    scope: knowledgeScopeSchema.optional(),
    browser: knowledgeBrowserSchema.optional(),
    app: knowledgeAppSchema.optional(),
    search: z.string().trim().min(2).max(200).optional(),
    guide: z.enum(["compare-products", "expert-shots"]).optional(),
  })
  .strict();

export const saveKnowledgeInputSchema = z
  .object({
    ...onScreen,
    type: z.enum(KNOWLEDGE_TYPES),
    text: z.string().trim().min(3).max(MAX_ENTRY_LENGTH),
    about: z.enum(KNOWLEDGE_SCOPES).default("app"),
    /** The kind of app, the company or the phone maker. */
    name: z.string().trim().min(1).max(60).optional(),
    package: gamePackageSchema.optional(),
    /** A scope such as web:example.com, or the current website or program through a browser or app id. */
    scope: knowledgeScopeSchema.optional(),
    browser: knowledgeBrowserSchema.optional(),
    app: knowledgeAppSchema.optional(),
    source: z.url({ protocol: /^https?$/ }).max(300).optional(),
    replaces: z.string().regex(/^[0-9a-f]{6}$/, "an id from read_knowledge").optional(),
  })
  .strict()
  .refine((value) => value.type !== "research" || value.source !== undefined, { path: ["source"], message: "Research needs the address it comes from." })
  .refine((value) => (value.about !== "kind" && value.about !== "company") || value.name !== undefined, {
    path: ["name"],
    message: "Give the name of the kind of app or the company, such as chess or supercell.",
  });

export const teachAdapterInputSchema = z
  .object({
    ...onScreen,
    package: gamePackageSchema,
    set: adapterNameSchema,
    area: areaSchema,
    text: z.string().trim().min(1).max(40).optional(),
    label: adapterNameSchema.optional(),
    ink: z.enum(["light", "dark"]).optional(),
    replace: z.boolean().optional(),
  })
  .strict();

export const readStateInputSchema = z
  .object({ ...onScreen, seconds: z.coerce.number().min(0).max(60).optional() })
  .strict();

export const waitStateInputSchema = z
  .object({
    ...onScreen,
    condition: conditionSchema,
    timeout_ms: z.number().int().min(100).max(55_000).default(30_000),
  })
  .strict();

export const doActionsInputSchema = z
  .object({
    ...onScreen,
    moves: z
      .array(z.object({ do: z.string().trim().min(1).max(200), when: conditionSchema.optional() }).strict())
      .min(1)
      .max(10),
    timeout_ms: z.number().int().min(100).max(50_000).default(20_000),
  })
  .strict();

export const setRulesInputSchema = z
  .object({
    ...onScreen,
    on: z.boolean(),
    rules: z.array(adapterRuleSchema).min(1).max(30).optional(),
    seconds: z.number().int().min(5).max(1800).default(120),
  })
  .strict();

export const rulesReplayInputSchema = z
  .object({
    ...onScreen,
    package: gamePackageSchema.optional(),
    /** Changed rules to try. Without it, the adapter's current rules are used. */
    rules: z.array(adapterRuleSchema).min(1).max(30).optional(),
    /** Which kept moment to replay: 1 is the newest. */
    moment: z.number().int().min(1).default(1),
  })
  .strict();

export const playGameInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    package: gamePackageSchema.optional(),
    moves: z
      .array(
        z
          .object({
            control: z.string().trim().min(1).max(80),
            direction: gamePlayDirectionSchema.optional(),
            hold_ms: z.number().int().min(30).max(MAX_GAME_PLAY_MS).optional(),
            start_ms: z.number().int().min(0).max(MAX_GAME_PLAY_MS).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(MAX_GAME_MOVES),
  })
  .strict();

export const stopCameraInputSchema = z
  .object({
    serial: serialSchema.optional(),
  })
  .strict();

// ---- Rooms ----

export const openRoomInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    package: packageNameSchema.optional(),
    app: packageNameSchema.optional(),
    width: z.number().int().min(200).max(4096).optional(),
    height: z.number().int().min(200).max(4096).optional(),
    dpi: z.number().int().min(72).max(1000).optional(),
    keep_screen_off: z.boolean().optional(),
  })
  .strict()
  .refine((value) => (value.package ?? value.app) !== undefined, {
    message: "give package (or app) with an app package name",
    path: ["package"],
  });

export const closeRoomInputSchema = z
  .object({
    room: roomIdSchema.optional(),
    display: roomIdSchema.optional(),
  })
  .strict()
  .refine((value) => (value.room ?? value.display) !== undefined, {
    message: "give a room id from /rooms",
    path: ["room"],
  });

// ---- Screens and grid ----

export const startScreenInputSchema = z
  .object({
    serial: serialSchema,
    display: roomIdSchema.optional(),
    keep_screen_off: z.boolean().optional(),
  })
  .strict();

export const stopScreenInputSchema = z
  .object({
    serial: serialSchema,
    display: roomIdSchema.optional(),
  })
  .strict();

export const listDisplaysInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
  })
  .strict();

export const startVirtualDisplayInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    width: z.number().int().min(200).max(4096).optional(),
    height: z.number().int().min(200).max(4096).optional(),
    dpi: z.number().int().min(72).max(1000).optional(),
    package: packageNameSchema.optional(),
    app: packageNameSchema.optional(),
    keep_screen_off: z.boolean().optional(),
  })
  .strict();

export const unlockInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
  })
  .strict();

export const screenQualityInputSchema = z
  .object({
    serial: serialSchema,
    display: roomIdSchema.optional(),
    quality: z.enum(["full", "grid"]),
  })
  .strict();

export const setOrientationInputSchema = z
  .object({
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    orientation: deviceOrientationSchema,
  })
  .strict();

export const broadcastInputSchema = z.discriminatedUnion("kind", [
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

// ---- Macros ----

/** One chosen device for a macro slot. A browser may be "new" or "saved:<name>". */
export const macroDeviceChoiceInputSchema = z
  .object({
    slot: z.string().regex(/^[a-z0-9][a-z0-9-]{0,30}$/, "a short name such as phone or shop-tab"),
    device: z.string().trim().min(1).max(200),
    display: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

const macroAboutInputSchema = z.string().trim().min(1).max(300);

export const runMacroInputSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    serial: serialSchema.optional(),
    device: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    devices: z.array(macroDeviceChoiceInputSchema).min(1).max(6).optional(),
    params: z.record(z.string(), z.string()).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.devices === undefined ||
      (value.serial === undefined &&
        value.device === undefined &&
        value.display === undefined &&
        value.room === undefined),
    { message: "give devices, or one serial and display, not both", path: ["devices"] },
  );

export const macroLastInputSchema = z
  .object({
    device: z.string().trim().min(1).max(200),
    steps: z.union([z.number().int().min(1).max(200), macroStepListSchema]).optional(),
  })
  .strict();

export const saveMacroInputSchema = z
  .object({
    name: macroNameSchema,
    about: macroAboutInputSchema.optional(),
    devices: z.array(macroDeviceSchema).min(1).max(6).optional(),
    steps: macroStepListSchema.optional(),
    last: macroLastInputSchema.optional(),
  })
  .strict()
  .refine((value) => (value.steps !== undefined) !== (value.last !== undefined), {
    message: "give steps or last",
    path: ["steps"],
  });

export const updateMacroInputSchema = z
  .object({
    id: macroIdSchema,
    name: macroNameSchema.optional(),
    about: macroAboutInputSchema.optional(),
    devices: z.array(macroDeviceSchema).min(1).max(6).optional(),
    steps: macroStepListSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined ||
      value.about !== undefined ||
      value.devices !== undefined ||
      value.steps !== undefined,
    {
      message: "give a new name, about, devices or steps",
    },
  );

export const deleteMacroInputSchema = z
  .object({
    id: macroIdSchema,
  })
  .strict();

export const exportMacroInputSchema = z
  .object({
    name: macroNameSchema.optional(),
    id: macroIdSchema.optional(),
  })
  .strict()
  .refine((query) => query.name !== undefined || query.id !== undefined, {
    message: "give a macro name or id",
    path: ["name"],
  });

export const importMacroInputSchema = macroSchema;

// ---- Admin and tokens ----

export const setNicknameInputSchema = z
  .object({
    nickname: z.string().min(1).max(64),
  })
  .strict();

export const setCursorInputSchema = z
  .object({
    color: z.enum(CURSOR_COLORS).optional(),
    hat: z.enum(CURSOR_HATS).optional(),
    face: z.enum(CURSOR_FACES).optional(),
  })
  .strict()
  .refine((input) => input.color !== undefined || input.hat !== undefined || input.face !== undefined, {
    message: "give a color, a hat or a face",
  });

export const createNamedTokenInputSchema = z
  .object({
    name: z.string().min(1).max(64),
  })
  .strict();

export const revokeNamedTokenInputSchema = z
  .object({
    id: z.string().uuid(),
  })
  .strict();

export const revokePermissionInputSchema = z
  .object({
    id: z.string().uuid(),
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

export const wifiConnectInputSchema = z
  .object({
    host: wifiHostSchema,
    port: portSchema,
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

export const getTokenInputSchema = z.object({}).strict();

export const rescueSerialSchema = z
  .object({
    serial: serialSchema,
  })
  .strict();

export const rescueListFoldersInputSchema = rescueSerialSchema;

export const pullFolderSchema = z
  .object({
    serial: serialSchema,
    folder: rescueFolderSchema,
  })
  .strict();

export const speechInfoInputSchema = z.object({}).strict();

export const speakSchema = z
  .object({
    text: z.string().trim().min(1).max(500),
  })
  .strict();

export const rehearsalRecordInputSchema = z
  .object({
    name: macroNameSchema,
    steps: macroStepListSchema,
  })
  .strict();

export const rehearsalRunInputSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    serial: serialSchema.optional(),
    display: roomIdSchema.optional(),
    room: roomIdSchema.optional(),
    params: z.record(z.string(), z.string()).optional(),
  })
  .strict();

export const rehearsalExportInputSchema = z
  .object({
    name: macroNameSchema.optional(),
    id: macroIdSchema.optional(),
  })
  .strict()
  .refine((value) => value.name !== undefined || value.id !== undefined, {
    message: "give a macro name or id",
    path: ["name"],
  });

export const rescueProgressInputSchema = z.object({}).strict();

// ---- Connect wizard ----

export const connectAdbInfoInputSchema = z.object({}).strict();

export const connectUsbDevicesInputSchema = z.object({}).strict();

export const connectMdnsServicesInputSchema = z.object({}).strict();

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

export const connectSerialSchema = z
  .object({
    serial: serialSchema,
  })
  .strict();

export const wifiDeviceAddressSchema = z
  .string()
  .trim()
  .max(300)
  .refine(isWifiAddress, "a Wi-Fi device address such as 192.168.1.20:5555");

export const manualConnectSchema = z
  .object({
    address: wifiDeviceAddressSchema,
  })
  .strict();

export const wifiDeviceEnabledInputSchema = z
  .object({
    address: wifiDeviceAddressSchema,
    enabled: z.boolean(),
  })
  .strict();

export const wifiDeviceAddressInputSchema = z
  .object({
    address: wifiDeviceAddressSchema,
  })
  .strict();

// ---- Nintendo Switch ----

const switchButtonSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[A-Za-z0-9_]+$/, "a button name such as A, B, HOME or ZR");

const switchCoordinateSchema = z.number().int().min(0).max(32767);
const switchStickValueSchema = z.number().int().min(-32767).max(32767);

export const switchProbeSchema = z.object({ ip: switchIpSchema }).strict();

export const switchScreenshotSchema = z.object({ ip: switchIpSchema }).strict();

export const switchInputActionSchema = z.discriminatedUnion("kind", [
  z.object({ ip: switchIpSchema, kind: z.literal("tap"), x: switchCoordinateSchema, y: switchCoordinateSchema }).strict(),
  z.object({ ip: switchIpSchema, kind: z.literal("touch"), x: switchCoordinateSchema, y: switchCoordinateSchema }).strict(),
  z.object({ ip: switchIpSchema, kind: z.literal("button_press"), button: switchButtonSchema }).strict(),
  z.object({ ip: switchIpSchema, kind: z.literal("button_release"), button: switchButtonSchema }).strict(),
  z
    .object({
      ip: switchIpSchema,
      kind: z.literal("stick"),
      stick: z.enum(["left", "right"]).optional(),
      x: switchStickValueSchema,
      y: switchStickValueSchema,
    })
    .strict(),
]);

export const switchReleaseCheckSchema = z
  .object({
    ip: switchIpSchema.optional(),
  })
  .strict();

export const switchChooseFolderSchema = z.object({}).strict();

export const switchSdInstallSchema = z
  .object({
    project: z.enum(["atmosphere", "hekate"]),
  })
  .strict();

export const switchListFilesSchema = z
  .object({
    ip: switchIpSchema,
    path: switchRemotePathSchema,
  })
  .strict();

export const switchCopyFromSchema = z
  .object({
    ip: switchIpSchema,
    remote_path: switchRemotePathSchema,
    local_path: switchRelativePathSchema,
  })
  .strict();

export const switchCopyToSchema = z
  .object({
    ip: switchIpSchema,
    local_path: switchRelativePathSchema,
    remote_path: switchRemotePathSchema,
  })
  .strict();

export const switchBackupSavesSchema = z
  .object({
    ip: switchIpSchema,
    remote_folder: switchRemotePathSchema.optional(),
    local_folder: switchRelativePathSchema.optional(),
  })
  .strict();

export const switchRestoreSavesSchema = z
  .object({
    ip: switchIpSchema,
    local_folder: switchRelativePathSchema.optional(),
    remote_folder: switchRemotePathSchema.optional(),
  })
  .strict();

export const switchInstallHomebrewSchema = z
  .object({
    ip: switchIpSchema,
    local_path: switchRelativePathSchema,
  })
  .strict();

export const switchPullAlbumSchema = z
  .object({
    ip: switchIpSchema,
    local_folder: switchRelativePathSchema.optional(),
  })
  .strict();

export const switchChooseFilesSchema = z.object({}).strict();

export const switchNetworkInstallSchema = z
  .object({
    ip: switchIpSchema,
    local_paths: z.array(switchRelativePathSchema).min(1).max(256).optional(),
  })
  .strict();

export const switchHbmenuFixSchema = z
  .object({
    ip: switchIpSchema.optional(),
  })
  .strict();

export const switchOpenHbmenuSchema = z.object({ ip: switchIpSchema }).strict();

const doctorTargetFields = {
  kind: z.enum(["android", "switch"]),
  serial: serialSchema.optional(),
  ip: switchIpSchema.optional(),
};

function hasDoctorTarget(value: { readonly kind: "android" | "switch"; readonly ip?: string | undefined }): boolean {
  return value.kind !== "switch" || value.ip !== undefined;
}

export const doctorListInputSchema = z
  .object(doctorTargetFields)
  .strict()
  .refine(hasDoctorTarget, { message: "give ip for a Switch", path: ["ip"] });

export const doctorCheckInputSchema = z
  .object({
    ...doctorTargetFields,
    check_id: z.string().trim().min(1).max(64).regex(/^[a-z0-9_]+$/, "a check id such as switch_sys_botbase"),
  })
  .strict()
  .refine(hasDoctorTarget, { message: "give ip for a Switch", path: ["ip"] });

export const doctorFixInputSchema = z
  .object({
    ...doctorTargetFields,
    fix_id: z.string().trim().min(1).max(64).regex(/^[a-z0-9_]+$/, "a fix id from doctor_list"),
  })
  .strict()
  .refine(hasDoctorTarget, { message: "give ip for a Switch", path: ["ip"] });
