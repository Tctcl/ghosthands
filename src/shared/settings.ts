import { z } from "zod";
import { acpAgentIdSchema, type AcpAgentId } from "./acp.js";
import {
  AUDIO_BUFFER_SIZES,
  AUDIO_SAMPLE_RATES,
  DEFAULT_AUDIO_BUFFER_MS,
  DEFAULT_AUDIO_SAMPLE_RATE,
  DEFAULT_CAMERA_BASE_NAME,
  DEFAULT_MIC_BASE_NAME,
  type AudioBufferSize,
  type AudioSampleRate,
} from "./camera.js";
import {
  DEFAULT_SHORTCUT_SETTINGS,
  parseStoredShortcuts,
  shortcutSettingsSchema,
  type ShortcutSettings,
} from "./shortcuts.js";

/** Defaults, shortcuts and the sidebar's agent, saved in the app's data folder. */

export const VIDEO_MAX_SIZE_OPTIONS = [
  { value: 0, label: "Device size" },
  { value: 720, label: "720 px" },
  { value: 1080, label: "1080 px" },
  { value: 1920, label: "1920 px" },
  { value: 2560, label: "2560 px" },
] as const;

export const VIDEO_FPS_OPTIONS = [30, 60, 90, 120] as const;

export const VIDEO_BITRATE_OPTIONS = [
  { value: 2_000_000, label: "2 Mbps" },
  { value: 4_000_000, label: "4 Mbps" },
  { value: 8_000_000, label: "8 Mbps" },
  { value: 12_000_000, label: "12 Mbps" },
  { value: 16_000_000, label: "16 Mbps" },
] as const;

export const VIDEO_CODEC_OPTIONS = [{ value: "h264", label: "H.264" }] as const;

export type VideoCodec = (typeof VIDEO_CODEC_OPTIONS)[number]["value"];

export interface VideoDefaults {
  /** Longest side in pixels, or 0 for the device's own size. */
  readonly maxSize: number;
  readonly maxFps: number;
  /** Bits per second. */
  readonly bitRate: number;
  readonly codec: VideoCodec;
}

export interface AudioDefaults {
  /** Start camera and audio sessions with phone audio sent to this PC. */
  readonly forwarding: boolean;
  readonly sampleRate: AudioSampleRate;
  readonly bufferMs: AudioBufferSize;
  readonly cameraName: string;
  readonly micName: string;
}

export interface EvidenceDefaults {
  /** Keep the pictures agents and scripts saw in memory for this run. */
  readonly keep: boolean;
}

export const FLOW_RUN_KEEP_DAYS = [1, 7, 30] as const;
export type FlowRunKeepDays = (typeof FLOW_RUN_KEEP_DAYS)[number];

export interface FlowRunSettings {
  /** Save recordings of flow runs on this PC. */
  readonly record: boolean;
  /** Delete saved runs older than this many days. */
  readonly keepDays: FlowRunKeepDays;
}

export interface AppSettings {
  readonly video: VideoDefaults;
  readonly audio: AudioDefaults;
  readonly evidence: EvidenceDefaults;
  readonly flowRuns: FlowRunSettings;
  readonly shortcuts: ShortcutSettings;
  /** The agent that answers in the sidebar. Null uses the first one installed. */
  readonly chatAgent: AcpAgentId | null;
  /** Early browser control, turned on only by the user in Settings. Counts after a restart. */
  readonly earlyBrowser: boolean;
  /** Early desktop control on Windows, turned on only by the user in Settings. Counts after a restart. */
  readonly earlyDesktop: boolean;
  /** Closing the window leaves the app running in the tray, so agents can go on. */
  readonly keepInTray: boolean;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  video: {
    maxSize: 1920,
    maxFps: 60,
    bitRate: 8_000_000,
    codec: "h264",
  },
  audio: {
    forwarding: false,
    sampleRate: DEFAULT_AUDIO_SAMPLE_RATE,
    bufferMs: DEFAULT_AUDIO_BUFFER_MS,
    cameraName: DEFAULT_CAMERA_BASE_NAME,
    micName: DEFAULT_MIC_BASE_NAME,
  },
  evidence: {
    keep: true,
  },
  flowRuns: {
    record: false,
    keepDays: 7,
  },
  shortcuts: DEFAULT_SHORTCUT_SETTINGS,
  chatAgent: null,
  earlyBrowser: false,
  earlyDesktop: false,
  keepInTray: false,
};

const deviceBaseNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a device name.")
  .max(48, "Keep the device name to 48 characters.")
  .regex(/^[A-Za-z0-9 ._()+-]+$/, "Use letters, digits, spaces and . _ ( ) + - only.");

const sampleRateSchema = z.union([
  z.literal(AUDIO_SAMPLE_RATES[0]),
  z.literal(AUDIO_SAMPLE_RATES[1]),
  z.literal(AUDIO_SAMPLE_RATES[2]),
  z.literal(AUDIO_SAMPLE_RATES[3]),
]);

const bufferSchema = z.union([
  z.literal(AUDIO_BUFFER_SIZES[0]),
  z.literal(AUDIO_BUFFER_SIZES[1]),
  z.literal(AUDIO_BUFFER_SIZES[2]),
]);

