import { z } from "zod";
import type { AgentControl } from "../../shared/agents.js";
import { capabilitySchema } from "./permission-store.js";

/** Everything the user can be asked about; rescue and admin are asked every time, never stored as always. */
const removableCapabilitySchema = z.union([capabilitySchema, z.enum(["rescue", "admin"])]);

const controlSchema = z.object({
  nickname: z.string().min(1).max(64),
  paused: z.boolean().default(false),
  phones: z.array(z.string().min(1).max(200)).nullable().default(null),
});

const controlFileSchema = z.array(controlSchema);

export interface AgentControlFile {
  read(): string | undefined;
  write(text: string): void;
}

/** Parses the per-agent controls file. Broken JSON or records become an empty list. */
export function parseAgentControls(text: string): AgentControl[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  const parsed = controlFileSchema.safeParse(value);
  if (!parsed.success) return [];
  return parsed.data.map((entry) => ({
    nickname: entry.nickname,
    paused: entry.paused,
    phones: entry.phones === null ? null : [...entry.phones],
  }));
}

export function serializeAgentControls(controls: readonly AgentControl[]): string {
  return JSON.stringify(controls);
}

/** Nicknames from the base name down to the exact nickname, for `-2`, `-3` suffixes. */
export function agentControlCandidates(nickname: string): string[] {
  const names: string[] = [nickname];
  let current = nickname;
  for (;;) {
    const match = /^(.*?)-(\d+)$/.exec(current);
    if (match === null) break;
    const base = match[1];
    const digits = match[2];
    if (base === undefined || digits === undefined || base === "") break;
    const suffix = Number.parseInt(digits, 10);
    if (!Number.isInteger(suffix) || suffix < 2 || String(suffix) !== digits) break;
    names.unshift(base);
    current = base;
  }
  return names;
}

/**
 * Picks the stored nickname a control change should apply to. Duplicate live agents get a
 * `-2` suffix; when the base name is known, its controls apply to the suffixed ones too.
 */
export function agentControlTarget(nickname: string, known: Iterable<string>): string {
  const names = new Set(known);
  names.add(nickname);
  for (const candidate of agentControlCandidates(nickname)) {
    if (names.has(candidate)) return candidate;
  }
  return nickname;
}

/**
 * Remembers per-agent pause and phone limits by nickname. Limits for a base name also
 * apply to its `-2`, `-3` suffixed duplicates, so reconnecting cannot escape them.
 */
export class AgentControlStore {
  private controls: AgentControl[];

  constructor(private readonly file: AgentControlFile) {
    const byName = new Map<string, AgentControl>();
    for (const entry of parseAgentControls(file.read() ?? "[]")) byName.set(entry.nickname, entry);
    this.controls = [...byName.values()];
  }

  list(): AgentControl[] {
    return this.controls.map((entry) => ({
      nickname: entry.nickname,
      paused: entry.paused,
      phones: entry.phones === null ? null : [...entry.phones],
    }));
  }

  /** The combined controls for a nickname, including any base name it inherited from. */
  effective(nickname: string): AgentControl {
    let paused = false;
    let phones: string[] | null = null;
    for (const candidate of agentControlCandidates(nickname)) {
      const record = this.controls.find((entry) => entry.nickname === candidate);
      if (record === undefined) continue;
      paused = paused || record.paused;
      if (record.phones !== null) {
        phones = phones === null ? [...record.phones] : phones.filter((serial) => record.phones?.includes(serial) === true);
      }
    }
    return { nickname, paused, phones };
  }

  isPaused(nickname: string): boolean {
    return this.effective(nickname).paused;
  }

  allowsPhone(nickname: string, serial: string): boolean {
    const phones = this.effective(nickname).phones;
    return phones === null || phones.includes(serial);
  }

  hasLimits(nickname: string): boolean {
    const control = this.effective(nickname);
    return control.paused || control.phones !== null;
  }

  setPaused(nickname: string, paused: boolean): AgentControl {
    const existing = this.controls.find((entry) => entry.nickname === nickname);
    const phones = existing?.phones ?? null;
    return this.upsert({ nickname, paused, phones });
  }

  setPhones(nickname: string, rawPhones: readonly string[] | null): AgentControl {
    const existing = this.controls.find((entry) => entry.nickname === nickname);
    const paused = existing?.paused ?? false;
    const phones = rawPhones === null ? null : [...new Set(rawPhones)];
    return this.upsert({ nickname, paused, phones });
  }

  remove(nickname: string): boolean {
    const before = this.controls.length;
    this.controls = this.controls.filter((entry) => entry.nickname !== nickname);
    if (this.controls.length === before) return false;
    this.save();
    return true;
  }

  private upsert(control: AgentControl): AgentControl {
    const normalized: AgentControl = {
      nickname: control.nickname,
      paused: control.paused,
      phones: control.phones === null ? null : [...control.phones],
    };
    if (!normalized.paused && normalized.phones === null) {
      this.remove(normalized.nickname);
      return normalized;
    }
    const index = this.controls.findIndex((entry) => entry.nickname === normalized.nickname);
    if (index === -1) this.controls = [...this.controls, normalized];
    else this.controls = this.controls.map((entry, at) => (at === index ? normalized : entry));
    this.save();
    return normalized;
  }

  private save(): void {
    this.file.write(serializeAgentControls(this.controls));
  }
}

export const agentPauseRequestSchema = z
  .object({
    nickname: z.string().min(1).max(64),
    paused: z.boolean(),
  })
  .strict();

export const agentPhonesRequestSchema = z
  .object({
    nickname: z.string().min(1).max(64),
    phones: z.array(z.string().min(1).max(200)).max(100).nullable(),
  })
  .strict();

export const removeAgentPermissionRequestSchema = z
  .object({
    agentName: z.string().min(1).max(64),
    serial: z.string().min(1).max(200),
    capability: removableCapabilitySchema,
    scope: z.enum(["session", "always", "denied"]),
    id: z.string().uuid().optional(),
  })
  .strict();

export const agentNicknameRequestSchema = z
  .object({
    nickname: z.string().min(1).max(64),
  })
  .strict();
