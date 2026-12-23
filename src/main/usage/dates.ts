/** Local calendar keys for "first open today / week / month" and time since install. */

export interface LocalDates {
  readonly installDay: string;
  readonly lastOpenDay: string;
  readonly lastOpenWeek: string;
  readonly lastOpenMonth: string;
}

export interface OpenFlags {
  readonly firstOpenToday: boolean;
  readonly firstOpenWeek: boolean;
  readonly firstOpenMonth: boolean;
  /** Whole days from the install day to today. */
  readonly daysSinceInstall: number;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** YYYY-MM-DD in local time. */
export function localDay(now: Date): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The Monday of the local week, as YYYY-MM-DD. */
export function localWeek(now: Date): string {
  const offset = (now.getDay() + 6) % 7;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
  return localDay(monday);
}

/** YYYY-MM in local time. */
export function localMonth(now: Date): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
}

function dayNumber(day: string): number {
  const [year, month, date] = day.split("-").map((part) => Number.parseInt(part, 10));
  return Date.UTC(year ?? 1970, (month ?? 1) - 1, date ?? 1) / 86_400_000;
}

/**
 * Works out the flags for this start and the dates to save. Without a saved file, this is the first open
 * and the install day is today.
 */
export function openFlags(stored: LocalDates | undefined, now: Date): { readonly flags: OpenFlags; readonly next: LocalDates } {
  const today = localDay(now);
  const week = localWeek(now);
  const month = localMonth(now);
  const installDay = stored?.installDay ?? today;
  const flags: OpenFlags = {
    firstOpenToday: stored === undefined || stored.lastOpenDay !== today,
    firstOpenWeek: stored === undefined || stored.lastOpenWeek !== week,
    firstOpenMonth: stored === undefined || stored.lastOpenMonth !== month,
    daysSinceInstall: Math.max(0, dayNumber(today) - dayNumber(installDay)),
  };
  return { flags, next: { installDay, lastOpenDay: today, lastOpenWeek: week, lastOpenMonth: month } };
}

/** Accepts only a saved file with the four date keys in the right shape. */
export function parseLocalDates(value: unknown): LocalDates | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const keys = ["installDay", "lastOpenDay", "lastOpenWeek", "lastOpenMonth"] as const;
  const record = value as Record<string, unknown>;
  const result: Partial<Record<(typeof keys)[number], string>> = {};
  for (const key of keys) {
    const text = record[key];
    if (typeof text !== "string" || !/^\d{4}-\d{2}(-\d{2})?$/.test(text)) return undefined;
    result[key] = text;
  }
  return result as LocalDates;
}
