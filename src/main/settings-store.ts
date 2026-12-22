import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  DEFAULT_ONBOARDING_PROGRESS,
  normalizeOnboardingProgress,
  parseOnboardingProgress,
  type OnboardingProgress,
} from "../shared/onboarding.js";
import {
  DEFAULT_APP_SETTINGS,
  appSettingsSchema,
  parseStoredAppSettings,
  type AppSettings,
} from "../shared/settings.js";

/** The app's settings file. Tests pass an in-memory file. */
export interface SettingsFile {
  read(): string | undefined;
  write(text: string): void;
}

/** A JSON settings file at `path`. The folder is created on first write. */
export function nodeSettingsFile(path: string): SettingsFile {
  return {
    read: () => (existsSync(path) ? readFileSync(path, "utf8") : undefined),
    write: (text) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text, { encoding: "utf8", mode: 0o600 });
    },
  };
}

export interface Settings {
  readonly app: AppSettings;
  readonly onboarding: OnboardingProgress;
}

function defaultOnboarding(): OnboardingProgress {
  return { ...DEFAULT_ONBOARDING_PROGRESS, setupSteps: [], tourSteps: [], seenModeTours: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads the settings JSON, keeping defaults for anything missing or malformed. */
export function parseSettings(raw: string | undefined): Settings {
  const defaults: Settings = { app: DEFAULT_APP_SETTINGS, onboarding: defaultOnboarding() };
  if (raw === undefined || raw.trim() === "") return defaults;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return defaults;
  }
  if (!isRecord(value)) return defaults;
  const { onboarding, schemaVersion: _schemaVersion, ...rest } = value;
  void _schemaVersion;
  const app = parseStoredAppSettings(rest);
  if (onboarding === undefined) return { app, onboarding: defaultOnboarding() };
  if (typeof onboarding === "string") return { app, onboarding: parseOnboardingProgress(onboarding) };
  return { app, onboarding: normalizeOnboardingProgress(onboarding) };
}

export function serializeSettings(settings: Settings): string {
  return `${JSON.stringify({ schemaVersion: 1, ...settings.app, onboarding: settings.onboarding }, null, 2)}\n`;
}

/** Keeps app settings and onboarding progress in the user's data folder. Only the main process writes it. */
export class SettingsStore {
  private state: Settings;

  constructor(private readonly file: SettingsFile) {
    this.state = parseSettings(file.read());
  }

  get(): AppSettings {
    return this.state.app;
  }

  set(settings: AppSettings): AppSettings {
    const validated = appSettingsSchema.parse(settings);
    this.state = { ...this.state, app: validated };
    this.file.write(serializeSettings(this.state));
    return validated;
  }

  onboarding(): OnboardingProgress {
    const value = this.state.onboarding;
    return {
      ...value,
      setupSteps: [...value.setupSteps],
      tourSteps: [...value.tourSteps],
      seenModeTours: [...value.seenModeTours],
    };
  }

  setOnboarding(progress: OnboardingProgress): OnboardingProgress {
    this.state = { ...this.state, onboarding: normalizeOnboardingProgress(progress) };
    this.file.write(serializeSettings(this.state));
    return this.onboarding();
  }
}
