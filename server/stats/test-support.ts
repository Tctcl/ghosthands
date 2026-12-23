import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  UsageAgents,
  UsageBasics,
  UsageFeatures,
  UsagePhone,
  UsageProblems,
  UsageReport,
  UsageTimelineEvent,
} from "../../src/shared/usage/index.js";
import type { StatsConfig } from "./config.js";
import { hashPassword } from "./password.js";
import { startStatsServer, type RunningStatsServer, type StatsLimits } from "./server.js";
import type { StatsStore } from "./store.js";

/** Test-only helpers: sample reports that pass parseUsageReport, and a server on port 0. */

export const TEST_PASSWORD = "correct horse battery";
/** 2026-12-23 12:00 UTC. Tests pass their own clock, so nothing waits for real time. */
export const TEST_NOW = Date.UTC(2026, 11, 23, 12, 0, 0);
export const DAY_MS = 24 * 60 * 60 * 1000;

export function runCode(index: number): string {
  return index.toString(16).padStart(32, "0");
}

export const sampleBasics: UsageBasics = {
  app_version: "0.1.0-alpha.2",
  os: "windows-11",
  language: "en",
  install_type: "installer",
  first_open_today: true,
  first_open_week: false,
  first_open_month: false,
  time_since_install: "first-week",
  run_length: "5-15m",
  phones_at_once: "1",
  last_run_crashed: false,
};

export function phone(number: number, model = "Pixel 8", android = "14"): UsagePhone {
  return {
    phone: number,
    model,
    android,
    connection: "usb",
    capabilities: {
      screen: { status: "worked" },
      files: { status: "not-tried" },
      camera: { status: "not-tried" },
      "dual-camera": { status: "not-tried" },
      "extra-screen": { status: "not-tried" },
      sound: { status: "worked" },
    },
  };
}

export function failingPhone(number: number, model: string, android = "13"): UsagePhone {
  const base = phone(number, model, android);
  return {
    ...base,
    capabilities: {
      ...base.capabilities,
      screen: { status: "failed", failure: "no-picture" },
    },
  };
}

export const sampleProblems: UsageProblems = {
  failures: [{ code: "no-picture", area: "screen", count: "1" }],
  setup: {
    last_step: "done",
    first_phone_connected: true,
    time_taken: "1-5m",
    adb_source: "system-path",
  },
  update_result: "up-to-date",
};

export const sampleFeatures: UsageFeatures = {
  items: [
    { feature: "camera", opened: true, worked: true, failed: false },
    { feature: "agents", opened: true, worked: true, failed: false },
  ],
  time_to_first_picture: "5-15s",
  reconnects: "0",
  totals: { screen_minutes: 12, people_taps: 40, agent_taps: 200, macros_run: 1, files_copied: 0 },
};

export const sampleAgents: UsageAgents = {
  programs: ["claude-code"],
  actions: [{ action: "wait_for_element", worked: "6-20", failed: "0" }],
  permissions: { allowed: 3, denied: 0, unanswered: 0 },
};

/** Timeline events with n and t counting up from the given start. */
export function timelineEvents(count: number, firstN: number, firstT = 0): UsageTimelineEvent[] {
  const events: UsageTimelineEvent[] = [];
  for (let index = 0; index < count; index += 1) {
    const n = firstN + index;
    const t = firstT + index;
    events.push(
      index % 2 === 0
        ? { kind: "button", control: "screen-start", n, t }
        : { kind: "page_opened", page: "device", n, t },
    );
  }
  return events;
}

export interface ReportOptions {
  readonly final?: boolean;
  readonly late?: boolean;
  readonly timeline?: readonly UsageTimelineEvent[];
  readonly phones?: readonly UsagePhone[];
  readonly basics?: UsageBasics;
}

/** A valid report for one part of a run. Every state category is present so each part is complete. */
export function report(run: string, part: number, options: ReportOptions = {}): UsageReport {
  const base: UsageReport = {
    format: 1,
    run,
    part,
    final: options.final ?? false,
    late: options.late ?? false,
    basics: options.basics ?? sampleBasics,
    phones: [...(options.phones ?? [phone(1)])],
    problems: sampleProblems,
    features: sampleFeatures,
    agents: sampleAgents,
  };
  return options.timeline === undefined ? base : { ...base, timeline: [...options.timeline] };
}

