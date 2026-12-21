import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  scheduleInputSchema,
  scheduleSchema,
  type Schedule,
  type ScheduleInput,
} from "../../shared/schedules.js";

/** The file operations ScheduleStore needs, injected so tests can use memory. */
export interface ScheduleFile {
  read(): string | undefined;
  write(content: string): void;
}

/** One JSON file in the app's data folder holding every schedule. */
export function nodeScheduleFile(path: string): ScheduleFile {
  return {
    read: () => (existsSync(path) ? readFileSync(path, "utf8") : undefined),
    write: (content) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content, "utf8");
    },
  };
}

/** Custom error for a schedule id that isn't saved. */
export class ScheduleNotFoundError extends Error {
  override name = "ScheduleNotFoundError";
}

/**
 * Schedules stored as a JSON array in one file. Invalid entries are skipped so a
 * hand-edited mistake in one schedule doesn't hide the rest.
 */
export class ScheduleStore {
  constructor(
    private readonly file: ScheduleFile,
    private readonly newId: () => string = randomUUID,
  ) {}

  list(): Schedule[] {
    const raw = this.file.read();
    if (raw === undefined) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
    if (!Array.isArray(parsed)) return [];
    const schedules: Schedule[] = [];
    for (const item of parsed) {
      const result = scheduleSchema.safeParse(item);
      if (result.success && !schedules.some((existing) => existing.id === result.data.id)) {
        schedules.push(result.data);
      }
    }
    return schedules;
  }

  get(id: string): Schedule | undefined {
    return this.list().find((schedule) => schedule.id === id);
  }

  create(input: ScheduleInput): Schedule {
    const parsed = scheduleInputSchema.parse(input);
    const existing = this.list();
    let id = this.newId();
    for (let attempt = 0; existing.some((schedule) => schedule.id === id) && attempt < 5; attempt += 1) {
      id = this.newId();
    }
    if (existing.some((schedule) => schedule.id === id)) {
      throw new Error("Could not create a unique schedule id. Try again.");
    }
    const schedule = scheduleSchema.parse({
      ...parsed,
      id,
      enabled: parsed.enabled ?? true,
    });
    return this.writeWith(schedule, existing);
  }

  setEnabled(id: string, enabled: boolean): Schedule {
    const existing = this.get(id);
    if (existing === undefined) {
      throw new ScheduleNotFoundError(`No schedule with id ${id}. Refresh the list and try again.`);
    }
    const parsed = scheduleSchema.parse({ ...existing, enabled });
    return this.writeWith(parsed, this.list());
  }

  save(schedule: Schedule): Schedule {
    const parsed = scheduleSchema.parse(schedule);
    return this.writeWith(parsed, this.list());
  }

  delete(id: string): boolean {
    const existing = this.list();
    const remaining = existing.filter((schedule) => schedule.id !== id);
    if (remaining.length === existing.length) return false;
    this.writeAll(remaining);
    return true;
  }

  private writeWith(schedule: Schedule, existing: readonly Schedule[]): Schedule {
    const next = existing.some((item) => item.id === schedule.id)
      ? existing.map((item) => (item.id === schedule.id ? schedule : item))
      : [...existing, schedule];
    this.writeAll(next);
    return schedule;
  }

  private writeAll(schedules: readonly Schedule[]): void {
    this.file.write(`${JSON.stringify(schedules, null, 2)}\n`);
  }
}
