import { z } from "zod";
import type { DeviceKind } from "./devices.js";
import { serialSchema } from "./actions/schemas.js";

/** The fixed set of device icons a look may use. */
export const DEVICE_ICONS = ["phone", "tablet", "switch", "handheld", "tv", "watch"] as const;
export type DeviceIcon = (typeof DEVICE_ICONS)[number];

export const DEVICE_ICON_LABELS: Readonly<Record<DeviceIcon, string>> = {
  phone: "Phone",
  tablet: "Tablet",
  switch: "Switch",
  handheld: "Handheld",
  tv: "TV",
  watch: "Watch",
};

/** Device colour names mapped to the tokens in tokens.css. */
export const DEVICE_COLOR_IDS = ["mint", "amber", "red", "pink", "blue", "grey"] as const;
export type DeviceColor = (typeof DEVICE_COLOR_IDS)[number];

export const DEVICE_COLOR_LABELS: Readonly<Record<DeviceColor, string>> = {
  mint: "Mint",
  amber: "Amber",
  red: "Red",
  pink: "Pink",
  blue: "Blue",
  grey: "Grey",
};

export const DEVICE_COLOR_TOKENS: Readonly<Record<DeviceColor, string>> = {
  mint: "var(--ecto)",
  amber: "var(--lantern)",
  red: "var(--live)",
  pink: "var(--agent-3)",
  blue: "var(--agent-4)",
  grey: "var(--muted)",
};

export function deviceColorValue(color: DeviceColor): string {
  return DEVICE_COLOR_TOKENS[color];
}

/** A device's remembered look. It belongs to the hardware id, not to one adb connection. */
export interface DeviceLook {
  readonly hardwareId: string;
  readonly nickname: string;
  readonly icon: DeviceIcon;
  readonly color: DeviceColor;
}

/** A remembered look with the connection serials seen for it and when it was last connected. */
export interface DeviceLookRecord extends DeviceLook {
  readonly lastSeen: string;
  readonly serials: readonly string[];
}

/** One remembered device as the window sees it. */
export interface DeviceLookEntry extends DeviceLookRecord {
  readonly connected: boolean;
}

export type LooksResult =
  | { readonly ok: true; readonly devices: readonly DeviceLookEntry[] }
  | { readonly ok: false; readonly error: string };

export const hardwareIdSchema = z
  .string()
  .trim()
  .min(1, "Enter a hardware id.")
  .max(128, "Keep the hardware id to 128 characters.")
  .regex(/^[A-Za-z0-9._:-]+$/, "Use letters, digits, dots, colons, underscores or hyphens.");

export const deviceIconSchema = z.enum(DEVICE_ICONS);

export const deviceColorSchema = z.enum(DEVICE_COLOR_IDS);

export const deviceNicknameSchema = z
  .string()
  .trim()
  .min(1, "Enter a nickname.")
  .max(48, "Keep the nickname to 48 characters.")
  .refine(
    (value) => !Array.from(value).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127),
    "Use plain text with no control characters.",
  );

export const deviceLookSchema: z.ZodType<DeviceLook> = z
  .object({
    hardwareId: hardwareIdSchema,
    nickname: deviceNicknameSchema,
    icon: deviceIconSchema,
    color: deviceColorSchema,
  })
  .strict();

export const deviceLookRecordSchema: z.ZodType<DeviceLookRecord> = z
  .object({
    hardwareId: hardwareIdSchema,
    nickname: deviceNicknameSchema,
    icon: deviceIconSchema,
    color: deviceColorSchema,
    lastSeen: z.string().datetime(),
    serials: z.array(serialSchema).max(32),
  })
  .strict();

function normalizedModel(model: string | undefined): string {
  return (model ?? "").replaceAll("_", " ").replace(/\s+/g, " ").trim();
}

export function defaultNickname(model: string | undefined, kind: DeviceKind): string {
  const cleaned = normalizedModel(model);
  if (cleaned !== "") return cleaned.slice(0, 48);
  return kind === "switch" ? "Nintendo Switch" : "Android device";
}

