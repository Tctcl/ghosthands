import { z } from "zod";

/** What a recording can contain. Each layer becomes its own file, and all of them start together. */
export const RECORDING_LAYERS = ["phone", "phone-with-cursors", "cursors", "app"] as const;
export type RecordingLayer = (typeof RECORDING_LAYERS)[number];

export const RECORDING_LAYER_LABELS: Readonly<Record<RecordingLayer, string>> = {
  phone: "Phone screen",
  "phone-with-cursors": "Phone screen with cursors",
  cursors: "Cursors only, transparent",
  app: "Whole Ghosthands window",
};

const MAX_CHUNK = 64 * 1024 * 1024;

export const recordingStartSchema = z
  .object({
    name: z.string().max(200),
    files: z
      .array(z.object({ layer: z.enum(RECORDING_LAYERS), extension: z.enum(["mp4", "webm"]) }).strict())
      .min(1)
      .max(RECORDING_LAYERS.length)
      .refine((files) => new Set(files.map((file) => file.layer)).size === files.length, "Each layer can be recorded once."),
  })
  .strict();
export type RecordingStart = z.infer<typeof recordingStartSchema>;

export const recordingIdSchema = z.string().regex(/^rec-\d{1,9}$/);

export const recordingChunkSchema = z
  .object({
    id: recordingIdSchema,
    layer: z.enum(RECORDING_LAYERS),
    data: z.instanceof(Uint8Array).refine((data) => data.byteLength <= MAX_CHUNK, "That piece is too large."),
  })
  .strict();

export type RecordingStartResult = { readonly ok: true; readonly id: string } | { readonly ok: false; readonly error: string };
export type RecordingResult = { readonly ok: true } | { readonly ok: false; readonly error: string };
