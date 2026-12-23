import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type ScreenControl } from "../agents/hub.js";
import type { AgentSession, TokenIdentity } from "../agents/identity.js";
import { startMcpHttp } from "./http.js";
import { buildMcpServer } from "./tools.js";

const IDLE_LIMIT = 2 * 60 * 60 * 1000;
const IDLE_SESSION_LIMIT = 64;

interface FakeTimer {
  readonly at: number;
  readonly callback: () => void;
}

class FakeClock {
  time = 0;
  readonly timers = new Map<number, FakeTimer>();
  private nextId = 1;

  readonly now = (): number => this.time;

  readonly timer = (callback: () => void, ms: number): (() => void) => {
    const id = this.nextId++;
    this.timers.set(id, { at: this.time + ms, callback });
    return () => {
      this.timers.delete(id);
    };
  };

  advance(ms: number): void {
    const target = this.time + ms;
    for (;;) {
      let nextId: number | undefined;
      let next: FakeTimer | undefined;
      for (const [id, timer] of this.timers) {
        if (timer.at > target) continue;
        if (next === undefined || timer.at < next.at) {
          next = timer;
          nextId = id;
        }
      }
      if (next === undefined || nextId === undefined) break;
      this.timers.delete(nextId);
      this.time = next.at;
      next.callback();
    }
    this.time = target;
  }
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address() as AddressInfo;
      probe.close(() => resolve(address.port));
    });
  });
}

const closers: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

function makeScreens(): ScreenControl {
  return {
    isRunning: () => false,
    size: () => undefined,
    waitRunning: async () => undefined,
    input: () => undefined,
    startApp: () => undefined,
    pasteText: () => undefined,
  };
}

function makeHub(port: number): AgentHub {
  return new AgentHub({
    screens: makeScreens(),
    runAdb: vi.fn<AdbRunner>(async () => Buffer.from("List of devices attached\n")),
    port,
    tokenStored: () => "encrypted",
    send: () => undefined,
    appendLog: () => undefined,
    screenshotMaxSide: 1280,
  });
}

interface TestServer {
  readonly port: number;
  readonly hub: AgentHub;
  readonly clock: FakeClock;
  readonly closed: AgentSession[];
}

async function startTestServer(options: {
  readonly token?: string;
  readonly checkToken?: (token: string) => boolean | TokenIdentity | undefined;
  readonly namedClients?: boolean;
} = {}): Promise<TestServer> {
  const port = await freePort();
  const hub = makeHub(port);
  const clock = new FakeClock();
  const closed: AgentSession[] = [];
  const token = options.token ?? "gh_test_token";
  const server = await startMcpHttp({
    port,
    hub,
    now: clock.now,
    timer: clock.timer,
    checkToken: options.checkToken ?? ((candidate) => candidate === token),
    openSession: (session, clientName) => {
      hub.openSession(session, clientName);
    },
    closeSession: (session) => {
      closed.push(session);
      hub.closeSession(session);
    },
    buildServer: (session) => buildMcpServer(session, hub),
  });
  closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return { port, hub, clock, closed };
}

const mcpHeaders = (token: string, sessionId?: string): Record<string, string> => ({
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
  ...(sessionId === undefined ? {} : { "Mcp-Session-Id": sessionId }),
});

async function initializeSession(port: number, token: string, clientName = "test-agent"): Promise<string> {
  const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: mcpHeaders(token),
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: clientName, version: "1.0.0" },
      },
    }),
  });
  const sessionId = response.headers.get("mcp-session-id");
  await response.text();
  if (response.status !== 200 || sessionId === null) {
    throw new Error(`initialize failed with ${response.status}`);
  }
  const notified = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: mcpHeaders(token, sessionId),
    body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
  });
  await notified.text();
  return sessionId;
}

async function requestWithSession(
  port: number,
  token: string,
  sessionId: string,
  method: "POST" | "GET" | "DELETE",
): Promise<Response> {
  const init: RequestInit = {
    method,
    headers: mcpHeaders(token, sessionId),
    ...(method === "POST"
      ? { body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) }
      : {}),
  };
  return fetch(`http://127.0.0.1:${port}/mcp`, init);
}

async function waitFor(predicate: () => boolean, message: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(message);
}

