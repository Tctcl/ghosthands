import { isIP } from "node:net";
import { userInfo } from "node:os";
import { z } from "zod";

/** Formats and plain-language rules of take.json, shared by the recorder and the reporter. */

export const IDLE_SECONDS = 0.8;
export const MAX_SCENES = 200;
export const MAX_MEDIA_PER_SCENE = 6;

const plainFile = z
  .string()
  .min(1)
  .max(120)
  .refine((name) => !/[\\/\0]/.test(name) && name !== "." && name !== ".." && !name.startsWith("."), {
    message: "must be a plain file name inside the take folder",
  });

const crop = z
  .tuple([z.number().finite().min(0).max(1), z.number().finite().min(0).max(1), z.number().finite().min(0).max(1), z.number().finite().min(0).max(1)])
  .refine(([left, top, width, height]) => width > 0 && height > 0 && left + width <= 1.000_001 && top + height <= 1.000_001, {
    message: "crop must be inside the picture",
  });

const idleInterval = z
  .tuple([z.number().finite().min(0), z.number().finite().min(0)])
  .refine(([start, end]) => end > start, { message: "idle end must be after start" });

export const mediaSchema = z.object({
  file: plainFile,
  label: z.string().min(1).max(200).optional(),
  seconds: z.number().finite().min(0),
  turn: z.number().finite().optional(),
  crop: crop.optional(),
  idle: z.array(idleInterval).max(500).optional(),
});

export const valueSchema = z.object({
  label: z.string().min(1).max(200),
  before: z.number().finite(),
  after: z.number().finite(),
  unit: z.string().min(1).max(40),
});

export const sceneKindSchema = z.enum(["clip", "compare", "pictures", "number"]);
export const takeSceneSchema = z
  .object({
    id: z.string().min(1).max(80).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "not a scene id"),
    caption: z.string().min(1).max(300),
    detail: z.string().min(1).max(500).optional(),
    kind: sceneKindSchema,
    media: z.array(mediaSchema).max(MAX_MEDIA_PER_SCENE),
    values: z.array(valueSchema).max(20).optional(),
    ok: z.boolean(),
  })
  .superRefine((scene, context) => {
    if (scene.kind === "compare" && scene.media.length !== 0 && scene.media.length !== 2) {
      context.addIssue({ code: "custom", path: ["media"], message: "compare needs exactly two media, before then after" });
    }
    if (scene.kind === "number") {
      if (scene.values === undefined) {
        context.addIssue({ code: "custom", path: ["values"], message: "number scenes have values" });
      }
    } else if (scene.values !== undefined && scene.values.length > 0) {
      context.addIssue({ code: "custom", path: ["values"], message: "only number scenes have values" });
    }
  });

export const checksSchema = z.object({
  passed: z.number().int().min(0),
  failed: z.number().int().min(0),
});

export const takeSchema = z.object({
  version: z.literal(1),
  title: z.string().min(1).max(200),
  area: z.string().min(1).max(60),
  startedAt: z.iso.datetime(),
  commit: z.string().min(1).max(64),
  run: z.string().min(1).max(200).optional(),
  device: z.string().min(1).max(100).optional(),
  scenes: z.array(takeSceneSchema).max(MAX_SCENES),
  checks: checksSchema.optional(),
});

export type MediaFile = z.infer<typeof mediaSchema>;
export type ValueFile = z.infer<typeof valueSchema>;
export type SceneKind = z.infer<typeof sceneKindSchema>;
export type TakeScene = z.infer<typeof takeSceneSchema>;
export type TakeChecks = z.infer<typeof checksSchema>;
export type TakeFile = z.infer<typeof takeSchema>;

const RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

/** A filename or folder piece that works on Windows, macOS and Linux. */
export function safeSegment(value: string, fallback: string, maxLength = 80): string {
  const cleaned = value
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}._-]+/gu, "-")
    .replace(/-+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, maxLength)
    .replace(/[.-]+$/g, "");
  if (cleaned === "" || cleaned === "." || cleaned === ".." || RESERVED.test(cleaned)) return fallback;
  return cleaned;
}

function withoutFolders(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts.at(-1) ?? "";
}

function extensionOf(name: string, defaultExtension: string): { readonly stem: string; readonly extension: string } {
  const dot = name.lastIndexOf(".");
  if (dot > 0 && dot < name.length - 1) {
    const extension = safeSegment(name.slice(dot + 1), "", 8).toLowerCase();
    if (extension !== "" && /^[a-z0-9]+$/.test(extension)) {
      return { stem: name.slice(0, dot), extension };
    }
  }
  const fallback = defaultExtension.startsWith(".") ? defaultExtension.slice(1) : defaultExtension;
  return { stem: name, extension: safeSegment(fallback, "bin", 8).toLowerCase() };
}

/** A safe plain file name: no folders, no reserved names, one extension. */
export function safeFileName(path: string, fallback: string, defaultExtension = "mp4", maxLength = 90): string {
  const base = withoutFolders(path).normalize("NFKC");
  const { stem, extension } = extensionOf(base, defaultExtension);
  const stemLimit = Math.max(1, maxLength - extension.length - 1);
  let safeStem = safeSegment(scrubText(stem), fallback, stemLimit);
  if (safeStem === "") safeStem = safeSegment(fallback, "file", stemLimit);
  return `${safeStem}.${extension}`;
}

export function safeFolderArea(area: string): string {
  return safeSegment(area.trim().toLowerCase().replace(/\s+/g, "-"), "take", 40);
}

const pad2 = (value: number): string => String(value).padStart(2, "0");

export function folderNameFor(date: Date, area: string): string {
  const stamp = `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}-${pad2(date.getHours())}-${pad2(date.getMinutes())}-${pad2(date.getSeconds())}-${String(date.getMilliseconds()).padStart(3, "0")}`;
  return `${stamp}-${safeFolderArea(area)}`;
}

function currentUserName(): string | undefined {
  try {
    const name = userInfo().username;
    return name.length >= 3 ? name : undefined;
  } catch {
    return undefined;
  }
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const WINDOWS_PATH = /[A-Za-z]:\\[^\s"'<>|]+/g;
const UNIX_HOME_PATH = /(?<![\p{L}\p{N}_])\/(?:Users|home|tmp|var|private)\/[^\s"'<>|]+/gu;

/** Plain single-line text without paths, addresses or the computer's user name. */
export function scrubText(value: string): string {
  let text = value.replace(/[\p{Cc}]+/gu, " ").replace(/\s+/g, " ").trim();
  text = text.replace(WINDOWS_PATH, "<path>").replace(UNIX_HOME_PATH, "<path>");
  text = text
    .split(/(\s+)/)
    .map((part) => {
      const bare = part.replace(/^[\s("'[{]+|[\s)"'\]},.;:]+$/g, "");
      return bare !== "" && isIP(bare) !== 0 ? part.replace(bare, "<address>") : part;
    })
    .join("");
  const name = currentUserName();
  if (name !== undefined) text = text.replace(new RegExp(escapeRegex(name), "giu"), "<user>");
  return text.replace(/\s+/g, " ").trim();
}

export function parseTakeFile(value: unknown): TakeFile {
  return takeSchema.parse(value);
}
