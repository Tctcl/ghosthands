import { z } from "zod";
import { flowIdSchema } from "./format.js";
import type { Recording, RecordingState } from "./recording.js";
import { pictureNameSchema } from "./recording.js";

export const MAX_FLOW_RUN_PICTURE_BYTES = 5 * 1024 * 1024;
export const MAX_FLOW_RUN_JSON_BYTES = 20 * 1024 * 1024;

/** Run ids are folder names: lowercase letters, digits and single hyphens, like flow ids. */
export const flowRunIdSchema = flowIdSchema;

export const flowRunPictureRequestSchema = z
  .object({
    id: flowRunIdSchema,
    name: pictureNameSchema,
  })
  .strict();
export type FlowRunPictureRequest = z.infer<typeof flowRunPictureRequestSchema>;

export type FlowRunSource = "local" | "example";

export type FlowRunSummary =
  | {
      readonly id: string;
      readonly source: FlowRunSource;
      readonly broken: false;
      readonly goal: string;
      readonly flowTitle: string;
      readonly state: RecordingState;
      readonly steps: number;
      readonly took_ms: number;
      readonly recorded: string;
      readonly deviceName: string;
    }
  | {
      readonly id: string;
      readonly source: FlowRunSource;
      readonly broken: true;
      readonly error: string;
    };

export type FlowRunListResult =
  | { readonly ok: true; readonly runs: readonly FlowRunSummary[] }
  | { readonly ok: false; readonly error: string };

export type FlowRunReadResult =
  | { readonly ok: true; readonly run: Recording; readonly source: FlowRunSource }
  | { readonly ok: false; readonly error: string };

export type FlowRunPictureResult =
  | { readonly ok: true; readonly bytes: Uint8Array; readonly mimeType: string }
  | { readonly ok: false; readonly error: string };

export type FlowRunRemoveResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

export type FlowRunSaveResult =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly error: string };

export function pictureMimeType(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}
