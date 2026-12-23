import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { makeDemoDeliveries } from "./demo-data.js";
import { SaltedRateLimiter } from "./rate-limit.js";
import {
  deleteRunRequest,
  failingPhone,
  getPage,
  type Harness,
  phone,
  report,
  runCode,
  sampleBasics,
  sendReport,
  signIn,
  startHarness,
  TEST_NOW,
  TEST_PASSWORD,
  testPasswordHash,
  timelineEvents,
  type HarnessOptions,
} from "./test-support.js";

const open: Harness[] = [];
let passwordHash = "";

beforeAll(async () => {
  passwordHash = await testPasswordHash();
});

afterEach(async () => {
  for (const harness of open.splice(0)) await harness.close();
});

async function openHarness(options: HarnessOptions = {}): Promise<Harness> {
  const started = await startHarness({ passwordHash, ...options });
  open.push(started);
  return started;
}

const PAGES = [
  "/",
  "/setup",
  "/phones",
  "/phones?model=Pixel%208",
  "/problems",
  "/features",
  "/runs",
  "/runs?crashed=1&timeline=1",
  "/runs?version=0.1.0-alpha.2&os=windows-11&phone=Pixel%208&problem=no-picture",
];

describe("reports over HTTP", () => {
  it("accepts a valid report with 204 and stores it", async () => {
    const h = await openHarness();
    const run = runCode(1);
    const response = await sendReport(h, report(run, 0, { timeline: timelineEvents(3, 0) }));
    expect(response.status).toBe(204);
    expect(h.store.getRun(run, TEST_NOW)?.eventCount).toBe(3);
  });

  it("refuses unknown fields, free text and invalid values, and stores nothing", async () => {
    const h = await openHarness();
    const run = runCode(2);
    const refused = [
      { ...report(run, 0), name: "Tim" },
      { ...report(run, 0), phones: [{ ...phone(1), model: "My phone <b>" }] },
      { ...report(run, 0), basics: { ...sampleBasics, app_version: "hello" } },
      { ...report(run, 0), phones: [{ ...phone(1), serial: "R58M123ABC" }] },
      { ...report(run, 0), timeline: [{ kind: "button", control: "screen-start", n: 0, t: 0, text: "typed" }] },
      { ...report(run, 0), timeline: [{ kind: "button", control: "not-a-control", n: 0, t: 0 }] },
    ];
    for (const body of refused) {
      expect((await sendReport(h, body)).status).toBe(400);
    }
    expect(h.store.loadRuns(TEST_NOW)).toHaveLength(0);
  });

  it("refuses a failed capability without a failure code and a phone number used twice", async () => {
    const h = await openHarness();
    const brokenCapability = failingPhone(1, "Pixel 8");
    const broken = {
      ...brokenCapability,
      capabilities: { ...brokenCapability.capabilities, screen: { status: "failed" } },
    };
    expect((await sendReport(h, { ...report(runCode(3), 0), phones: [broken] })).status).toBe(400);
    expect((await sendReport(h, report(runCode(4), 0, { phones: [phone(1), phone(1)] }))).status).toBe(400);
  });

  it("refuses bodies over 256 KB", async () => {
    const h = await openHarness();
    const body = { format: 1, run: runCode(5), part: 0, final: false, late: false, padding: "x".repeat(300 * 1024) };
    expect((await sendReport(h, body)).status).toBe(413);
  });

  it("refuses more than 2000 timeline events in one part", async () => {
    const h = await openHarness();
    expect((await sendReport(h, report(runCode(6), 0, { timeline: timelineEvents(2001, 0) }))).status).toBe(400);
  });

  it("refuses other content types and broken JSON", async () => {
    const h = await openHarness();
    const body = JSON.stringify(report(runCode(7), 0));
    expect((await sendReport(h, body, { "content-type": "text/plain" })).status).toBe(415);
    expect((await sendReport(h, "{not json")).status).toBe(400);
  });

  it("counts a repeated part once", async () => {
    const h = await openHarness();
    const run = runCode(8);
    const same = report(run, 0, { timeline: timelineEvents(4, 0) });
    expect((await sendReport(h, same)).status).toBe(204);
    expect((await sendReport(h, same)).status).toBe(204);
    expect(h.store.loadRuns(TEST_NOW)).toHaveLength(1);
    expect(h.store.getEvents(run)).toHaveLength(4);
  });

  it("answers the same way for a run that was deleted", async () => {
    const h = await openHarness();
    const run = runCode(9);
    await sendReport(h, report(run, 0));
    await deleteRunRequest(h, run);
    expect((await sendReport(h, report(run, 1))).status).toBe(204);
    expect(h.store.getRun(run, TEST_NOW)).toBeUndefined();
  });

  it("limits the number of reports per address", async () => {
    const h = await openHarness({ limits: { report: 2 } });
    expect((await sendReport(h, report(runCode(10), 0))).status).toBe(204);
    expect((await sendReport(h, report(runCode(11), 0))).status).toBe(204);
    const limited = await sendReport(h, report(runCode(12), 0));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).not.toBeNull();
  });
});

