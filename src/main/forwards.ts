import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { AdbRunner } from "./adb.js";
import { serialSchema } from "./validate.js";

/** One `adb forward tcp:<port>` the app made for a device. */
export interface ForwardEntry {
  readonly serial: string;
  readonly port: number;
}

/** Where the forward list is kept. Tests pass an in-memory file. */
export interface ForwardFile {
  read(): string | undefined;
  write(text: string): void;
}

/** A JSON file at `path`. The folder is created on first write. */
export function forwardFile(path: string): ForwardFile {
  return {
    read: () => (existsSync(path) ? readFileSync(path, "utf8") : undefined),
    write: (text) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text, "utf8");
    },
  };
}

/** The part of the forward list a session needs. */
export interface ForwardTracker {
  add(serial: string, port: number): void;
  remove(serial: string, port: number): void;
}

/** Parses the forwards file; ignores malformed entries so a broken file costs nothing. */
export function parseForwards(raw: string | undefined): ForwardEntry[] {
  if (raw === undefined) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const entries: ForwardEntry[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) continue;
    const serial = "serial" in item ? item.serial : undefined;
    const port = "port" in item ? item.port : undefined;
    if (typeof serial !== "string" || !serialSchema.safeParse(serial).success) continue;
    if (typeof port !== "number" || !Number.isInteger(port) || port <= 0 || port > 65535) continue;
    entries.push({ serial, port });
  }
  return entries;
}

/**
 * Remembers the adb port forwards the app makes so a crash's leftovers can be
 * removed on the next start.
 */
export class ForwardStore implements ForwardTracker {
  private entries: ForwardEntry[];

  constructor(private readonly file: ForwardFile) {
    this.entries = parseForwards(file.read());
  }

  add(serial: string, port: number): void {
    if (this.entries.some((entry) => entry.serial === serial && entry.port === port)) return;
    this.entries = [...this.entries, { serial, port }];
    this.save();
  }

  remove(serial: string, port: number): void {
    const next = this.entries.filter((entry) => entry.serial !== serial || entry.port !== port);
    if (next.length === this.entries.length) return;
    this.entries = next;
    this.save();
  }

  /** Removes leftovers from an earlier run and empties the file. Errors are ignored. */
  async cleanup(runAdb: AdbRunner): Promise<void> {
    const entries = this.entries;
    this.entries = [];
    this.save();
    for (const entry of entries) {
      try {
        await runAdb(["-s", entry.serial, "forward", "--remove", `tcp:${entry.port}`]);
      } catch {
        // The device may be unplugged or adb may be missing; startup continues either way.
      }
    }
  }

  private save(): void {
    this.file.write(JSON.stringify(this.entries));
  }
}
