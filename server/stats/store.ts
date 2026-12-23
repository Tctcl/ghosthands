import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  MAX_TIMELINE_EVENTS_PER_RUN,
  PHONE_CAPABILITIES,
  sharingLevelOfState,
  usageStateFromReport,
  usageStateSchema,
  usageTimelineEventSchema,
  type UsageReport,
  type UsageState,
  type UsageTimelineEvent,
} from "../../src/shared/usage/index.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export function dayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function weekStartOfDay(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  const daysSinceMonday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - daysSinceMonday);
  return date.toISOString().slice(0, 10);
}

export function addDays(day: string, delta: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

export function hashRunCode(run: string): string {
  return createHash("sha256").update(run).digest("hex");
}

export type RunStatus = "open" | "ended" | "ended-unclean";

export interface StoredRun {
  readonly run: string;
  readonly firstDay: string;
  readonly lastDay: string;
  /** Time of the newest report. Only used for "last heard from", never shown as a date. */
  readonly lastReceivedAt: number;
  readonly latestPart: number;
  readonly final: boolean;
  readonly late: boolean;
  readonly cutOff: boolean;
  readonly hasTimeline: boolean;
  readonly eventCount: number;
  readonly state: UsageState;
  readonly status: RunStatus;
}

export interface StoredEvent {
  readonly run: string;
  readonly n: number;
  readonly t: number;
  readonly event: UsageTimelineEvent;
}

export interface UsageTotals {
  readonly daily: Map<string, Map<string, number>>;
  readonly weekly: Map<string, Map<string, number>>;
  readonly metrics: Map<string, Map<string, number>>;
  readonly failures: Map<string, Map<string, Map<string, number>>>;
  readonly setupByOs: Map<string, Map<string, number>>;
  readonly featuresByVersion: Map<string, Map<string, Map<string, number>>>;
}

export interface AcceptResult {
  readonly stored: boolean;
  readonly reason: "stored" | "deleted" | "frozen";
}

export interface StoreOptions {
  readonly path: string;
  readonly keepDays: number;
  readonly now?: () => number;
  /** Reports are turned away once the database is this big, so nobody can fill the disk. */
  readonly maxBytes?: number;
}

export const DEFAULT_MAX_BYTES = 2 * 1024 ** 3;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS runs (
  run TEXT PRIMARY KEY,
  first_day TEXT NOT NULL,
  last_day TEXT NOT NULL,
  last_received_at INTEGER NOT NULL,
  latest_part INTEGER NOT NULL,
  final INTEGER NOT NULL,
  late INTEGER NOT NULL,
  cut_off INTEGER NOT NULL,
  has_timeline INTEGER NOT NULL,
  state_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS runs_first_day ON runs(first_day);
CREATE TABLE IF NOT EXISTS run_events (
  run TEXT NOT NULL,
  n INTEGER NOT NULL,
  t INTEGER NOT NULL,
  kind TEXT NOT NULL,
  event_json TEXT NOT NULL,
  PRIMARY KEY (run, n)
);
CREATE TABLE IF NOT EXISTS deleted_runs (
  run_hash TEXT PRIMARY KEY,
  deleted_day TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS frozen_weeks (
  week_start TEXT PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS frozen_daily (
  day TEXT NOT NULL,
  metric TEXT NOT NULL,
  key TEXT NOT NULL,
  value INTEGER NOT NULL,
  PRIMARY KEY (day, metric, key)
);
CREATE TABLE IF NOT EXISTS frozen_weekly (
  week_start TEXT NOT NULL,
  metric TEXT NOT NULL,
  key TEXT NOT NULL,
  value INTEGER NOT NULL,
  PRIMARY KEY (week_start, metric, key)
);
CREATE TABLE IF NOT EXISTS frozen_totals (
  metric TEXT NOT NULL,
  key TEXT NOT NULL,
  value INTEGER NOT NULL,
  PRIMARY KEY (metric, key)
);
CREATE TABLE IF NOT EXISTS frozen_failures (
  key_kind TEXT NOT NULL,
  key_value TEXT NOT NULL,
  code TEXT NOT NULL,
  value INTEGER NOT NULL,
  PRIMARY KEY (key_kind, key_value, code)
);
CREATE TABLE IF NOT EXISTS frozen_setup (
  os TEXT NOT NULL,
  step TEXT NOT NULL,
  value INTEGER NOT NULL,
  PRIMARY KEY (os, step)
);
CREATE TABLE IF NOT EXISTS frozen_features (
  app_version TEXT NOT NULL,
  feature TEXT NOT NULL,
  result TEXT NOT NULL,
  value INTEGER NOT NULL,
  PRIMARY KEY (app_version, feature, result)
);
`;

type Row = Record<string, unknown>;

function text(row: Row, column: string): string | undefined {
  const value = row[column];
  return typeof value === "string" ? value : undefined;
}

function integer(row: Row, column: string): number {
  const value = row[column];
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  return 0;
}

function strongText(row: Row, column: string): string {
  return text(row, column) ?? "";
}

function increment(map: Map<string, number>, key: string, delta: number): void {
  if (delta === 0) return;
  map.set(key, (map.get(key) ?? 0) + delta);
}

function nested(map: Map<string, Map<string, number>>, key: string): Map<string, number> {
  let inner = map.get(key);
  if (inner === undefined) {
    inner = new Map<string, number>();
    map.set(key, inner);
  }
  return inner;
}

function nested3(
  map: Map<string, Map<string, Map<string, number>>>,
  outer: string,
  inner: string,
): Map<string, number> {
  let mid = map.get(outer);
  if (mid === undefined) {
    mid = new Map<string, Map<string, number>>();
    map.set(outer, mid);
  }
  let leaf = mid.get(inner);
  if (leaf === undefined) {
    leaf = new Map<string, number>();
    mid.set(inner, leaf);
  }
  return leaf;
}

function addPeriod(
  map: Map<string, Map<string, number>>,
  period: string,
  metric: string,
  key: string,
  value: number,
): void {
  if (value === 0) return;
  increment(nested(map, period), key === "" ? metric : `${metric}\u0000${key}`, value);
}

function addFailure(
  totals: UsageTotals,
  kind: string,
  keyValue: string,
  code: string,
  value = 1,
): void {
  increment(nested3(totals.failures, kind, keyValue), code, value);
}

function addMetric(totals: UsageTotals, metric: string, key: string, value: number): void {
  increment(nested(totals.metrics, metric), key, value);
}

export function emptyTotals(): UsageTotals {
  return {
    daily: new Map(),
    weekly: new Map(),
    metrics: new Map(),
    failures: new Map(),
    setupByOs: new Map(),
    featuresByVersion: new Map(),
  };
}

export function metricValue(totals: UsageTotals, metric: string, key = ""): number {
  return totals.metrics.get(metric)?.get(key) ?? 0;
}

function capabilityResult(phone: NonNullable<UsageState["phones"]>[number], capability: (typeof PHONE_CAPABILITIES)[number]) {
  return phone.capabilities[capability];
}

export function summarizeRunsInto(totals: UsageTotals, runs: readonly StoredRun[]): void {
  for (const run of runs) {
    const state = run.state;
    const basics = state.basics;
    const problems = state.problems;
    const features = state.features;
    const agents = state.agents;
    const day = run.firstDay;
    const week = weekStartOfDay(day);
    const appVersion = basics?.app_version ?? "unknown";
    const os = basics?.os ?? "unknown";
    let runHadFailure = false;

    addMetric(totals, "runs_total", "", 1);
    addPeriod(totals.daily, day, "active_runs", "", 1);
    addPeriod(totals.weekly, week, "active_runs", "", 1);

    if (basics !== undefined) {
      addMetric(totals, "basics_reports", "", 1);
      if (basics.last_run_crashed) addMetric(totals, "crashed_reports", "", 1);
      addMetric(totals, "app_version", basics.app_version, 1);
      addMetric(totals, "os", basics.os, 1);
      addMetric(totals, "language", basics.language, 1);
      addMetric(totals, "install_type", basics.install_type, 1);
      addMetric(totals, "sharing_level", sharingLevelOfState(state, run.hasTimeline), 1);
      if (basics.first_open_today) {
        addPeriod(totals.daily, day, "first_open_today", "", 1);
        addPeriod(totals.weekly, week, "first_open_today", "", 1);
      }
      if (basics.first_open_week) {
        addPeriod(totals.daily, day, "first_open_week", "", 1);
        addPeriod(totals.weekly, week, "first_open_week", "", 1);
      }
      if (basics.first_open_month) {
        addPeriod(totals.daily, day, "first_open_month", "", 1);
        addPeriod(totals.weekly, week, "first_open_month", "", 1);
      }
    } else {
      addMetric(totals, "sharing_level", sharingLevelOfState(state, run.hasTimeline), 1);
    }

    if (state.phones !== undefined) {
      addMetric(totals, "phone_runs", "", 1);
      for (const phone of state.phones) {
        addMetric(totals, "phone_model_reports", phone.model, 1);
        let anyWorked = false;
        for (const capability of PHONE_CAPABILITIES) {
          const result = capabilityResult(phone, capability);
          if (result.status === "worked") anyWorked = true;
          if (result.status === "failed" && result.failure !== undefined) {
            addFailure(totals, "phone_model", phone.model, result.failure);
            addFailure(totals, "android_version", phone.android, result.failure);
            addFailure(totals, "app_version", appVersion, result.failure);
            addMetric(totals, "failure_code", result.failure, 1);
            runHadFailure = true;
          }
        }
        if (anyWorked) addMetric(totals, "phone_model_worked", phone.model, 1);
      }
    }

    if (problems !== undefined) {
      addMetric(totals, "problem_runs", "", 1);
      if (problems.failures.length > 0) runHadFailure = true;
      for (const failure of problems.failures) {
        addFailure(totals, "app_version", appVersion, failure.code);
        addMetric(totals, "failure_code", failure.code, 1);
        addMetric(totals, "problem_code", failure.code, 1);
      }
      if (problems.setup !== undefined) {
        increment(nested(totals.setupByOs, os), problems.setup.last_step, 1);
        addMetric(totals, "setup_reports", "", 1);
      }
    }

    if (features !== undefined) {
      addMetric(totals, "features_reports", "", 1);
      for (const item of features.items) {
        if (item.opened) increment(nested3(totals.featuresByVersion, appVersion, item.feature), "opened", 1);
        if (item.worked) increment(nested3(totals.featuresByVersion, appVersion, item.feature), "worked", 1);
        if (item.failed) increment(nested3(totals.featuresByVersion, appVersion, item.feature), "failed", 1);
      }
      if (features.time_to_first_picture !== undefined) {
        addMetric(totals, "time_to_first_picture", features.time_to_first_picture, 1);
      }
      if (features.reconnects !== undefined) addMetric(totals, "reconnects", features.reconnects, 1);
      addMetric(totals, "screen_minutes", "", features.totals.screen_minutes);
      addMetric(totals, "people_taps", "", features.totals.people_taps);
      addMetric(totals, "agent_taps", "", features.totals.agent_taps);
      addMetric(totals, "macros_run", "", features.totals.macros_run);
      addMetric(totals, "files_copied", "", features.totals.files_copied);
    }

    if (agents !== undefined) {
      addMetric(totals, "agent_runs", "", 1);
      for (const program of agents.programs) addMetric(totals, "agent_program", program, 1);
      addMetric(totals, "agent_action_reports", "", agents.actions.length);
      addMetric(totals, "permissions_allowed", "", agents.permissions.allowed);
      addMetric(totals, "permissions_denied", "", agents.permissions.denied);
      addMetric(totals, "permissions_unanswered", "", agents.permissions.unanswered);
    }

    addMetric(totals, "timeline_events", "", run.eventCount);
    if (run.hasTimeline) addMetric(totals, "timeline_runs", "", 1);
    if (run.cutOff) addMetric(totals, "cut_off_runs", "", 1);
    if (runHadFailure) addMetric(totals, "failure_runs", "", 1);
  }
}

export class StatsStore {
  private readonly db: DatabaseSync;
  private readonly keepDays: number;
  private readonly now: () => number;
  private readonly maxBytes: number;

  constructor(options: StoreOptions) {
    this.keepDays = options.keepDays;
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    this.now = options.now ?? Date.now;
    if (options.path !== ":memory:") {
      mkdirSync(dirname(options.path), { recursive: true, mode: 0o700 });
    }
    this.db = new DatabaseSync(options.path);
    // WAL with NORMAL keeps every commit durable across an app crash, and avoids a disk sync per report.
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; PRAGMA busy_timeout = 5000;");
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  private transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** Pages in use, without the free ones that deleting left behind. */
  get isFull(): boolean {
    const row = this.db
      .prepare(
        `SELECT (SELECT page_count FROM pragma_page_count) - (SELECT freelist_count FROM pragma_freelist_count) AS pages,
          (SELECT page_size FROM pragma_page_size) AS size`,
      )
      .get() as Row;
    return integer(row, "pages") * integer(row, "size") >= this.maxBytes;
  }

  private isFrozenWeek(weekStart: string): boolean {
    return this.db.prepare("SELECT 1 AS present FROM frozen_weeks WHERE week_start = ?").get(weekStart) !== undefined;
  }

  private getRunRow(run: string): Row | undefined {
    const row = this.db.prepare("SELECT * FROM runs WHERE run = ?").get(run);
    return row === undefined ? undefined : (row as Row);
  }

  acceptReport(report: UsageReport, nowMs = this.now()): AcceptResult {
    const day = dayOf(nowMs);
    const hash = hashRunCode(report.run);
    return this.transaction(() => {
      if (this.db.prepare("SELECT 1 AS present FROM deleted_runs WHERE run_hash = ?").get(hash) !== undefined) {
        return { stored: false, reason: "deleted" };
      }
      const existing = this.getRunRow(report.run);
      if (existing === undefined) {
        const week = weekStartOfDay(day);
        if (this.isFrozenWeek(week)) return { stored: false, reason: "frozen" };
        const state = usageStateFromReport(report);
        this.db
          .prepare(
            `INSERT INTO runs
              (run, first_day, last_day, last_received_at, latest_part, final, late, cut_off, has_timeline, state_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
          )
          .run(
            report.run,
            day,
            day,
            nowMs,
            report.part,
            report.final ? 1 : 0,
            report.late ? 1 : 0,
            report.timeline === undefined ? 0 : 1,
            JSON.stringify(state),
          );
        this.insertEvents(report.run, report.timeline ?? []);
        return { stored: true, reason: "stored" };
      }

      const firstDay = strongText(existing, "first_day");
      const week = weekStartOfDay(firstDay);
      if (this.isFrozenWeek(week)) return { stored: false, reason: "frozen" };

      const existingPart = integer(existing, "latest_part");
      const existingFinal = integer(existing, "final") === 1;
      const existingTimeline = integer(existing, "has_timeline") === 1;
      const newer = report.part > existingPart;
      const hasTimeline = existingTimeline || report.timeline !== undefined;
      if (newer) {
        const state = usageStateFromReport(report);
        this.db
          .prepare(
            `UPDATE runs SET last_day = ?, last_received_at = ?, latest_part = ?, final = ?, late = ?,
              has_timeline = ?, state_json = ? WHERE run = ?`,
          )
          .run(
            day,
            nowMs,
            report.part,
            existingFinal || report.final ? 1 : 0,
            report.late ? 1 : 0,
            hasTimeline ? 1 : 0,
            JSON.stringify(state),
            report.run,
          );
      } else {
        this.db
          .prepare("UPDATE runs SET last_day = ?, last_received_at = ?, has_timeline = ? WHERE run = ?")
          .run(day, nowMs, hasTimeline ? 1 : 0, report.run);
      }
      const dropped = this.insertEvents(report.run, report.timeline ?? []);
      if (dropped) {
        this.db.prepare("UPDATE runs SET cut_off = 1 WHERE run = ?").run(report.run);
      }
      return { stored: true, reason: "stored" };
    });
  }

  private insertEvents(run: string, events: readonly UsageTimelineEvent[]): boolean {
    if (events.length === 0) return false;
    const countRow = this.db.prepare("SELECT COUNT(*) AS count FROM run_events WHERE run = ?").get(run);
    let count = countRow === undefined ? 0 : integer(countRow as Row, "count");
    const existsStatement = this.db.prepare("SELECT 1 AS present FROM run_events WHERE run = ? AND n = ?");
    const insertStatement = this.db.prepare(
      "INSERT INTO run_events (run, n, t, kind, event_json) VALUES (?, ?, ?, ?, ?)",
    );
    let dropped = false;
    for (const event of events) {
      if (existsStatement.get(run, event.n) !== undefined) continue;
      if (count >= MAX_TIMELINE_EVENTS_PER_RUN) {
        dropped = true;
        continue;
      }
      const result = insertStatement.run(run, event.n, event.t, event.kind, JSON.stringify(event));
      if (Number(result.changes) > 0) count += 1;
    }
    return dropped;
  }

  /** Keeps only the hash of a run code, so that its later parts are refused until KEEP_DAYS passed. */
  private tombstone(run: string, day: string): void {
    this.db
      .prepare(
        `INSERT INTO deleted_runs (run_hash, deleted_day) VALUES (?, ?)
         ON CONFLICT(run_hash) DO UPDATE SET deleted_day = excluded.deleted_day`,
      )
      .run(hashRunCode(run), day);
  }

  deleteRun(run: string, nowMs = this.now()): void {
    const day = dayOf(nowMs);
    this.transaction(() => {
      if (/^[0-9a-f]{32}$/.test(run)) this.tombstone(run, day);
      this.db.prepare("DELETE FROM run_events WHERE run = ?").run(run);
      this.db.prepare("DELETE FROM runs WHERE run = ?").run(run);
    });
  }

  /**
   * Deletes runs older than KEEP_DAYS. Each affected week is written to the frozen totals first.
   * Expired runs leave a tombstone like deleted ones, so a late part cannot count them again.
   */
  expire(nowMs = this.now()): void {
    const today = dayOf(nowMs);
    const cutoff = addDays(today, -this.keepDays);
    this.transaction(() => {
      const expiring = this.db.prepare("SELECT run, first_day FROM runs WHERE first_day < ?").all(cutoff);
      const weeks = new Set<string>();
      for (const raw of expiring) {
        const day = text(raw as Row, "first_day");
        if (day !== undefined) weeks.add(weekStartOfDay(day));
      }
      for (const week of [...weeks].toSorted()) {
        if (!this.isFrozenWeek(week)) this.freezeWeek(week);
      }
      for (const raw of expiring) {
        const run = text(raw as Row, "run");
        if (run !== undefined) this.tombstone(run, today);
      }
      this.db
        .prepare("DELETE FROM run_events WHERE run IN (SELECT run FROM runs WHERE first_day < ?)")
        .run(cutoff);
      this.db.prepare("DELETE FROM runs WHERE first_day < ?").run(cutoff);
      this.db.prepare("DELETE FROM deleted_runs WHERE deleted_day < ?").run(cutoff);
    });
  }

  private freezeWeek(weekStart: string): void {
    const weekEnd = addDays(weekStart, 7);
    const rows = this.db
      .prepare("SELECT * FROM runs WHERE first_day >= ? AND first_day < ?")
      .all(weekStart, weekEnd);
    const nowMs = this.now();
    const runs: StoredRun[] = [];
    for (const raw of rows) runs.push(this.runFromRow(raw as Row, nowMs));
    const totals = emptyTotals();
    summarizeRunsInto(totals, runs);

    this.db.prepare("INSERT OR IGNORE INTO frozen_weeks (week_start) VALUES (?)").run(weekStart);
    const insertDaily = this.db.prepare(
      `INSERT INTO frozen_daily (day, metric, key, value) VALUES (?, ?, ?, ?)
       ON CONFLICT(day, metric, key) DO UPDATE SET value = value + excluded.value`,
    );
    for (const [day, metrics] of totals.daily) {
      for (const [metric, value] of metrics) {
        insertDaily.run(day, metric, "", value);
      }
    }
    const insertWeekly = this.db.prepare(
      `INSERT INTO frozen_weekly (week_start, metric, key, value) VALUES (?, ?, ?, ?)
       ON CONFLICT(week_start, metric, key) DO UPDATE SET value = value + excluded.value`,
    );
    for (const [week, metrics] of totals.weekly) {
      for (const [metric, value] of metrics) {
        insertWeekly.run(week, metric, "", value);
      }
    }
    const insertTotal = this.db.prepare(
      `INSERT INTO frozen_totals (metric, key, value) VALUES (?, ?, ?)
       ON CONFLICT(metric, key) DO UPDATE SET value = value + excluded.value`,
    );
    for (const [metric, keys] of totals.metrics) {
      for (const [key, value] of keys) insertTotal.run(metric, key, value);
    }
    const insertFailure = this.db.prepare(
      `INSERT INTO frozen_failures (key_kind, key_value, code, value) VALUES (?, ?, ?, ?)
       ON CONFLICT(key_kind, key_value, code) DO UPDATE SET value = value + excluded.value`,
    );
    for (const [kind, keys] of totals.failures) {
      for (const [keyValue, codes] of keys) {
        for (const [code, value] of codes) insertFailure.run(kind, keyValue, code, value);
      }
    }
    const insertSetup = this.db.prepare(
      `INSERT INTO frozen_setup (os, step, value) VALUES (?, ?, ?)
       ON CONFLICT(os, step) DO UPDATE SET value = value + excluded.value`,
    );
    for (const [os, steps] of totals.setupByOs) {
      for (const [step, value] of steps) insertSetup.run(os, step, value);
    }
    const insertFeature = this.db.prepare(
      `INSERT INTO frozen_features (app_version, feature, result, value) VALUES (?, ?, ?, ?)
       ON CONFLICT(app_version, feature, result) DO UPDATE SET value = value + excluded.value`,
    );
    for (const [version, features] of totals.featuresByVersion) {
      for (const [feature, results] of features) {
        for (const [result, value] of results) insertFeature.run(version, feature, result, value);
      }
    }
  }

  private rowToStoredRun(row: Row, nowMs: number): StoredRun {
    const stateJson = strongText(row, "state_json");
    let parsedState: UsageState = {};
    try {
      const parsed = usageStateSchema.safeParse(JSON.parse(stateJson) as unknown);
      if (parsed.success) parsedState = parsed.data;
    } catch {
      parsedState = {};
    }
    const final = integer(row, "final") === 1;
    const lastReceivedAt = integer(row, "last_received_at");
    const status: RunStatus = final
      ? "ended"
      : nowMs - lastReceivedAt >= DAY_MS
        ? "ended-unclean"
        : "open";
    return {
      run: strongText(row, "run"),
      firstDay: strongText(row, "first_day"),
      lastDay: strongText(row, "last_day"),
      lastReceivedAt,
      latestPart: integer(row, "latest_part"),
      final,
      late: integer(row, "late") === 1,
      cutOff: integer(row, "cut_off") === 1,
      hasTimeline: integer(row, "has_timeline") === 1,
      eventCount: integer(row, "event_count"),
      state: parsedState,
      status,
    };
  }

  private runFromRow(row: Row, nowMs: number): StoredRun {
    const eventRow = this.db
      .prepare("SELECT COUNT(*) AS count FROM run_events WHERE run = ?")
      .get(strongText(row, "run"));
    const eventCount = eventRow === undefined ? 0 : integer(eventRow as Row, "count");
    return this.rowToStoredRun({ ...row, event_count: eventCount }, nowMs);
  }

  loadRuns(nowMs = this.now()): StoredRun[] {
    const rows = this.db.prepare("SELECT * FROM runs").all();
    const runs: StoredRun[] = [];
    for (const raw of rows) runs.push(this.runFromRow(raw as Row, nowMs));
    return runs.toSorted((a, b) => b.lastReceivedAt - a.lastReceivedAt || a.run.localeCompare(b.run));
  }

  getRun(run: string, nowMs = this.now()): StoredRun | undefined {
    const row = this.getRunRow(run);
    if (row === undefined) return undefined;
    return this.runFromRow(row, nowMs);
  }

  getEvents(run: string): StoredEvent[] {
    const rows = this.db
      .prepare("SELECT run, n, t, event_json FROM run_events WHERE run = ? ORDER BY n ASC")
      .all(run);
    const events: StoredEvent[] = [];
    for (const raw of rows) {
      const row = raw as Row;
      const json = text(row, "event_json");
      if (json === undefined) continue;
      try {
        const parsed = usageTimelineEventSchema.safeParse(JSON.parse(json) as unknown);
        if (!parsed.success) continue;
        events.push({
          run: strongText(row, "run"),
          n: integer(row, "n"),
          t: integer(row, "t"),
          event: parsed.data,
        });
      } catch {
        continue;
      }
    }
    return events;
  }

  frozenWeekSet(): Set<string> {
    const rows = this.db.prepare("SELECT week_start FROM frozen_weeks").all();
    const weeks = new Set<string>();
    for (const raw of rows) {
      const week = text(raw as Row, "week_start");
      if (week !== undefined) weeks.add(week);
    }
    return weeks;
  }

  private loadFrozenInto(totals: UsageTotals): void {
    const readMap = (sql: string, apply: (row: Row) => void): void => {
      for (const raw of this.db.prepare(sql).all()) apply(raw as Row);
    };
    readMap("SELECT day, metric, value FROM frozen_daily", (row) => {
      const day = text(row, "day");
      const metric = text(row, "metric");
      if (day !== undefined && metric !== undefined) addPeriod(totals.daily, day, metric, "", integer(row, "value"));
    });
    readMap("SELECT week_start, metric, value FROM frozen_weekly", (row) => {
      const week = text(row, "week_start");
      const metric = text(row, "metric");
      if (week !== undefined && metric !== undefined) {
        addPeriod(totals.weekly, week, metric, "", integer(row, "value"));
      }
    });
    readMap("SELECT metric, key, value FROM frozen_totals", (row) => {
      const metric = text(row, "metric");
      const key = text(row, "key");
      if (metric !== undefined && key !== undefined) addMetric(totals, metric, key, integer(row, "value"));
    });
    readMap("SELECT key_kind, key_value, code, value FROM frozen_failures", (row) => {
      const kind = text(row, "key_kind");
      const keyValue = text(row, "key_value");
      const code = text(row, "code");
      if (kind !== undefined && keyValue !== undefined && code !== undefined) {
        addFailure(totals, kind, keyValue, code, integer(row, "value"));
      }
    });
    readMap("SELECT os, step, value FROM frozen_setup", (row) => {
      const os = text(row, "os");
      const step = text(row, "step");
      if (os !== undefined && step !== undefined) {
        increment(nested(totals.setupByOs, os), step, integer(row, "value"));
      }
    });
    readMap("SELECT app_version, feature, result, value FROM frozen_features", (row) => {
      const version = text(row, "app_version");
      const feature = text(row, "feature");
      const result = text(row, "result");
      if (version !== undefined && feature !== undefined && result !== undefined) {
        increment(nested3(totals.featuresByVersion, version, feature), result, integer(row, "value"));
      }
    });
  }

  /** Combined totals: frozen weeks plus runs still stored in unfrozen weeks. */
  computeTotals(nowMs = this.now()): UsageTotals {
    const totals = emptyTotals();
    this.loadFrozenInto(totals);
    const frozen = this.frozenWeekSet();
    const live = this.loadRuns(nowMs).filter((run) => !frozen.has(weekStartOfDay(run.firstDay)));
    summarizeRunsInto(totals, live);
    return totals;
  }
}