describe("MCP session lifecycle", () => {
  it("closes a session after two hours idle and frees its name and colour", async () => {
    const server = await startTestServer();
    const sessionId = await initializeSession(server.port, "gh_test_token", "Claude Code");
    expect(server.hub.state().connected).toEqual([{ nickname: "claude-code", slot: 1 }]);

    server.clock.advance(IDLE_LIMIT - 1);
    expect(server.hub.state().connected).toEqual([{ nickname: "claude-code", slot: 1 }]);
    expect(server.closed).toHaveLength(0);

    server.clock.advance(1);
    expect(server.hub.state().connected).toEqual([]);
    expect(server.closed).toHaveLength(1);

    const gone = await requestWithSession(server.port, "gh_test_token", sessionId, "POST");
    expect(gone.status).toBe(404);
    await gone.body?.cancel();

    const nextId = await initializeSession(server.port, "gh_test_token", "Claude Code");
    expect(server.hub.state().connected).toEqual([{ nickname: "claude-code", slot: 1 }]);
    const reset = await requestWithSession(server.port, "gh_test_token", nextId, "DELETE");
    expect(reset.status).toBe(200);
    await reset.body?.cancel();
  });

  it("restarts the idle timer when a request arrives", async () => {
    const server = await startTestServer();
    const sessionId = await initializeSession(server.port, "gh_test_token");
    server.clock.advance(IDLE_LIMIT - 60_000);
    const active = await requestWithSession(server.port, "gh_test_token", sessionId, "POST");
    expect(active.status).toBe(200);
    await active.body?.cancel();

    server.clock.advance(IDLE_LIMIT - 60_000);
    expect(server.hub.state().connected).toHaveLength(1);
    expect(server.closed).toHaveLength(0);

    server.clock.advance(2 * 60 * 1000);
    expect(server.hub.state().connected).toEqual([]);
    expect(server.closed).toHaveLength(1);
  });

  it("never closes a session while a request is in flight", async () => {
    const server = await startTestServer();
    const sessionId = await initializeSession(server.port, "gh_test_token");
    expect(server.clock.timers.size).toBe(1);

    const pending = request({
      host: "127.0.0.1",
      port: server.port,
      path: "/mcp",
      method: "POST",
      headers: {
        ...mcpHeaders("gh_test_token", sessionId),
        "Content-Length": "1000",
      },
    });
    pending.on("error", () => undefined);
    pending.write('{"jsonrpc":"2.0"');

    await waitFor(() => server.clock.timers.size === 0, "request did not cancel the idle timer");
    server.clock.advance(IDLE_LIMIT * 2);
    expect(server.hub.state().connected).toHaveLength(1);
    expect(server.closed).toHaveLength(0);

    pending.destroy();
    await waitFor(() => server.clock.timers.size === 1, "idle timer was not restarted after the request");
    server.clock.advance(IDLE_LIMIT);
    expect(server.hub.state().connected).toEqual([]);
    expect(server.closed).toHaveLength(1);
  });

  it("keeps a quiet session while the client's event stream is open", async () => {
    const server = await startTestServer();
    const sessionId = await initializeSession(server.port, "gh_test_token");
    const client = new AbortController();
    const stream = await fetch(`http://127.0.0.1:${server.port}/mcp`, {
      headers: { ...mcpHeaders("gh_test_token", sessionId), Accept: "text/event-stream" },
      signal: client.signal,
    });
    expect(stream.status).toBe(200);
    server.clock.advance(IDLE_LIMIT * 3);
    expect(server.closed).toHaveLength(0);

    client.abort();
    await vi.waitFor(() => expect(server.clock.timers.size).toBe(1));
    server.clock.advance(IDLE_LIMIT);
    expect(server.closed).toHaveLength(1);
  });

  it("caps open sessions at 64 by closing the longest idle first", async () => {
    const server = await startTestServer();
    const ids: string[] = [];
    for (let index = 0; index < IDLE_SESSION_LIMIT; index++) {
      ids.push(await initializeSession(server.port, "gh_test_token", `agent-${index}`));
      server.clock.advance(1000);
    }
    expect(server.hub.state().connected).toHaveLength(IDLE_SESSION_LIMIT);
    expect(server.closed).toHaveLength(0);

    const newest = await initializeSession(server.port, "gh_test_token", "agent-new");
    expect(server.hub.state().connected).toHaveLength(IDLE_SESSION_LIMIT);
    expect(server.closed.map((session) => session.nickname)).toEqual(["agent-0"]);

    const firstId = ids[0];
    if (firstId === undefined) throw new Error("missing first session");
    const evicted = await requestWithSession(server.port, "gh_test_token", firstId, "POST");
    expect(evicted.status).toBe(404);
    await evicted.body?.cancel();

    const secondId = ids[1];
    if (secondId === undefined) throw new Error("missing second session");
    const kept = await requestWithSession(server.port, "gh_test_token", secondId, "DELETE");
    expect(kept.status).toBe(200);
    await kept.body?.cancel();

    const closedNewest = await requestWithSession(server.port, "gh_test_token", newest, "DELETE");
    expect(closedNewest.status).toBe(200);
    await closedNewest.body?.cancel();
  });

  it("rejects another identity using the session id on POST, GET and DELETE", async () => {
    const identities: Readonly<Record<string, TokenIdentity>> = {
      "token-a": { kind: "named", id: "a", name: "Alpha", slot: 1 },
      "token-b": { kind: "named", id: "b", name: "Beta", slot: 2 },
    };
    const server = await startTestServer({
      checkToken: (token) => identities[token],
    });
    const sessionId = await initializeSession(server.port, "token-a");

    const wrongPost = await requestWithSession(server.port, "token-b", sessionId, "POST");
    expect(wrongPost.status).toBe(404);
    expect(await wrongPost.text()).toContain("Session not found");

    const wrongGet = await requestWithSession(server.port, "token-b", sessionId, "GET");
    expect(wrongGet.status).toBe(404);
    await wrongGet.body?.cancel();

    const wrongDelete = await requestWithSession(server.port, "token-b", sessionId, "DELETE");
    expect(wrongDelete.status).toBe(404);
    expect(await wrongDelete.text()).toContain("Session not found");

    expect(server.hub.state().connected).toEqual([{ nickname: "alpha", slot: 1, verified: true }]);

    const owner = await requestWithSession(server.port, "token-a", sessionId, "DELETE");
    expect(owner.status).toBe(200);
    await owner.body?.cancel();
    expect(server.hub.state().connected).toEqual([]);
  });
});
