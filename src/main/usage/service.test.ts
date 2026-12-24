import { describe, expect, it } from "vitest";
import {
  ACTION_IDS,
  USAGE_CATEGORIES,
  parseUsageReport,
  type SendInterval,
  type UsageCategory,
  type UsageCategorySwitches,
  type UsageReport,
  type UsageSettings,
} from "../../shared/usage/index.js";
import type { Device } from "../../shared/devices.js";
import { UsageService, type UsageFiles, type UsageServiceDeps } from "./service.js";
import type { UsageFetch } from "./sender.js";
import { flush, memoryFile, recordingFetch, runCode, START_MS, type MemoryFile, type Post } from "./test-support.js";

const ENDPOINT = "http://127.0.0.1:9";
const MINUTE = 60_000;
const ACTION = ACTION_IDS[0] ?? "list_devices";
const SERIAL = "R58MX123SECRET";

function switchesOf(on: readonly UsageCategory[]): UsageCategorySwitches {
  return {
    basics: on.includes("basics"),
    phones: on.includes("phones"),
    problems: on.includes("problems"),
    features: on.includes("features"),
    agents: on.includes("agents"),
    timeline: on.includes("timeline"),
  };
}

function settingsOf(on: readonly UsageCategory[], interval: SendInterval = "5min"): UsageSettings {
  return { answered: true, categories: switchesOf(on), interval };
}

interface World {
  readonly files: UsageFiles & { readonly settings: MemoryFile; readonly pending: MemoryFile; readonly runCodes: MemoryFile; readonly dates: MemoryFile };
  readonly clock: { ms: number };
  readonly runs: { next: number };
  readonly posts: Post[];
  readonly adbReads: string[];
  readonly logs: string[];
}

function newWorld(settings?: UsageSettings): World {
  return {
    files: {
      settings: memoryFile(settings === undefined ? undefined : JSON.stringify(settings)),
      runCodes: memoryFile(),
      pending: memoryFile(),
      dates: memoryFile(),
    },
    clock: { ms: START_MS },
    runs: { next: 1 },
    posts: [],
    adbReads: [],
    logs: [],
  };
}

function serviceFor(
  world: World,
  options: {
    endpoint?: string | undefined;
    fetch?: UsageFetch;
    crashed?: boolean;
    sleep?: (ms: number) => Promise<void>;
    files?: Partial<UsageFiles>;
  } = {},
): UsageService {
  const fetch: UsageFetch = options.fetch ?? recordingFetch().fetch;
  const deps: UsageServiceDeps = {
    endpoint: "endpoint" in options ? options.endpoint : ENDPOINT,
    files: { ...world.files, ...options.files },
    fetch: async (url, init) => {
      world.posts.push({ url, method: init.method, headers: init.headers, body: init.body });
      return fetch(url, init);
    },
    now: () => world.clock.ms,
    randomRun: () => runCode(world.runs.next++),
    appStartedAt: START_MS,
    environment: () => ({ appVersion: "0.1.0-alpha.2", os: "windows-11", language: "en", installType: "dev" }),
    adbSourceLabel: () => "PATH",
    androidVersion: async (serial) => {
      world.adbReads.push(serial);
      return "14";
    },
    crashedLastTime: options.crashed ?? false,
    sleep: options.sleep ?? (() => new Promise<void>(() => undefined)),
    log: (message) => world.logs.push(message),
  };
  return new UsageService(deps);
}

