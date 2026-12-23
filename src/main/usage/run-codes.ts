import { runIdSchema } from "../../shared/usage/index.js";
import { readJson, type JsonFile } from "./json-file.js";

/** Run codes stay here for 90 days, so their data can still be deleted from the server. */
export const RUN_CODE_KEEP_MS = 90 * 24 * 60 * 60 * 1000;

interface RunCodeEntry {
  readonly run: string;
  /** ISO time the run code was made. */
  readonly date: string;
}

export class RunCodeStore {
  constructor(private readonly file: JsonFile) {}

  /** The codes still kept, after dropping those older than 90 days. */
  list(now: number): string[] {
    return this.load(now).map((entry) => entry.run);
  }

  add(run: string, now: number): void {
    const entries = this.load(now).filter((entry) => entry.run !== run);
    entries.push({ run, date: new Date(now).toISOString() });
    this.save(entries);
  }

  forget(run: string, now: number): void {
    this.save(this.load(now).filter((entry) => entry.run !== run));
  }

  private load(now: number): RunCodeEntry[] {
    const value = readJson(this.file);
    if (!Array.isArray(value)) return [];
    const entries: RunCodeEntry[] = [];
    for (const item of value) {
      if (typeof item !== "object" || item === null) continue;
      const record = item as Record<string, unknown>;
      const run = runIdSchema.safeParse(record["run"]);
      const date = typeof record["date"] === "string" ? Date.parse(record["date"]) : Number.NaN;
      if (!run.success || Number.isNaN(date)) continue;
      if (now - date > RUN_CODE_KEEP_MS) continue;
      entries.push({ run: run.data, date: new Date(date).toISOString() });
    }
    return entries;
  }

  private save(entries: readonly RunCodeEntry[]): void {
    if (entries.length === 0) this.file.remove();
    else this.file.write(`${JSON.stringify(entries, null, 2)}\n`);
  }
}