describe("abuse", () => {
  it("counts the address the proxy saw, not the one a client claims", async () => {
    const harness = await startHarness({ trustProxy: true, limits: { report: 2 } });
    try {
      const statuses: number[] = [];
      for (let index = 0; index < 3; index += 1) {
        const claimed = `10.0.0.${index}, 203.0.113.7`;
        statuses.push((await sendReport(harness, report("a".repeat(32), index), { "x-forwarded-for": claimed })).status);
      }
      expect(statuses).toEqual([204, 204, 429]);
    } finally {
      await harness.close();
    }
  });

  it("limits deletes like reports", async () => {
    const harness = await startHarness({ limits: { report: 1 } });
    try {
      expect((await deleteRunRequest(harness, "a".repeat(32))).status).toBe(204);
      expect((await deleteRunRequest(harness, "b".repeat(32))).status).toBe(429);
    } finally {
      await harness.close();
    }
  });

  it("turns reports away when the database is full, and still deletes", async () => {
    const harness = await startHarness({ maxBytes: 1 });
    try {
      expect((await sendReport(harness, report("a".repeat(32), 0))).status).toBe(503);
      expect((await deleteRunRequest(harness, "a".repeat(32))).status).toBe(204);
    } finally {
      await harness.close();
    }
  });
});

describe("deleting runs", () => {
  it("answers 204 for unknown and known runs, and later parts do not bring the run back", async () => {
    const h = await openHarness();
    const run = runCode(20);
    await sendReport(h, report(run, 0, { final: true }));
    expect((await deleteRunRequest(h, runCode(99))).status).toBe(204);
    expect((await deleteRunRequest(h, run)).status).toBe(204);
    expect(h.store.getRun(run, TEST_NOW)).toBeUndefined();
    expect((await sendReport(h, report(run, 1, { final: true }))).status).toBe(204);
    expect(h.store.getRun(run, TEST_NOW)).toBeUndefined();
  });
});

describe("public totals", () => {
  it("answers rounded totals to any origin, with nothing about a single run", async () => {
    const h = await openHarness();
    for (let index = 0; index < 30; index += 1) await sendReport(h, report(runCode(300 + index), 0));
    h.clock.now += 61 * 60 * 1000;
    const response = await getPage(h, "/v1/public");
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    const text = await response.text();
    const body = JSON.parse(text) as Record<string, unknown>;
    expect(Object.keys(body).toSorted()).toEqual(
      [
        "active_this_week",
        "agent_taps",
        "files_copied",
        "macros_run",
        "other_phones",
        "people_taps",
        "phones_working",
        "runs_total",
        "screen_minutes",
      ].toSorted(),
    );
    expect(body["runs_total"]).toBe(30);
    expect(text).not.toMatch(/[0-9a-f]{32}/);
    expect((await getPage(h, "/health")).headers.get("access-control-allow-origin")).toBeNull();
  });

  it("keeps the answer for an hour", async () => {
    const h = await openHarness();
    const first = await (await getPage(h, "/v1/public")).text();
    for (let index = 0; index < 30; index += 1) await sendReport(h, report(runCode(400 + index), 0));
    h.clock.now += 59 * 60 * 1000;
    expect(await (await getPage(h, "/v1/public")).text()).toBe(first);
    h.clock.now += 2 * 60 * 1000;
    expect(await (await getPage(h, "/v1/public")).text()).not.toBe(first);
  });
});

