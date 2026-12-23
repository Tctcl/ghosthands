import { z } from "zod";

/** One kept picture is addressed by the id of its activity entry. */
export const evidenceIdSchema = z.string().uuid();

/** What the window shows when a picture is no longer in the in-memory store. */
export const EVIDENCE_NOT_KEPT_MESSAGE = "This picture is no longer kept.";

export type EvidencePictureResult =
  | { readonly ok: true; readonly jpeg: Uint8Array }
  | { readonly ok: false; readonly error: string };

export type EvidenceSaveResult =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly error: string; readonly cancelled?: boolean };