/** Records the kinds of activity every category reads from. */
function activity(service: UsageService): void {
  const device: Device = { serial: SERIAL, state: "device", model: "Pixel 8 Pro" };
  service.noteDevices([device]);
  service.traceScreenEvent({ kind: "status", serial: SERIAL, display: "main", status: "starting" });
  service.traceScreenEvent({ kind: "frame", serial: SERIAL, display: "main", key: true, pts: 0, data: new Uint8Array(0) });
  service.traceCameraEvent({ serial: SERIAL, kind: "status", status: "error", message: "The camera was refused" });
  service.uiEvent({ kind: "page_opened", page: "device" });
  service.uiEvent({ kind: "button", control: "pause-all" });
  service.hubEvent({ kind: "agent-connected", clientName: "claude-code" });
  service.hubEvent({ kind: "action", actor: "agent", tool: ACTION, ok: false });
  service.hubEvent({ kind: "permission", answer: "allowed", capability: "control" });
  service.hubEvent({ kind: "pause", paused: true });
  service.macroRun(true);
  service.filesCopied(false);
  service.updateResult("up-to-date");
}

function parsed(body: string | undefined): UsageReport {
  const result = parseUsageReport(JSON.parse(body ?? "null") as unknown);
  if (!result.ok) throw new Error(result.error);
  return result.report;
}

function postAt(world: World, index: number): Post {
  const post = world.posts[index];
  if (post === undefined) throw new Error(`no request ${index}`);
  return post;
}

function groups(report: UsageReport): string[] {
  return Object.keys(report)
    .filter((key) => !["format", "run", "part", "final", "late"].includes(key))
    .sort();
}

describe("usage service: nothing before an answer", () => {
  it("records, writes and sends nothing", async () => {
    const world = newWorld();
    const service = serviceFor(world);
    await service.start();
    activity(service);
    await flush();
    await service.tick();
    await service.quit();
    expect(world.posts).toEqual([]);
    expect(world.adbReads).toEqual([]);
    expect(service.preview()).toBe("Nothing is sent.");
    for (const file of [world.files.settings, world.files.pending, world.files.runCodes, world.files.dates]) {
      expect(file.writes).toEqual([]);
    }
  });

  it("does nothing at all without an endpoint, even when answered", async () => {
    const world = newWorld(settingsOf(USAGE_CATEGORIES.slice()));
    const service = serviceFor(world, { endpoint: undefined });
    await service.start();
    service.setSettings(settingsOf(USAGE_CATEGORIES.slice()));
    activity(service);
    await flush();
    await service.tick();
    await service.quit();
    expect(service.state().available).toBe(false);
    expect(world.posts).toEqual([]);
    expect(world.adbReads).toEqual([]);
    expect(world.files.settings.writes).toEqual([]);
    expect(world.files.runCodes.writes).toEqual([]);
  });

  it("with everything off, saves only the answer", async () => {
    const world = newWorld();
    const service = serviceFor(world);
    await service.start();
    service.setSettings(settingsOf([]));
    activity(service);
    await flush();
    await service.tick();
    await service.quit();
    expect(world.files.settings.writes).toHaveLength(1);
    expect(world.posts).toEqual([]);
    expect(world.adbReads).toEqual([]);
    expect(world.files.runCodes.writes).toEqual([]);
    expect(world.files.pending.writes).toEqual([]);
    expect(world.files.dates.writes).toEqual([]);
    expect(service.preview()).toBe("Nothing is sent.");
  });
});

describe("usage service: what is sent", () => {
  for (const category of USAGE_CATEGORIES) {
    it(`sends only ${category} when it is the only switch on, as a valid report`, async () => {
      const world = newWorld(settingsOf([category]));
      const service = serviceFor(world);
      await service.start();
      activity(service);
      await flush();
      await service.tick();
      expect(world.posts).toHaveLength(1);
      expect(groups(parsed(postAt(world, 0).body))).toEqual([category]);
    });
  }

  it("sends every group when everything is on, and the device headers are only content-type", async () => {
    const world = newWorld(settingsOf(USAGE_CATEGORIES.slice()));
    const service = serviceFor(world);
    await service.start();
    activity(service);
    await flush();
    await service.tick();
    const post = postAt(world, 0);
    expect(groups(parsed(post.body))).toEqual(["agents", "basics", "features", "phones", "problems", "timeline"]);
    expect(post.url).toBe(`${ENDPOINT}/v1/report`);
    expect(post.method).toBe("POST");
    expect(post.headers).toEqual({ "content-type": "application/json" });
  });

  it("removes a category switched off mid-run from the pending file at once", async () => {
    const world = newWorld(settingsOf(["basics", "timeline"]));
    const service = serviceFor(world, { fetch: recordingFetch(() => 503).fetch });
    await service.start();
    service.uiEvent({ kind: "page_opened", page: "canvas" });
    await service.tick();
    expect(world.files.pending.current ?? "").toContain('"timeline"');
    service.setSettings(settingsOf(["basics"]));
    expect(world.files.pending.current ?? "").not.toContain('"timeline"');
    expect(world.files.pending.current ?? "").toContain('"basics"');
  });
});