describe("addresses and the database", () => {
  it("never stores a client address, in the database or in any response", async () => {
    const h = await openHarness({ host: "0.0.0.0", passwordHash });
    const run = runCode(500);
    await sendReport(h, report(run, 0, { final: true, timeline: timelineEvents(20, 0) }));
    const signed = await signIn(h);
    const responses: string[] = [];
    for (const path of PAGES) {
      const response = await getPage(h, path, signed.cookie);
      responses.push(JSON.stringify([...response.headers.entries()]), await response.text());
    }
    responses.push(await (await getPage(h, "/v1/public")).text());
    const files = readdirSync(h.dataDir).filter((name) => name.startsWith("stats"));
    expect(files).toContain("stats.sqlite");
    // The newest rows may still sit in the write-ahead log, so every file is read.
    const stored = files.map((file) => readFileSync(join(h.dataDir, file)).toString("latin1")).join("\n");
    expect(stored).toContain(run);
    expect(stored).not.toContain("127.0.0.1");
    expect(stored).not.toContain("::ffff");
    for (const text of responses) {
      expect(text).not.toContain("127.0.0.1");
      expect(text).not.toContain("::ffff");
    }
  });
});

describe("dashboard sign-in", () => {
  it("asks for a sign-in before any dashboard page", async () => {
    const h = await openHarness();
    for (const path of ["/", "/runs", "/phones"]) {
      const response = await getPage(h, path);
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe("/login");
    }
  });

  it("refuses to serve the dashboard when no password hash is set, and still takes reports", async () => {
    const h = await startHarness({});
    open.push(h);
    expect((await getPage(h, "/")).status).toBe(503);
    expect((await getPage(h, "/login")).status).toBe(503);
    expect((await sendReport(h, report(runCode(600), 0))).status).toBe(204);
  });

  it("signs in with the right password, with a session cookie that is HttpOnly and SameSite=Strict", async () => {
    const h = await openHarness();
    const result = await signIn(h, TEST_PASSWORD);
    expect(result.status).toBe(303);
    const session = result.setCookie.find((line) => line.startsWith("gh_session="));
    expect(session).toContain("HttpOnly");
    expect(session).toContain("SameSite=Strict");
    expect(session).not.toContain("Secure");
    expect((await getPage(h, "/", result.cookie)).status).toBe(200);
  });

  it("adds Secure to the cookies when the server is not on localhost", async () => {
    const h = await openHarness({ host: "0.0.0.0" });
    const result = await signIn(h, TEST_PASSWORD);
    expect(result.setCookie.find((line) => line.startsWith("gh_session="))).toContain("; Secure");
  });

  it("refuses a wrong password, and limits the attempts", async () => {
    const h = await openHarness({ limits: { login: 3 } });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect((await signIn(h, "wrong password")).status).toBe(401);
    }
    expect((await signIn(h, "wrong password")).status).toBe(429);
    expect((await signIn(h, TEST_PASSWORD)).status).toBe(429);
  });

  it("refuses a sign-in form whose token does not match the cookie", async () => {
    const h = await openHarness();
    const form = await getPage(h, "/login");
    const csrf = /gh_csrf=([^;]+)/.exec(form.headers.getSetCookie().join(";"))?.[1] ?? "";
    const response = await fetch(`${h.baseUrl}/login`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", cookie: `gh_csrf=${csrf}` },
      body: new URLSearchParams({ csrf: "not-the-token", password: TEST_PASSWORD }).toString(),
      redirect: "manual",
    });
    expect(response.status).toBe(403);
  });
});

