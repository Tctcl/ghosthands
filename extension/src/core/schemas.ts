import { z } from "zod";
import { CURSOR_FACES, CURSOR_HATS } from "../../../src/shared/cursors.js";
import type { AppHandshake, PageAsk, ToExtension } from "../shared/protocol.js";

const nonce = z.string().regex(/^[0-9a-f]{64}$/);
const proof = z.string().regex(/^[0-9a-f]{64}$/);
const tab = z.number().int().nonnegative();
const requestId = z.number().int();

export const helloSchema = z
  .object({
    kind: z.literal("hello"),
    version: z.number().int(),
    nonce,
  })
  .strict();

export const welcomeSchema = z
  .object({
    kind: z.literal("welcome"),
    proof,
    paired: z
      .object({
        id: z.string().min(1),
        iv: z.string().min(1),
        secret: z.string().min(1),
      })
      .strict()
      .optional(),
  })
  .strict();

export const refusedSchema = z
  .object({
    kind: z.literal("refused"),
    message: z.string(),
  })
  .strict();

export const appHandshakeSchema: z.ZodType<AppHandshake> = z.union([helloSchema, welcomeSchema, refusedSchema]) as z.ZodType<AppHandshake>;

export const pageAskSchema: z.ZodType<PageAsk> = z.discriminatedUnion("do", [
  z.object({ do: z.literal("look") }).strict(),
  z.object({ do: z.literal("state") }).strict(),
  z
    .object({
      do: z.literal("extract"),
      what: z.enum(["text", "product", "links", "list", "find"]).optional(),
      find: z.string().optional(),
      quick: z.boolean().optional(),
    })
    .strict(),
  z.object({ do: z.literal("check"), document: z.string(), key: z.number().int().positive() }).strict(),
  z
    .object({
      do: z.literal("click"),
      document: z.string(),
      key: z.number().int().positive(),
      role: z.string(),
      name: z.string(),
    })
    .strict(),
  z
    .object({
      do: z.literal("fill"),
      document: z.string(),
      key: z.number().int().positive(),
      role: z.string(),
      name: z.string(),
      text: z.string(),
    })
    .strict(),
  z
    .object({
      do: z.literal("select"),
      document: z.string(),
      key: z.number().int().positive(),
      role: z.string(),
      name: z.string(),
      option: z.string(),
    })
    .strict(),
  z
    .object({
      do: z.literal("press"),
      document: z.string(),
      key: z.string(),
      shift: z.boolean(),
    })
    .strict(),
  z
    .object({
      do: z.literal("scroll"),
      document: z.string(),
      key: z.number().int().positive().optional(),
      x: z.number(),
      y: z.number(),
    })
    .strict(),
]) as z.ZodType<PageAsk>;

export const toExtensionSchema: z.ZodType<ToExtension> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("open"), id: requestId }).strict(),
  z.object({ kind: z.literal("close"), id: requestId, tab }).strict(),
  z.object({ kind: z.literal("show"), id: requestId, tab }).strict(),
  z.object({ kind: z.literal("release"), id: requestId, tab }).strict(),
  z
    .object({
      kind: z.literal("cdp"),
      id: requestId,
      tab,
      method: z.string().max(200),
      params: z.record(z.string(), z.unknown()),
      sessionId: z.string().max(100).optional(),
    })
    .strict(),
  z.object({ kind: z.literal("page"), id: requestId, tab, ask: pageAskSchema }).strict(),
  z.object({ kind: z.literal("go"), id: requestId, tab, address: z.string().max(4_000).optional() }).strict(),
  z.object({ kind: z.literal("picture"), id: requestId, tab }).strict(),
  z
    .object({
      kind: z.literal("cursor"),
      id: requestId,
      tab,
      at: z.object({ x: z.number().finite(), y: z.number().finite() }).strict().optional(),
      label: z.string(),
      color: z.string(),
      look: z
        .object({
          hat: z.enum(CURSOR_HATS),
          face: z.enum(CURSOR_FACES),
        })
        .strict()
        .optional(),
    })
    .strict(),
]) as z.ZodType<ToExtension>;
