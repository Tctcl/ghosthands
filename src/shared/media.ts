import { z } from "zod";
import type { CameraFacing, PictureTurn } from "./camera.js";

/** The picture made of several sources, from the combined camera. */
export const COMBINED_SOURCE = "combined";

/** Video sources that can be shown outside their own panel. A phone is its serial, or its hardware id in OBS addresses. */
export function screenSource(phone: string, display: string): string {
  return `screen/${encodeURIComponent(phone)}/${encodeURIComponent(display)}`;
}

export function cameraSource(phone: string, facing: CameraFacing): string {
  return `camera/${encodeURIComponent(phone)}/${facing}`;
}

export interface MediaSource {
  readonly kind: "screen" | "camera" | "combined";
  readonly phone: string;
  /** The display of a screen, or the side of a camera. */
  readonly part: string;
}

export function parseMediaSource(id: string): MediaSource | undefined {
  if (id === COMBINED_SOURCE) return { kind: "combined", phone: "", part: "" };
  const [kind, rawPhone, rawPart, ...rest] = id.split("/");
  if ((kind !== "screen" && kind !== "camera") || rawPhone === undefined || rawPart === undefined || rest.length > 0) {
    return undefined;
  }
  try {
    const phone = decodeURIComponent(rawPhone);
    const part = decodeURIComponent(rawPart);
    if (phone === "" || part === "") return undefined;
    if (kind === "camera" && part !== "front" && part !== "back") return undefined;
    return { kind, phone, part };
  } catch {
    return undefined;
  }
}

export const mediaSourceIdSchema = z
  .string()
  .max(400)
  .refine((id) => parseMediaSource(id) !== undefined, "That video source is not valid.");

/** Encoded H.264 video of one source. Every key frame carries its own SPS and PPS. */
export type MediaPacket =
  | { readonly kind: "config"; readonly codec: string; readonly width: number; readonly height: number }
  | { readonly kind: "turn"; readonly turn: PictureTurn }
  | { readonly kind: "frame"; readonly key: boolean; readonly pts: number; readonly data: Uint8Array }
  | { readonly kind: "stopped" };

export type MediaEvent =
  | { readonly kind: "packet"; readonly id: string; readonly packet: MediaPacket }
  /** The sources OBS is showing right now. */
  | { readonly kind: "obs"; readonly sources: readonly string[] }
  /** Main needs a picture of a running camera for an agent. */
  | { readonly kind: "picture"; readonly requestId: string; readonly source: string };

export type ObsAddressResult =
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly error: string };

/** The combined camera's fixed output. */
export const COMBINED_WIDTH = 1280;
export const COMBINED_HEIGHT = 720;
export const COMBINED_FPS = 30;

const bytes = z.custom<Uint8Array>((value) => value instanceof Uint8Array && value.length > 0 && value.length <= 8_000_000);

export const combinedFrameSchema = z
  .object({ key: z.boolean(), pts: z.number().finite().min(0), data: bytes })
  .strict();
export type CombinedFrame = z.infer<typeof combinedFrameSchema>;

export interface CombinedStartResult {
  readonly ok: boolean;
  /** True when other programs see the picture as the virtual camera. */
  readonly webcam: boolean;
  /** Why it is not a webcam, or did not start. */
  readonly message?: string | undefined;
}

export const pictureResultSchema = z.union([
  z.object({ requestId: z.string().min(1).max(64), ok: z.literal(true), data: bytes, width: z.number().int().positive(), height: z.number().int().positive() }).strict(),
  z.object({ requestId: z.string().min(1).max(64), ok: z.literal(false), error: z.string().max(400) }).strict(),
]);
export type PictureResult = z.infer<typeof pictureResultSchema>;