describe("headers and routes", () => {
  it("sends the security headers and a strict content security policy on pages", async () => {
    const h = await openHarness();
    const response = await getPage(h, "/login");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("answers the health check", async () => {
    const h = await openHarness();
    const response = await getPage(h, "/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("answers unknown addresses with 404, and other methods with 405", async () => {
    const h = await openHarness();
    expect((await getPage(h, "/nothing-here")).status).toBe(404);
    expect((await fetch(`${h.baseUrl}/v1/public`, { method: "POST" })).status).toBe(405);
  });
});

describe("escaping", () => {
  it("escapes hostile query text on every page, and never echoes a bad run address", async () => {
    const h = await openHarness();
    const cookie = (await signIn(h)).cookie;
    const payload = `<img src=x onerror=alert(1)>`;
    const encoded = encodeURIComponent(payload);
    const paths = [
      `/?x=${encoded}`,
      `/phones?model=${encoded}`,
      `/runs?version=${encoded}&os=${encoded}&phone=${encoded}&problem=${encoded}`,
      `/runs/${encoded}`,
      `/problems?x=${encoded}`,
      `/setup?x=${encoded}`,
      `/features?x=${encoded}`,
    ];
    for (const path of paths) {
      const response = await getPage(h, path, cookie);
      const text = await response.text();
      expect(text).not.toContain("<img");
    }
    const phones = await (await getPage(h, `/phones?model=${encoded}`, cookie)).text();
    expect(phones).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });
});

describe("pages without data", () => {
  it("answers 200 on every page with no data, without a demo label", async () => {
    const h = await openHarness();
    const cookie = (await signIn(h)).cookie;
    for (const path of PAGES) {
      const response = await getPage(h, path, cookie);
      expect(response.status).toBe(200);
      const text = await response.text();
      expect(text).toContain("Ghosthands stats");
      expect(text).not.toContain("Demo data");
    }
    const overview = await (await getPage(h, "/", cookie)).text();
    expect(overview).toContain("No runs yet.");
  });
});

describe("pages with demo data", () => {
  // Loaded once: about 4,000 reports, and every page is requested after that.
  let demo: Harness;
  let cookie = "";

  beforeAll(async () => {
    demo = await startHarness({ passwordHash, demo: true });
    for (const delivery of makeDemoDeliveries(TEST_NOW)) {
      demo.store.acceptReport(delivery.report, delivery.receivedAt);
    }
    cookie = (await signIn(demo)).cookie;
  }, 60_000);

  afterAll(async () => {
    await demo.close();
  });

  it("answers 200 on every page and labels the data as demo", async () => {
    for (const path of PAGES) {
      const response = await getPage(demo, path, cookie);
      expect(response.status).toBe(200);
      expect(await response.text()).toContain("Demo data");
    }
    const overview = await (await getPage(demo, "/", cookie)).text();
    expect(overview).toContain("Based on");
    expect(overview).not.toContain("No runs yet.");
  }, 60_000);

  it("replays a run with a timeline", async () => {
    const run = demo.store.loadRuns(TEST_NOW).find((item) => demo.store.getEvents(item.run).length > 20);
    expect(run).toBeDefined();
    const runPage = await getPage(demo, `/runs/${run?.run ?? ""}`, cookie);
    expect(runPage.status).toBe(200);
    const runText = await runPage.text();
    expect(runText).toContain("data-timeline");
    expect(runText).toContain("/assets/replay.js");

    const script = await getPage(demo, "/assets/replay.js", cookie);
    expect(script.status).toBe(200);
    expect(script.headers.get("content-type")).toContain("javascript");
  }, 60_000);

  it("shows the cut-off run as cut off", async () => {
    const cut = demo.store.loadRuns(TEST_NOW).find((run) => run.cutOff);
    expect(cut).toBeDefined();
    const page = await (await getPage(demo, `/runs/${cut?.run ?? ""}`, cookie)).text();
    expect(page).toContain("cut off after 20,000 events");
  }, 60_000);
});

describe("rate limit", () => {
  it("refuses requests over the limit and changes its salt every hour", () => {
    let now = TEST_NOW;
    const limiter = new SaltedRateLimiter(2, () => now);
    expect(limiter.consume("10.0.0.1").allowed).toBe(true);
    expect(limiter.consume("10.0.0.1").allowed).toBe(true);
    expect(limiter.consume("10.0.0.1").allowed).toBe(false);
    expect(limiter.consume("10.0.0.2").allowed).toBe(true);
    now += 60 * 60 * 1000;
    expect(limiter.consume("10.0.0.1").allowed).toBe(true);
  });
});
