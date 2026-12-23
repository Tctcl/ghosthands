import { DEFAULT_USAGE_SETTINGS, usageSettingsSchema, type UsageSettings } from "../../shared/usage/index.js";
import { readJson, type JsonFile } from "./json-file.js";

/** Saves the usage sharing answer and switches. An invalid or missing file gives the defaults. */
export class UsageSettingsStore {
  constructor(private readonly file: JsonFile) {}

  load(): UsageSettings {
    const parsed = usageSettingsSchema.safeParse(readJson(this.file));
    return parsed.success ? parsed.data : DEFAULT_USAGE_SETTINGS;
  }

  save(settings: UsageSettings): void {
    this.file.write(`${JSON.stringify(settings, null, 2)}\n`);
  }
}