describe("usage service: parts, retries and drops", () => {
  it("keeps the events when the answer is a retry, and sends them again", async () => {
    const world = newWorld(settingsOf(["timeline"]));
    const service = serviceFor(world, { fetch: recordingFetch((index) => (index === 0 ? 503 : 200)).fetch });
    await service.start();
    service.uiEvent({ kind: "page_opened", page: "device" });
    service.uiEvent({ kind: "page_opened", page: "canvas" });
    await service.tick();
    world.clock.ms += 5 * MINUTE;
    await service.tick();
    const second = parsed(postAt(world, 1).body);
    expect(second.part).toBe(1);
    expect(second.timeline?.map((event) => event.n)).toEqual([0, 1]);
    world.clock.ms += 5 * MINUTE;
    await service.tick();
    const third = parsed(postAt(world, 2).body);
    expect(third.part).toBe(2);
    expect(third.timeline).toEqual([]);
  });

  it("drops the part on a 4xx answer, except 429 which is retried", async () => {
    const dropped = newWorld(settingsOf(["timeline"]));
    const dropService = serviceFor(dropped, { fetch: recordingFetch((index) => (index === 0 ? 400 : 200)).fetch });
    await dropService.start();
    dropService.uiEvent({ kind: "page_opened", page: "device" });
    await dropService.tick();
    dropped.clock.ms += 5 * MINUTE;
    await dropService.tick();
    expect(parsed(postAt(dropped, 1).body).part).toBe(1);
    expect(parsed(postAt(dropped, 1).body).timeline).toEqual([]);

    const limited = newWorld(settingsOf(["timeline"]));
    const limitedService = serviceFor(limited, { fetch: recordingFetch((index) => (index === 0 ? 429 : 200)).fetch });
    await limitedService.start();
    limitedService.uiEvent({ kind: "page_opened", page: "device" });
    await limitedService.tick();
    limited.clock.ms += 5 * MINUTE;
    await limitedService.tick();
    expect(parsed(postAt(limited, 1).body).part).toBe(1);
    expect(parsed(postAt(limited, 1).body).timeline).toHaveLength(1);
  });

  it("keeps the first-ever parts of a run at zero, then counts up", async () => {
    const world = newWorld(settingsOf(["basics"]));
    const service = serviceFor(world);
    await service.start();
    for (let index = 0; index < 3; index += 1) {
      await service.tick();
      world.clock.ms += 5 * MINUTE;
    }
    expect(world.posts.map((post) => parsed(post.body).part)).toEqual([0, 1, 2]);
  });
});

