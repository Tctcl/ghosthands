import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseUsageReport, type UsageReport } from "../../shared/usage/index.js";
import { nodeUsageFetch, UsageSender } from "./sender.js";
import { runCode } from "./test-support.js";

interface Seen {
  readonly method: string;
  readonly url: string;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body: string;
}

/** A real HTTP server on 127.0.0.1 with a random port. Its answer depends on the mode set by the test. */
let server: Server;
let base = "";
let mode: { status: number; hang: boolean } = { status: 200, hang: false };
const seen: Seen[] = [];

function handle(request: IncomingMessage, response: ServerResponse): void {
  let body = "";
  request.on("data", (chunk: Buffer) => {
    body += chunk.toString("utf8");
  });
  request.on("end", () => {
    seen.push({ method: request.method ?? "", url: request.url ?? "", headers: request.headers, body });
    if (mode.hang) return;
    response.writeHead(mode.status, { "content-type": "application/json" });
    response.end("{}");
  });
}

beforeAll(async () => {
  server = createServer(handle);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no port");
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function report(): UsageReport {
  const parsed = parseUsageReport({ format: 1, run: runCode(7), part: 2, final: false, late: false, timeline: [] });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.report;
}

describe("UsageSender against a real local server", () => {
  it("posts the JSON report with only the content-type header, and no cookies", async () => {
    mode = { status: 200, hang: false };
    seen.length = 0;
    const sender = new UsageSender(base, nodeUsageFetch);
    expect(await sender.sendReport(report())).toBe("sent");
    const request = seen[0];
    expect(request?.method).toBe("POST");
    expect(request?.url).toBe("/v1/report");
    expect(request?.headers["content-type"]).toBe("application/json");
    expect(request?.headers["cookie"]).toBeUndefined();
    expect(request?.headers["authorization"]).toBeUndefined();
    expect(JSON.parse(request?.body ?? "null")).toEqual(report());
  });

  it("maps the answers: 2xx sent, 429 and 5xx retry, other 4xx dropped", async () => {
    const sender = new UsageSender(base, nodeUsageFetch);
    mode = { status: 204, hang: false };
    expect(await sender.sendReport(report())).toBe("sent");
    mode = { status: 429, hang: false };
    expect(await sender.sendReport(report())).toBe("retry");
    mode = { status: 503, hang: false };
    expect(await sender.sendReport(report())).toBe("retry");
    mode = { status: 400, hang: false };
    expect(await sender.sendReport(report())).toBe("dropped");
  });

  it("gives up after the timeout and asks for a retry", async () => {
    mode = { status: 200, hang: true };
    const sender = new UsageSender(base, nodeUsageFetch, 150);
    expect(await sender.sendReport(report())).toBe("retry");
    mode = { status: 200, hang: false };
  });

  it("retries when nothing listens on the address", async () => {
    const sender = new UsageSender("http://127.0.0.1:1", nodeUsageFetch, 2000);
    expect(await sender.sendReport(report())).toBe("retry");
  });

  it("deletes a run with DELETE on its path", async () => {
    mode = { status: 204, hang: false };
    seen.length = 0;
    const sender = new UsageSender(base, nodeUsageFetch);
    expect(await sender.deleteRun(runCode(7))).toBe(true);
    expect(seen[0]?.method).toBe("DELETE");
    expect(seen[0]?.url).toBe(`/v1/runs/${runCode(7)}`);
    expect(seen[0]?.headers["content-type"]).toBeUndefined();
    mode = { status: 500, hang: false };
    expect(await sender.deleteRun(runCode(7))).toBe(false);
  });
});
