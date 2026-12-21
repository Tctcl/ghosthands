import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gamePackageSchema, gameProfileSchema, type GameProfile } from "../../shared/games.js";

/** The file operations GameProfileStore needs, injected so tests can use an in-memory store. */
export interface GameProfileFiles {
  /** File names in the games folder. */
  list(): readonly string[];
  read(name: string): string | undefined;
  write(name: string, content: string): void;
  remove(name: string): void;
}

/** A games folder on disk: one JSON file per app package. */
export function nodeGameProfileFiles(dir: string): GameProfileFiles {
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

function fileNameFor(packageName: string): string | undefined {
  const parsed = gamePackageSchema.safeParse(packageName);
  return parsed.success ? `${parsed.data}.json` : undefined;
}

/**
 * Game profiles stored as JSON files, one per app package. Invalid files are skipped so a
 * hand-edited mistake in one profile doesn't hide the rest.
 */
export class GameProfileStore {
  constructor(private readonly files: GameProfileFiles) {}

  list(): GameProfile[] {
    const profiles: GameProfile[] = [];
    for (const name of this.files.list()) {
      const raw = this.files.read(name);
      if (raw === undefined) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        continue;
      }
      const result = gameProfileSchema.safeParse(parsed);
      if (!result.success) continue;
      // One file per package, named after that package.
      if (name !== `${result.data.package}.json`) continue;
      profiles.push(result.data);
    }
    return profiles.toSorted((a, b) => a.name.localeCompare(b.name) || a.package.localeCompare(b.package));
  }

  get(packageName: string): GameProfile | undefined {
    const name = fileNameFor(packageName);
    if (name === undefined) return undefined;
    const raw = this.files.read(name);
    if (raw === undefined) return undefined;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return undefined;
    }
    const result = gameProfileSchema.safeParse(parsed);
    if (!result.success || result.data.package !== packageName) return undefined;
    return result.data;
  }

  save(profile: GameProfile): GameProfile {
    const parsed = gameProfileSchema.parse(profile);
    const name = fileNameFor(parsed.package);
    if (name === undefined) throw new Error("That is not a valid Android package name.");
    this.files.write(name, `${JSON.stringify(parsed, null, 2)}\n`);
    return parsed;
  }

  delete(packageName: string): boolean {
    if (this.get(packageName) === undefined) return false;
    const name = fileNameFor(packageName);
    if (name === undefined) return false;
    this.files.remove(name);
    return true;
  }
}