describe("usage service: timing", () => {
  it("does not start a second round while one is still waiting for the server", async () => {
    const world = newWorld(settingsOf(["basics"]));
    const service = serviceFor(world, { fetch: () => new Promise(() => undefined) });
    await service.start();
    void service.tick();
    world.clock.ms += 10 * MINUTE;
    await service.tick();
    expect(world.posts).toHaveLength(1);
  });

  it("sends every 5 minutes by default", async () => {
    const world = newWorld(settingsOf(["basics"]));
    const service = serviceFor(world);
    await service.start();
    await service.tick();
    world.clock.ms += 4 * MINUTE;
    await service.tick();
    expect(world.posts).toHaveLength(1);
    world.clock.ms += MINUTE;
    await service.tick();
    expect(world.posts).toHaveLength(2);
  });

  it("sends once an hour when chosen", async () => {
    const world = newWorld(settingsOf(["basics"], "hourly"));
    const service = serviceFor(world);
    await service.start();
    await service.tick();
    world.clock.ms += 5 * MINUTE;
    await service.tick();
    expect(world.posts).toHaveLength(1);
    world.clock.ms += 55 * MINUTE;
    await service.tick();
    expect(world.posts).toHaveLength(2);
  });

  it("sends only on a clean quit when set to on-close", async () => {
    const world = newWorld(settingsOf(["basics"], "on-close"));
    const service = serviceFor(world);
    await service.start();
    world.clock.ms += 60 * MINUTE;
    await service.tick();
    expect(world.posts).toEqual([]);
    await service.quit();
    expect(world.posts).toHaveLength(1);
    expect(parsed(postAt(world, 0).body)).toMatchObject({ final: true, late: false });
  });

  it("opens a new run code when a run is open longer than 24 hours", async () => {
    const world = newWorld(settingsOf(["features"]));
    const service = serviceFor(world);
    await service.start();
    service.macroRun(true);
    world.clock.ms += 25 * 60 * MINUTE;
    await service.tick();
    expect(parsed(postAt(world, 0).body)).toMatchObject({ run: runCode(1), final: true, features: { totals: { macros_run: 1 } } });
    expect(parsed(postAt(world, 1).body)).toMatchObject({ run: runCode(2), part: 0, features: { totals: { macros_run: 0 } } });
  });
});

describe("usage service: quit and crashes", () => {
  it("sends every event of a long run on close, in several parts", async () => {
    const world = newWorld(settingsOf(["timeline"], "on-close"));
    const service = serviceFor(world);
    await service.start();
    for (let index = 0; index < 4500; index += 1) service.hubEvent({ kind: "pause", paused: index % 2 === 0 });
    await service.quit();
    const reports = world.posts.map((post) => parsed(post.body));
    expect(reports.map((report) => [report.part, report.final, report.timeline?.length])).toEqual([[0, false, 2000], [1, false, 2000], [2, true, 501]]);
    expect(world.files.pending.current).toBeUndefined();
  });

  it("keeps the last report without sending when an update waits to install", async () => {
    const world = newWorld(settingsOf(["basics"]));
    const service = serviceFor(world);
    await service.start();
    await service.quit(false);
    expect(world.posts).toHaveLength(0);
    expect(world.files.pending.current).toContain(runCode(1));
  });

  it("quit gives up after two seconds and keeps the final part for the next start", async () => {
    const world = newWorld(settingsOf(["basics"]));
    const never: UsageFetch = () => new Promise(() => undefined);
    const service = serviceFor(world, { fetch: never, sleep: async () => undefined });
    await service.start();
    await service.quit();
    const kept = world.files.pending.current;
    expect(kept).toBeDefined();
    const reports = JSON.parse(kept ?? "[]") as unknown[];
    expect(parsed(JSON.stringify(reports[0]))).toMatchObject({ final: true });
    expect(reports[0]).toMatchObject({ final: true, late: true });
  });

  it("a crash leaves its last state behind, and the next start sends it late", async () => {
    const world = newWorld(settingsOf(["timeline", "basics"]));
    const first = serviceFor(world, { fetch: recordingFetch(() => 503).fetch });
    await first.start();
    first.uiEvent({ kind: "page_opened", page: "device" });
    await first.tick();

    const second = serviceFor(world, { crashed: true });
    await second.start();
    expect(world.posts).toHaveLength(2);
    expect(parsed(postAt(world, 1).body)).toMatchObject({ run: runCode(1), late: true, final: false });
    expect(parsed(postAt(world, 1).body).timeline).toHaveLength(1);

    world.clock.ms += 5 * MINUTE;
    await second.tick();
    expect(parsed(postAt(world, 2).body)).toMatchObject({ run: runCode(2), part: 0 });
    expect(parsed(postAt(world, 2).body).basics?.last_run_crashed).toBe(true);
  });

  it("a late report is not sent again once it was answered", async () => {
    const world = newWorld(settingsOf(["basics"]));
    const first = serviceFor(world, { fetch: recordingFetch(() => 503).fetch });
    await first.start();
    await first.tick();
    const second = serviceFor(world);
    await second.start();
    expect(world.posts).toHaveLength(2);
    expect(world.files.pending.current).toBeUndefined();
  });
});

