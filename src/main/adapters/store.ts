import { adapterSchema, type Adapter } from "../../shared/adapters/schema.js";
import { gamePackageSchema } from "../../shared/games.js";
import type { GameProfileFiles } from "../games/store.js";

/** What a problem in an adapter says: where it is, and what is wrong. */
export function parseAdapter(raw: unknown): Adapter {
  const parsed = adapterSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues.slice(0, 5).map((issue) => {
    const where = issue.path.map(String).join(".");
    return where === "" ? issue.message : `${where}: ${issue.message}`;
  });
  throw new Error(`The adapter isn't right yet. ${issues.join(". ")}.`);
}

/** Adapters as JSON files, one per app. A broken file is skipped and doesn't hide the others. */
export class AdapterStore {
  constructor(private readonly files: GameProfileFiles) {}

  list(): Adapter[] {
    return this.files
      .list()
      .flatMap((name) => this.load(name) ?? [])
      .toSorted((a, b) => a.name.localeCompare(b.name));
  }

  get(packageName: string): Adapter | undefined {
    return gamePackageSchema.safeParse(packageName).success ? this.load(`${packageName}.json`) : undefined;
  }

  save(raw: unknown): Adapter {
    const adapter = parseAdapter(raw);
    this.files.write(`${adapter.package}.json`, `${JSON.stringify(adapter, null, 1)}\n`);
    return adapter;
  }

  delete(packageName: string): boolean {
    if (this.get(packageName) === undefined) return false;
    this.files.remove(`${packageName}.json`);
    return true;
  }

  private load(name: string): Adapter | undefined {
    const text = this.files.read(name);
    if (text === undefined) return undefined;
    try {
      const adapter = parseAdapter(JSON.parse(text));
      return name === `${adapter.package}.json` ? adapter : undefined;
    } catch {
      return undefined;
    }
  }
}
