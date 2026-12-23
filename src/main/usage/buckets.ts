/** Bucket functions: every number that leaves the app goes through one of these, as a fixed range. */

export function countRange(count: number): "0" | "1-5" | "6-20" | "21-100" | "gt-100" {
  if (count <= 0) return "0";
  if (count <= 5) return "1-5";
  if (count <= 20) return "6-20";
  if (count <= 100) return "21-100";
  return "gt-100";
}

export function nonzeroCountRange(count: number): "1" | "2-5" | "6-20" | "21-100" | "gt-100" {
  if (count <= 1) return "1";
  if (count <= 5) return "2-5";
  if (count <= 20) return "6-20";
  if (count <= 100) return "21-100";
  return "gt-100";
}

export function runLengthRange(ms: number): "lt-1m" | "1-5m" | "5-15m" | "15-60m" | "1-4h" | "gt-4h" {
  const minutes = ms / 60_000;
  if (minutes < 1) return "lt-1m";
  if (minutes < 5) return "1-5m";
  if (minutes < 15) return "5-15m";
  if (minutes < 60) return "15-60m";
  if (minutes < 240) return "1-4h";
  return "gt-4h";
}

export function phonesAtOnceRange(count: number): "0" | "1" | "2-3" | "4-9" | "10-plus" {
  if (count <= 0) return "0";
  if (count === 1) return "1";
  if (count <= 3) return "2-3";
  if (count <= 9) return "4-9";
  return "10-plus";
}

export function setupTimeRange(ms: number): "lt-1m" | "1-5m" | "5-15m" | "gt-15m" {
  if (ms < 60_000) return "lt-1m";
  if (ms < 300_000) return "1-5m";
  if (ms < 900_000) return "5-15m";
  return "gt-15m";
}

export function firstPictureRange(ms: number): "lt-5s" | "5-15s" | "15-60s" | "1-5m" | "gt-5m" {
  if (ms < 5_000) return "lt-5s";
  if (ms < 15_000) return "5-15s";
  if (ms < 60_000) return "15-60s";
  if (ms < 300_000) return "1-5m";
  return "gt-5m";
}

export function reconnectRange(count: number): "0" | "1-2" | "3-5" | "6-plus" {
  if (count <= 0) return "0";
  if (count <= 2) return "1-2";
  if (count <= 5) return "3-5";
  return "6-plus";
}

/** Whole calendar days since install: 0 is the first day. */
export function timeSinceInstallRange(days: number): "first-day" | "first-week" | "2-4-weeks" | "5-12-weeks" | "longer" {
  if (days <= 0) return "first-day";
  if (days < 7) return "first-week";
  if (days < 28) return "2-4-weeks";
  if (days < 84) return "5-12-weeks";
  return "longer";
}
