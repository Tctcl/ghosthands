import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { lensIdSchema, proSettingsSchema, type ProSettings } from "../../shared/pro-camera.js";

export interface ProSettingsFile {
  read(): string | undefined;
  write(text: string): void;
}

export function nodeProSettingsFile(path: string): ProSettingsFile {
  return {
    read: () => (existsSync(path) ? readFileSync(path, "utf8") : undefined),
    write: (text) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text, { encoding: "utf8", mode: 0o600 });
    },
  };
}

type Stored = Record<string, Record<string, ProSettings>>;

function parseStored(raw: string | undefined): Stored {
  if (raw === undefined || raw.trim() === "") return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const stored: Stored = {};
  for (const [serial, lenses] of Object.entries(value as Record<string, unknown>)) {
    if (typeof lenses !== "object" || lenses === null || Array.isArray(lenses)) continue;
    const byLens: Record<string, ProSettings> = {};
    for (const [lens, settings] of Object.entries(lenses as Record<string, unknown>)) {
      if (!lensIdSchema.safeParse(lens).success) continue;
      const parsed = proSettingsSchema.safeParse(settings);
      if (parsed.success) byLens[lens] = parsed.data;
    }
    if (Object.keys(byLens).length > 0) stored[serial] = byLens;
  }
  return stored;
}

/** Remembers the pro settings last used for each phone and lens in a JSON file. */
export class ProSettingsStore {
  private state: Stored;

  constructor(private readonly file: ProSettingsFile) {
    this.state = parseStored(file.read());
  }

  get(serial: string, lens: string): ProSettings | undefined {
    return this.state[serial]?.[lens];
  }

  set(serial: string, lens: string, settings: ProSettings): void {
    const validated = proSettingsSchema.parse(settings);
    const forPhone = this.state[serial] ?? {};
    forPhone[lens] = validated;
    this.state = { ...this.state, [serial]: forPhone };
    this.file.write(`${JSON.stringify(this.state, null, 2)}\n`);
  }
}