describe("usage service: deleting shared runs", () => {
  it("deletes every run it knows, starts a new run code and drops pending reports", async () => {
    const world = newWorld(settingsOf(["basics"]));
    const service = serviceFor(world);
    await service.start();
    expect(service.state().sharedRuns).toBe(0);
    await service.tick();
    service.setSettings(settingsOf([]));
    service.setSettings(settingsOf(["basics", "features"]));
    service.macroRun(true);
    world.clock.ms += 5 * MINUTE;
    await service.tick();
    expect(service.state().sharedRuns).toBe(2);
    const result = await service.deleteShared();
    expect(result).toEqual({ ok: true, deleted: 2 });
    const deletes = world.posts.filter((post) => post.method === "DELETE").map((post) => post.url);
    expect(deletes).toEqual([`${ENDPOINT}/v1/runs/${runCode(1)}`, `${ENDPOINT}/v1/runs/${runCode(2)}`]);
    expect(world.posts.filter((post) => post.method === "DELETE").every((post) => post.headers["content-type"] === undefined)).toBe(true);
    expect(world.files.pending.current).toBeUndefined();
    world.clock.ms += 5 * MINUTE;
    await service.tick();
    const after = parsed(world.posts[world.posts.length - 1]?.body);
    expect(after).toMatchObject({ run: runCode(3), part: 0, features: { totals: { macros_run: 0 } } });
  });

  it("keeps the codes when a delete fails, and says so", async () => {
    const world = newWorld(settingsOf(["basics"]));
    const service = serviceFor(world, {
      fetch: async (_url, init) => ({ status: init.method === "DELETE" ? 500 : 200 }),
    });
    await service.start();
    await service.tick();
    const result = await service.deleteShared();
    expect(result.ok).toBe(false);
    expect(service.state().sharedRuns).toBe(1);
  });

  it("works while sharing is off, because the run codes stay", async () => {
    const world = newWorld(settingsOf(["basics"]));
    const service = serviceFor(world);
    await service.start();
    await service.tick();
    service.setSettings(settingsOf([]));
    expect(await service.deleteShared()).toEqual({ ok: true, deleted: 1 });
    expect(world.posts.map((post) => post.method)).toEqual(["POST", "DELETE"]);
  });
});

describe("usage service: a failing file never disturbs the app", () => {
  it("logs one line and carries on when a file cannot be written", async () => {
    const world = newWorld(settingsOf(["basics"]));
    const broken = {
      read: () => undefined,
      write: () => {
        throw new Error("disk full at C:\\Users\\Anna");
      },
      remove: () => undefined,
    };
    const service = serviceFor(world, { files: { runCodes: broken } });
    await expect(service.start()).resolves.toBeUndefined();
    await expect(service.tick()).resolves.toBeUndefined();
    expect(world.logs.every((line) => !line.includes("Anna"))).toBe(true);
    expect(world.logs.length).toBeGreaterThan(0);
  });
});

describe("usage service: a phone without an Android version", () => {
  it("is left out of the report until its version is known", async () => {
    const world = newWorld(settingsOf(["phones"]));
    const service = serviceFor(world);
    await service.start();
    service.noteDevices([{ serial: SERIAL, state: "device", model: "Pixel 8" }]);
    await flush();
    await service.tick();
    expect(parsed(postAt(world, 0).body).phones).toEqual([
      expect.objectContaining({ phone: 1, model: "Pixel 8", android: "14" }),
    ]);
    expect(world.adbReads).toEqual([SERIAL]);
  });
});
