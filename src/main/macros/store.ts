import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  MACRO_SCHEMA_VERSION,
  macroSchema,
  type Macro,
  type MacroDeviceSlot,
  type MacroStep,
} from "../../shared/macros.js";
import { withChangedBy } from "./maker.js";

/** The file operations MacroStore needs, injected so tests can use an in-memory store. */
export interface MacroFiles {
  /** File names in the macros folder. */
  list(): readonly string[];
  read(name: string): string | undefined;
  write(name: string, content: string): void;
  remove(name: string): void;
}

/** A macros folder on disk: one JSON file per macro. */
export function nodeMacroFiles(dir: string): MacroFiles {
  return {
    list: () => {
      if (!existsSync(dir)) return [];
      return readdirSync(dir).filter((name) => name.endsWith(".json"));
    },
    read: (name) => {
      const path = join(dir, name);
      return existsSync(path) ? readFileSync(path, "utf8") : undefined;
    },
    write: (name, content) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, name), content, "utf8");
    },
    remove: (name) => {
      rmSync(join(dir, name), { force: true });
    },
  };
}

function fileNameFor(id: string): string {
  return `${id}.json`;
}

/** Custom error for a macro that isn't in the store. */
export class MacroNotFoundError extends Error {
  override name = "MacroNotFoundError";
}

/**
 * Macros stored as JSON files, one per macro. Invalid files are skipped so a hand-edited
 * mistake in one macro doesn't hide the rest.
 */
export class MacroStore {
  private readonly listeners = new Set<() => void>();

  constructor(private readonly files: MacroFiles) {}

  /** Told after a macro was saved, changed or deleted, by whoever did it. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  list(): Macro[] {
    const macros: Macro[] = [];
    for (const name of this.files.list()) {
      const raw = this.files.read(name);
      if (raw === undefined) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        continue;
      }
      const result = macroSchema.safeParse(parsed);
      if (result.success) {
        const macro = result.data;
        macros.push(
          macro.schemaVersion === MACRO_SCHEMA_VERSION ? macro : { ...macro, schemaVersion: MACRO_SCHEMA_VERSION },
        );
      }
    }
    return macros.toSorted((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  get(id: string): Macro | undefined {
    return this.list().find((macro) => macro.id === id);
  }

  /** Finds a macro by id or name. Names are matched trimmed and case-insensitively. */
  find(reference: string): Macro | undefined {
    const wanted = reference.trim();
    const macros = this.list();
    return (
      macros.find((macro) => macro.id === wanted) ??
      macros.find((macro) => macro.name === wanted) ??
      macros.find((macro) => macro.name.toLowerCase() === wanted.toLowerCase())
    );
  }

  save(given: Macro): Macro {
    const macro: Macro = { ...given, schemaVersion: MACRO_SCHEMA_VERSION };
    const parsed = macroSchema.parse(macro);
    this.files.write(fileNameFor(parsed.id), `${JSON.stringify(parsed, null, 2)}\n`);
    this.changed();
    return parsed;
  }

  /** Replaces parts of an existing macro, keeping its id and creator. */
  update(
    id: string,
    patch: {
      readonly name?: string;
      readonly about?: string;
      readonly devices?: readonly MacroDeviceSlot[];
      readonly steps?: readonly MacroStep[];
    },
    changedBy?: string,
  ): Macro {
    const existing = this.get(id);
    if (existing === undefined) throw new MacroNotFoundError(`No macro with id ${id}. Refresh the list and try again.`);
    const changedSomething =
      patch.name !== undefined || patch.about !== undefined || patch.devices !== undefined || patch.steps !== undefined;
    const changed =
      changedSomething && changedBy !== undefined
        ? withChangedBy(existing.changedBy, changedBy)
        : existing.changedBy;
    const next = macroSchema.parse({
      ...existing,
      ...(patch.name === undefined ? {} : { name: patch.name }),
      ...(patch.about === undefined ? {} : { about: patch.about }),
      ...(patch.devices === undefined ? {} : { devices: patch.devices }),
      ...(patch.steps === undefined ? {} : { steps: patch.steps }),
      ...(changed === undefined ? {} : { changedBy: changed }),
    });
    return this.save(next);
  }

  delete(id: string): boolean {
    if (this.get(id) === undefined) return false;
    this.files.remove(fileNameFor(id));
    this.changed();
    return true;
  }
}