export const appSettingsSchema: z.ZodType<AppSettings> = z
  .object({
    video: z
      .object({
        maxSize: z.number().int().min(0).max(7680),
        maxFps: z.number().int().min(1).max(120),
        bitRate: z.number().int().min(1_000_000).max(50_000_000),
        codec: z.literal("h264"),
      })
      .strict(),
    audio: z
      .object({
        forwarding: z.boolean(),
        sampleRate: sampleRateSchema,
        bufferMs: bufferSchema,
        cameraName: deviceBaseNameSchema,
        micName: deviceBaseNameSchema,
      })
      .strict(),
    evidence: z.object({ keep: z.boolean() }).strict(),
    flowRuns: z
      .object({
        record: z.boolean(),
        keepDays: z.union([z.literal(1), z.literal(7), z.literal(30)]),
      })
      .strict(),
    shortcuts: shortcutSettingsSchema,
    chatAgent: acpAgentIdSchema.nullable(),
    earlyBrowser: z.boolean(),
    earlyDesktop: z.boolean(),
    keepInTray: z.boolean(),
  })
  .strict();

/** Reads saved settings tolerantly: any missing or malformed part falls back to its default. */
export function parseStoredAppSettings(raw: unknown): AppSettings {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return DEFAULT_APP_SETTINGS;
  const parsed = appSettingsSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const record = raw as Record<string, unknown>;
  const videoRaw = record["video"];
  const audioRaw = record["audio"];
  const evidenceRaw = record["evidence"];
  const flowRunsRaw = record["flowRuns"];
  const video = typeof videoRaw === "object" && videoRaw !== null && !Array.isArray(videoRaw) ? videoRaw as Record<string, unknown> : {};
  const audio = typeof audioRaw === "object" && audioRaw !== null && !Array.isArray(audioRaw) ? audioRaw as Record<string, unknown> : {};
  const evidence = typeof evidenceRaw === "object" && evidenceRaw !== null && !Array.isArray(evidenceRaw) ? evidenceRaw as Record<string, unknown> : {};
  const flowRuns = typeof flowRunsRaw === "object" && flowRunsRaw !== null && !Array.isArray(flowRunsRaw) ? flowRunsRaw as Record<string, unknown> : {};

  const maxSize = typeof video["maxSize"] === "number" && Number.isInteger(video["maxSize"]) && video["maxSize"] >= 0 && video["maxSize"] <= 7680
    ? video["maxSize"]
    : DEFAULT_APP_SETTINGS.video.maxSize;
  const maxFps = typeof video["maxFps"] === "number" && Number.isInteger(video["maxFps"]) && video["maxFps"] >= 1 && video["maxFps"] <= 120
    ? video["maxFps"]
    : DEFAULT_APP_SETTINGS.video.maxFps;
  const bitRate = typeof video["bitRate"] === "number" && Number.isInteger(video["bitRate"]) && video["bitRate"] >= 1_000_000 && video["bitRate"] <= 50_000_000
    ? video["bitRate"]
    : DEFAULT_APP_SETTINGS.video.bitRate;
  const sampleRate = AUDIO_SAMPLE_RATES.includes(audio["sampleRate"] as AudioSampleRate)
    ? (audio["sampleRate"] as AudioSampleRate)
    : DEFAULT_APP_SETTINGS.audio.sampleRate;
  const bufferMs = AUDIO_BUFFER_SIZES.includes(audio["bufferMs"] as AudioBufferSize)
    ? (audio["bufferMs"] as AudioBufferSize)
    : DEFAULT_APP_SETTINGS.audio.bufferMs;
  const cameraName = typeof audio["cameraName"] === "string" && deviceBaseNameSchema.safeParse(audio["cameraName"]).success
    ? audio["cameraName"].trim()
    : DEFAULT_APP_SETTINGS.audio.cameraName;
  const micName = typeof audio["micName"] === "string" && deviceBaseNameSchema.safeParse(audio["micName"]).success
    ? audio["micName"].trim()
    : DEFAULT_APP_SETTINGS.audio.micName;
  const keep = typeof evidence["keep"] === "boolean" ? evidence["keep"] : DEFAULT_APP_SETTINGS.evidence.keep;
  const recordRuns = flowRuns["record"] === true;
  const rawKeepDays = flowRuns["keepDays"];
  const keepDays: FlowRunKeepDays =
    rawKeepDays === 1 || rawKeepDays === 7 || rawKeepDays === 30
      ? rawKeepDays
      : DEFAULT_APP_SETTINGS.flowRuns.keepDays;

  return {
    video: { maxSize, maxFps, bitRate, codec: "h264" },
    audio: {
      forwarding: typeof audio["forwarding"] === "boolean" ? audio["forwarding"] : DEFAULT_APP_SETTINGS.audio.forwarding,
      sampleRate,
      bufferMs,
      cameraName,
      micName,
    },
    evidence: { keep },
    flowRuns: { record: recordRuns, keepDays },
    shortcuts: parseStoredShortcuts(record["shortcuts"]),
    chatAgent: acpAgentIdSchema.nullable().catch(null).parse(record["chatAgent"] ?? null),
    earlyBrowser: record["earlyBrowser"] === true,
    earlyDesktop: record["earlyDesktop"] === true,
    keepInTray: record["keepInTray"] === true,
  };
}

/** Turns saved video defaults into the shape scrcpy wants. */
export function videoOptionsFromSettings(video: VideoDefaults): VideoDefaults {
  return { maxSize: video.maxSize, maxFps: video.maxFps, bitRate: video.bitRate, codec: video.codec };
}