export interface HarnessOptions {
  readonly passwordHash?: string;
  readonly limits?: StatsLimits;
  readonly host?: string;
  readonly demo?: boolean;
  readonly keepDays?: number;
  readonly trustProxy?: boolean;
  readonly maxBytes?: number;
  readonly clock?: { now: number };
}

export interface Harness {
  readonly baseUrl: string;
  readonly port: number;
  readonly dataDir: string;
  readonly dbPath: string;
  readonly clock: { now: number };
  readonly running: RunningStatsServer;
  readonly store: StatsStore;
  close(): Promise<void>;
}

let passwordHashCache: string | undefined;

/** A scrypt hash of TEST_PASSWORD with the smallest allowed cost, so tests stay fast. */
export async function testPasswordHash(): Promise<string> {
  passwordHashCache ??= await hashPassword(TEST_PASSWORD, { N: 1024 });
  return passwordHashCache;
}

export async function startHarness(options: HarnessOptions = {}): Promise<Harness> {
  const dataDir = mkdtempSync(join(tmpdir(), "gh-stats-test-"));
  const clock = options.clock ?? { now: TEST_NOW };
  const config: StatsConfig = {
    port: 0,
    host: options.host ?? "127.0.0.1",
    dataDir,
    keepDays: options.keepDays ?? 90,
    trustProxy: options.trustProxy ?? false,
    ...(options.passwordHash === undefined ? {} : { passwordHash: options.passwordHash }),
  };
  const running = await startStatsServer({
    config,
    now: () => clock.now,
    expiryIntervalMs: 10 * DAY_MS,
    ...(options.maxBytes === undefined ? {} : { maxBytes: options.maxBytes }),
    ...(options.limits === undefined ? {} : { limits: options.limits }),
    ...(options.demo === undefined ? {} : { demo: options.demo }),
  });
  // Always talk to the loopback address, even when the server listens on all addresses.
  const baseUrl = `http://127.0.0.1:${running.port}`;
  return {
    baseUrl,
    port: running.port,
    dataDir,
    dbPath: join(dataDir, "stats.sqlite"),
    clock,
    running,
    store: running.store,
    async close() {
      await running.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export function sendReport(harness: Harness, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(`${harness.baseUrl}/v1/report`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
    redirect: "manual",
  });
}

export function deleteRunRequest(harness: Harness, run: string): Promise<Response> {
  return fetch(`${harness.baseUrl}/v1/runs/${run}`, { method: "DELETE", redirect: "manual" });
}

function cookieFrom(setCookie: readonly string[], name: string): string | undefined {
  for (const line of setCookie) {
    const match = new RegExp(`^${name}=([^;]*)`).exec(line);
    if (match?.[1] !== undefined) return match[1];
  }
  return undefined;
}

/** Signs in and returns the Cookie header value for later requests. */
export async function signIn(
  harness: Harness,
  password = TEST_PASSWORD,
): Promise<{ cookie: string; status: number; setCookie: readonly string[] }> {
  const form = await fetch(`${harness.baseUrl}/login`, { redirect: "manual" });
  const csrfCookie = cookieFrom(form.headers.getSetCookie(), "gh_csrf") ?? "";
  const token = /name="csrf" value="([^"]+)"/.exec(await form.text())?.[1] ?? "";
  const response = await fetch(`${harness.baseUrl}/login`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      cookie: `gh_csrf=${csrfCookie}`,
    },
    body: new URLSearchParams({ csrf: token, password }).toString(),
    redirect: "manual",
  });
  const setCookie = response.headers.getSetCookie();
  const session = cookieFrom(setCookie, "gh_session");
  return { cookie: session === undefined ? "" : `gh_session=${session}`, status: response.status, setCookie };
}

export function getPage(harness: Harness, path: string, cookie = ""): Promise<Response> {
  return fetch(`${harness.baseUrl}${path}`, { headers: cookie === "" ? {} : { cookie }, redirect: "manual" });
}
