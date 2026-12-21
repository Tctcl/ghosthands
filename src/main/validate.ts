import { z } from "zod";
import type { ScreenInput } from "../shared/screen.js";

/** adb serials: USB serials, host:port, emulator-NNNN, mDNS names with dots and underscores. */
export const serialSchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9._:-]+$/, "not an adb serial");

const coordinate = z.number().finite().min(0).max(16384);

export const screenInputSchema: z.ZodType<ScreenInput> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("touch"), action: z.enum(["down", "move", "up"]), x: coordinate, y: coordinate }),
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
