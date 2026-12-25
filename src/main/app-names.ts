import { z } from "zod";
import type { AppNames } from "../shared/app-names.js";
import type { GameProfileFiles } from "./games/store.js";

const FILE = "names.json";
const MAX_NAMES = 5000;
const savedSchema = z.record(z.string().max(255), z.string().max(200));

/** Remembers what apps are called. A phone is asked once per start, and only when a name is missing. */
export class AppNameStore {
  private known: AppNames;
  private readonly asked = new Set<string>();

  constructor(
    private readonly files: Pick<GameProfileFiles, "read" | "write">,
    /** Gets the names from a phone. */
    private readonly ask: (serial: string) => Promise<AppNames>,
    private readonly changed: (names: AppNames) => void,
    private readonly log: (line: string) => void = () => undefined,
  ) {
    this.known = this.load();
  }

  names(): AppNames {
    return this.known;
  }

  /** Asks the phones when one of these apps has no name yet. */
  async want(packages: readonly string[], serials: readonly string[]): Promise<void> {
    for (const serial of serials) {
      if (packages.every((name) => Object.hasOwn(this.known, name))) return;
      if (this.asked.has(serial)) continue;
      this.asked.add(serial);
      try {
        const found = await this.ask(serial);
        if (Object.keys(found).length === 0) continue;
        this.known = Object.fromEntries(Object.entries({ ...this.known, ...found }).slice(-MAX_NAMES));
        this.files.write(FILE, JSON.stringify(this.known));
        this.changed(this.known);
      } catch (error) {
        // Without names, the packages are shown.
        this.log(`Could not read the app names: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  private load(): AppNames {
    try {
      const saved = savedSchema.safeParse(JSON.parse(this.files.read(FILE) ?? "{}"));
      return saved.success ? saved.data : {};
    } catch {
      return {};
    }
  }
}
