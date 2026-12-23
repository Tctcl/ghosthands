import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** The file access the usage stores need. Tests pass an in-memory one. */
export interface JsonFile {
  read(): string | undefined;
  write(text: string): void;
  remove(): void;
}

export function nodeJsonFile(path: string): JsonFile {
  return {
    read: () => (existsSync(path) ? readFileSync(path, "utf8") : undefined),
    write: (text) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text, { encoding: "utf8", mode: 0o600 });
    },
    remove: () => {
      rmSync(path, { force: true });
    },
  };
}

/** Reads a JSON file. Missing, unreadable or invalid files give undefined. */
export function readJson(file: JsonFile): unknown {
  try {
    const text = file.read();
    return text === undefined ? undefined : (JSON.parse(text) as unknown);
  } catch {
    return undefined;
  }
}