export function defaultIcon(model: string | undefined, kind: DeviceKind): DeviceIcon {
  if (kind === "switch") return "switch";
  const text = normalizedModel(model).toLowerCase();
  if (text === "") return "phone";
  if (/\b(tv|bravia|chromecast|shield|box|television)\b/.test(text)) return "tv";
  if (/(\bwatch\b|wear|sm-r\d|galaxy watch)/.test(text)) return "watch";
  if (/(\btab\b|\btablet\b|sm-t\d|sm-x\d|\bpad\b)/.test(text)) return "tablet";
  if (/(handheld|retro|\bodin\b|rp\d|playdate|steam deck)/.test(text)) return "handheld";
  return "phone";
}

function hashText(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function defaultColor(hardwareId: string, kind: DeviceKind): DeviceColor {
  if (kind === "switch") return "amber";
  const index = hashText(hardwareId) % DEVICE_COLOR_IDS.length;
  return DEVICE_COLOR_IDS[index] ?? "mint";
}

/** The look a device gets before the user sets one. */
export function defaultDeviceLook(hardwareId: string, model: string | undefined, kind: DeviceKind): DeviceLook {
  return {
    hardwareId: hardwareId.trim(),
    nickname: defaultNickname(model, kind),
    icon: defaultIcon(model, kind),
    color: defaultColor(hardwareId.trim(), kind),
  };
}

/** A short, readable hardware id for lists, such as 8F3C...A19D. */
export function shortenHardwareId(hardwareId: string): string {
  const trimmed = hardwareId.trim();
  if (trimmed === "") return "Unknown";
  if (trimmed.length <= 9) return trimmed.toUpperCase();
  return `${trimmed.slice(0, 4).toUpperCase()}...${trimmed.slice(-4).toUpperCase()}`;
}

/** Plain relative time for a remembered device, in sentence case. */
export function lastSeenText(iso: string, now: number): string {
  const seen = Date.parse(iso);
  if (!Number.isFinite(seen)) return "Last seen unknown";
  const diff = Math.max(0, now - seen);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "Last seen just now";
  if (minutes < 60) return `Last seen ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Last seen ${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Last seen yesterday";
  if (days < 7) return `Last seen ${days} days ago`;
  return `Last seen ${new Date(seen).toISOString().slice(0, 10)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads the device looks JSON tolerantly; broken records are skipped, not fatal. */
export function parseStoredLooks(raw: string | undefined): DeviceLookRecord[] {
  if (raw === undefined || raw.trim() === "") return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!isRecord(value)) return [];
  const looksRaw = value["looks"];
  const records: DeviceLookRecord[] = [];
  if (Array.isArray(looksRaw)) {
    for (const item of looksRaw) {
      const parsed = deviceLookRecordSchema.safeParse(item);
      if (parsed.success) records.push(parsed.data);
    }
  } else if (isRecord(looksRaw)) {
    for (const item of Object.values(looksRaw)) {
      const parsed = deviceLookRecordSchema.safeParse(item);
      if (parsed.success) records.push(parsed.data);
    }
  }
  const seen = new Set<string>();
  return records.filter((record) => {
    if (seen.has(record.hardwareId)) return false;
    seen.add(record.hardwareId);
    return true;
  });
}

export function serializeLooks(looks: readonly DeviceLookRecord[]): string {
  const byId: Record<string, DeviceLookRecord> = {};
  for (const look of looks.toSorted((a, b) => a.hardwareId.localeCompare(b.hardwareId))) {
    byId[look.hardwareId] = {
      hardwareId: look.hardwareId,
      nickname: look.nickname,
      icon: look.icon,
      color: look.color,
      lastSeen: look.lastSeen,
      serials: [...look.serials],
    };
  }
  return `${JSON.stringify({ schemaVersion: 1, looks: byId }, null, 2)}\n`;
}
