import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { defaultUpdateSettings, updateSettingsSchema, type UpdateSettings } from "../../shared/updates.js";

export interface UpdateSettingsFile {
  readonly read: () => string | undefined;
  readonly write: (text: string) => void;
}

export interface UpdateSettingsStorage {
  load(): UpdateSettings;
  save(settings: UpdateSettings): void;
}

/** Saves the two update preferences in the app data folder. Invalid files fall back to defaults. */
export class UpdateSettingsStore implements UpdateSettingsStorage {
  constructor(
    private readonly file: UpdateSettingsFile,
    private readonly currentVersion: string,
  ) {}

  load(): UpdateSettings {
    try {
      const text = this.file.read();
      if (text === undefined) return defaultUpdateSettings(this.currentVersion);
      const parsed = updateSettingsSchema.safeParse(JSON.parse(text) as unknown);
      return parsed.success ? parsed.data : defaultUpdateSettings(this.currentVersion);
    } catch {
      return defaultUpdateSettings(this.currentVersion);
    }
  }

  save(settings: UpdateSettings): void {
    this.file.write(`${JSON.stringify(settings, null, 2)}\n`);
  }
}

export function nodeUpdateSettingsFile(path: string): UpdateSettingsFile {
  return {
    read: () => (existsSync(path) ? readFileSync(path, "utf8") : undefined),
    write: (text) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text, { encoding: "utf8", mode: 0o600 });
    },
  };
}
