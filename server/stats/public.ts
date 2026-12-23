import { dayOf, metricValue, weekStartOfDay, type UsageTotals } from "./store.js";

const ROUND_STEP = 10;
const PHONE_MODEL_REPORT_MINIMUM = 10;

export interface PublicPhoneModel {
  readonly model: string;
  /** Rounded number of runs in which at least one capability worked on this model. */
  readonly runs_working: number;
}

export interface PublicStats {
  readonly active_this_week: number;
  readonly runs_total: number;
  readonly screen_minutes: number;
  readonly people_taps: number;
  readonly agent_taps: number;
  readonly macros_run: number;
  readonly files_copied: number;
  readonly phones_working: readonly PublicPhoneModel[];
  readonly other_phones: number;
}

export function roundPublicCount(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value / ROUND_STEP) * ROUND_STEP;
}

/** Rounded totals for the website. Never includes a run id or anything about one run. */
export function buildPublicStats(totals: UsageTotals, nowMs: number): PublicStats {
  const week = weekStartOfDay(dayOf(nowMs));
  const activeThisWeek = totals.weekly.get(week)?.get("first_open_week") ?? 0;
  const reportsByModel = totals.metrics.get("phone_model_reports");
  const workedByModel = totals.metrics.get("phone_model_worked");
  const phones: PublicPhoneModel[] = [];
  let otherWorked = 0;
  if (reportsByModel !== undefined) {
    for (const [model, reports] of reportsByModel) {
      const worked = workedByModel?.get(model) ?? 0;
      if (reports >= PHONE_MODEL_REPORT_MINIMUM && worked > 0) {
        phones.push({ model, runs_working: roundPublicCount(worked) });
      } else if (reports < PHONE_MODEL_REPORT_MINIMUM) {
        otherWorked += worked;
      }
    }
  }
  phones.sort((a, b) => b.runs_working - a.runs_working || a.model.localeCompare(b.model));
  return {
    active_this_week: roundPublicCount(activeThisWeek),
    runs_total: roundPublicCount(metricValue(totals, "runs_total")),
    screen_minutes: roundPublicCount(metricValue(totals, "screen_minutes")),
    people_taps: roundPublicCount(metricValue(totals, "people_taps")),
    agent_taps: roundPublicCount(metricValue(totals, "agent_taps")),
    macros_run: roundPublicCount(metricValue(totals, "macros_run")),
    files_copied: roundPublicCount(metricValue(totals, "files_copied")),
    phones_working: phones,
    other_phones: roundPublicCount(otherWorked),
  };
}
