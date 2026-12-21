import { gameProfileSchema, type GameProfile } from "../../shared/games.js";

export interface GameProfileVersion {
  readonly savedAt: string;
  readonly profile: GameProfile;
}

export interface VersionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const GAME_VERSIONS_KEY = "ghosthands.gameVersions";
export const MAX_PROFILE_VERSIONS = 8;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readAll(storage: VersionStorage): Record<string, GameProfileVersion[]> {
  let raw: string | null;
  try {
    raw = storage.getItem(GAME_VERSIONS_KEY);
  } catch {
    return {};
  }
  if (raw === null || raw.trim() === "") return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value)) return {};
    const result: Record<string, GameProfileVersion[]> = {};
    for (const [packageName, list] of Object.entries(value)) {
      if (!Array.isArray(list)) continue;
      const entries: GameProfileVersion[] = [];
      for (const item of list) {
        if (!isRecord(item) || typeof item["savedAt"] !== "string") continue;
        const parsed = gameProfileSchema.safeParse(item["profile"]);
        if (parsed.success) entries.push({ savedAt: item["savedAt"], profile: parsed.data });
      }
      if (entries.length > 0) result[packageName] = entries.slice(0, MAX_PROFILE_VERSIONS);
    }
    return result;
  } catch {
    return {};
  }
}

function writeAll(storage: VersionStorage, all: Record<string, GameProfileVersion[]>): void {
  try {
    storage.setItem(GAME_VERSIONS_KEY, JSON.stringify(all));
  } catch {
    // Storage can be unavailable; versions are a convenience, not required to save profiles.
  }
}

/** Saved snapshots for one game profile, newest first. */
export function loadProfileVersions(storage: VersionStorage, packageName: string): GameProfileVersion[] {
  return readAll(storage)[packageName] ?? [];
}

/** Remembers a saved profile version, skipping an identical newest snapshot. */
export function pushProfileVersion(
  storage: VersionStorage,
  profile: GameProfile,
  savedAt: string = new Date().toISOString(),
): GameProfileVersion[] {
  const all = readAll(storage);
  const current = all[profile.package] ?? [];
  const newest = current[0];
  if (newest !== undefined && JSON.stringify(newest.profile) === JSON.stringify(profile)) {
    return current;
  }
  const next = [{ savedAt, profile: gameProfileSchema.parse(profile) }, ...current].slice(0, MAX_PROFILE_VERSIONS);
  all[profile.package] = next;
  writeAll(storage, all);
  return next;
}

export function formatVersionTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
