import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { createSession, type AgentSession, type TokenIdentity } from "../agents/identity.js";
import type { AgentHub } from "../agents/hub.js";
import { createScriptApi, sendApiError } from "../api/router.js";
import { guardRequest } from "./guard.js";

export interface McpHttpOptions {
  readonly port: number;
  /** The shared hub the script API calls; MCP sessions come from it through openSession. */
  readonly hub?: AgentHub;
  /** Resolves a bearer token: false when unknown, true for the shared token, or a named identity. */
  readonly checkToken: (token: string) => boolean | TokenIdentity | undefined;
  /** Registers a session after its initialize request named the client; close ends it from the window. */
  readonly openSession: (session: AgentSession, clientName: string | undefined, close?: () => void) => void;
  readonly closeSession: (session: AgentSession) => void;
  readonly buildServer: (session: AgentSession) => McpServer;
  /** Answers /obs/ addresses, which carry their own secret instead of an agent token. */
  readonly obs?: (req: IncomingMessage, res: ServerResponse, url: URL) => void;
  /** Takes a WebSocket of the browser extension, which proves itself. Without it none is accepted. */
  readonly upgrade?: (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
  readonly log?: (line: string) => void;
  /** Time source for idle session expiry. Defaults to Date.now. */
  readonly now?: () => number;
  /** Schedules a timer and returns a cancel function. Defaults to setTimeout. */
  readonly timer?: (callback: () => void, ms: number) => () => void;
}

interface SessionEntry {
  readonly transport: StreamableHTTPServerTransport;
  readonly mcp: McpServer;
  readonly session: AgentSession;
  readonly identity: TokenIdentity;
  opened: boolean;
  closed: boolean;
  inFlight: number;
  lastActivity: number;
  cancelIdleTimer: (() => void) | undefined;
}

const MAX_BODY_BYTES = 1024 * 1024;
/** Long enough for a quiet afternoon; a connected client's open stream never counts as idle. */
const SESSION_IDLE_MS = 2 * 60 * 60 * 1000;
const MAX_OPEN_SESSIONS = 64;

function defaultTimer(callback: () => void, ms: number): () => void {
  const handle = setTimeout(callback, ms);
  handle.unref?.();
  return () => clearTimeout(handle);
}

function reply(res: ServerResponse, status: number, message: string): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }));
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("The request body is too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(chunks.length === 0 ? undefined : JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("The request body is not JSON."));
      }
    });
    req.on("error", reject);
  });
}

function header(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

function identityFrom(check: boolean | TokenIdentity | undefined): TokenIdentity | undefined {
  if (check === true) return { kind: "shared" };
  if (check === false || check === undefined) return undefined;
  return check;
}

function sameIdentity(a: TokenIdentity, b: TokenIdentity): boolean {
  if (a.kind === "shared" && b.kind === "shared") return true;
  if (a.kind === "named" && b.kind === "named") {
    return a.id === b.id && a.name === b.name && a.slot === b.slot;
  }
  return false;
}

/**
 * The MCP endpoint at http://127.0.0.1:<port>/mcp. Stateful Streamable HTTP:
 * each initialize creates a session (one agent), and POST, GET and DELETE carry its
 * Mcp-Session-Id header. Listens on loopback only.
 */
export function startMcpHttp(options: McpHttpOptions): Promise<Server> {
  const sessions = new Map<string, SessionEntry>();
  const now = options.now ?? Date.now;
  const scheduleTimer = options.timer ?? defaultTimer;
  let pendingInitializations = 0;
  const api =
    options.hub === undefined
      ? undefined
      : createScriptApi({ hub: options.hub, ...(options.log === undefined ? {} : { log: options.log }) });

  const clearIdleTimer = (entry: SessionEntry): void => {
    if (entry.cancelIdleTimer !== undefined) {
      entry.cancelIdleTimer();
      entry.cancelIdleTimer = undefined;
    }
  };

  const cleanup = (entry: SessionEntry): void => {
    if (entry.closed) return;
    entry.closed = true;
    clearIdleTimer(entry);
    const sessionId = entry.transport.sessionId;
    if (sessionId !== undefined && sessions.get(sessionId) === entry) sessions.delete(sessionId);
    if (entry.opened) options.closeSession(entry.session);
    entry.mcp.close().catch((error: unknown) => {
      options.log?.(`[mcp] ${error instanceof Error ? error.message : String(error)}`);
    });
  };

  function onIdleTimer(entry: SessionEntry): void {
    entry.cancelIdleTimer = undefined;
    if (entry.closed || entry.inFlight > 0) return;
    const remaining = SESSION_IDLE_MS - (now() - entry.lastActivity);
    if (remaining > 0) {
      entry.cancelIdleTimer = scheduleTimer(() => onIdleTimer(entry), remaining);
      return;
    }
    cleanup(entry);
  }

  function armIdleTimer(entry: SessionEntry): void {
    if (entry.closed || entry.inFlight > 0 || entry.cancelIdleTimer !== undefined) return;
    const delay = Math.max(0, SESSION_IDLE_MS - (now() - entry.lastActivity));
    entry.cancelIdleTimer = scheduleTimer(() => onIdleTimer(entry), delay);
  }

  function beginRequest(entry: SessionEntry): void {
    entry.inFlight += 1;
    entry.lastActivity = now();
    clearIdleTimer(entry);
  }

  function endRequest(entry: SessionEntry): void {
    entry.inFlight = Math.max(0, entry.inFlight - 1);
    entry.lastActivity = now();
    if (entry.closed || entry.inFlight > 0) return;
    const sessionId = entry.transport.sessionId;
    if (sessionId === undefined || sessions.get(sessionId) !== entry) return;
    armIdleTimer(entry);
  }

  function findSession(sessionId: string, identity: TokenIdentity): SessionEntry | undefined {
    const entry = sessions.get(sessionId);
    if (entry === undefined || entry.closed || !sameIdentity(entry.identity, identity)) return undefined;
    return entry;
  }

  function evictLongestIdle(): boolean {
    let oldest: SessionEntry | undefined;
    for (const entry of sessions.values()) {
      if (entry.closed || entry.inFlight > 0) continue;
      if (oldest === undefined || entry.lastActivity < oldest.lastActivity) oldest = entry;
    }
    if (oldest === undefined) return false;
    cleanup(oldest);
    return true;
  }

  const server = createServer((req, res) => {
    void handle(req, res).catch((error: unknown) => {
      options.log?.(`[mcp] ${error instanceof Error ? error.message : String(error)}`);
      if (!res.headersSent) {
        if ((req.url ?? "").startsWith("/api/v1")) sendApiError(res, 500, "Internal error.");
        else reply(res, 500, "Internal error.");
      }
    });
  });

  if (options.upgrade !== undefined) server.on("upgrade", options.upgrade);

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (options.obs !== undefined && url.pathname.startsWith("/obs/")) {
      options.obs(req, res, url);
      return;
    }
    const isApi = url.pathname === "/api/v1" || url.pathname.startsWith("/api/v1/");
    if (!isApi && url.pathname !== "/mcp") {
      reply(res, 404, "Not found. The MCP endpoint is /mcp.");
      return;
    }
    const guard = guardRequest(
      { host: req.headers.host, origin: req.headers.origin, authorization: req.headers.authorization },
      options.port,
    );
    if (!guard.ok) {
      if (isApi) sendApiError(res, guard.status, guard.message);
      else reply(res, guard.status, guard.message);
      return;
    }
    const identity = identityFrom(options.checkToken(guard.token));
    if (identity === undefined) {
      const message = "The token is not valid. Ask the user to set this agent up again in Ghosthands, under Agents and permissions.";
      if (isApi) sendApiError(res, 401, message);
      else reply(res, 401, message);
      return;
    }
    if (isApi) {
      if (api === undefined) sendApiError(res, 500, "The script API is not available in this server.");
      else await api.handle(req, res, url, identity);
      return;
    }
    const method = req.method;
    if (method !== "POST" && method !== "GET" && method !== "DELETE") {
      reply(res, 405, "Only POST, GET and DELETE are supported.");
      return;
    }

    const sessionId = header(req, "mcp-session-id");
    if (method === "POST") {
      if (sessionId !== undefined) {
        const entry = findSession(sessionId, identity);
        if (entry === undefined) {
          reply(res, 404, "Session not found. Reconnect to start a new session.");
          return;
        }
        beginRequest(entry);
        try {
          const body = await readBody(req).catch((error: unknown) => {
            throw new Error(error instanceof Error ? error.message : String(error));
          });
          await entry.transport.handleRequest(req, res, body);
        } finally {
          endRequest(entry);
        }
        return;
      }
      const body = await readBody(req).catch((error: unknown) => {
        throw new Error(error instanceof Error ? error.message : String(error));
      });
      if (!isInitializeRequest(body)) {
        reply(res, 400, "Send initialize first, then include the Mcp-Session-Id header.");
        return;
      }
      while (sessions.size + pendingInitializations >= MAX_OPEN_SESSIONS) {
        if (!evictLongestIdle()) {
          reply(res, 503, "Too many open sessions. Try again when another agent disconnects.");
          return;
        }
      }
      pendingInitializations += 1;
      let reservationReleased = false;
      const releaseReservation = (): void => {
        if (reservationReleased) return;
        reservationReleased = true;
        pendingInitializations -= 1;
      };
      let current: SessionEntry | undefined;
      try {
        const session = createSession(randomUUID(), identity);
        // For clients that search tools themselves: every tool described from the start.
        if (url.searchParams.get("tools") === "all") session.allTools = true;
        const mcp = options.buildServer(session);
        let entry: SessionEntry | undefined;
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          enableJsonResponse: true,
          onsessioninitialized: (id) => {
            releaseReservation();
            if (entry !== undefined) sessions.set(id, entry);
          },
          onsessionclosed: (id) => {
            const existing = sessions.get(id);
            if (existing !== undefined) cleanup(existing);
          },
        });
        entry = {
          transport,
          mcp,
          session,
          identity,
          opened: false,
          closed: false,
          inFlight: 0,
          lastActivity: now(),
          cancelIdleTimer: undefined,
        };
        const created = entry;
        current = created;
        transport.onclose = () => cleanup(created);
        transport.onerror = (error) => options.log?.(`[mcp] ${error.message}`);
        beginRequest(created);
        await mcp.connect(transport);
        await transport.handleRequest(req, res, body);
        if (transport.sessionId !== undefined && !created.closed) {
          created.opened = true;
          options.openSession(session, mcp.server.getClientVersion()?.name, () => cleanup(created));
        }
      } finally {
        releaseReservation();
        if (current !== undefined) endRequest(current);
      }
      return;
    }

    if (sessionId === undefined) {
      reply(res, 400, "Mcp-Session-Id header is required.");
      return;
    }
    const entry = findSession(sessionId, identity);
    if (entry === undefined) {
      reply(res, 404, "Session not found. Reconnect to start a new session.");
      return;
    }
    // A GET is the client's long-lived event stream: the session is in use until that connection closes.
    beginRequest(entry);
    res.once("close", () => endRequest(entry));
    await entry.transport.handleRequest(req, res);
  }

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve(server);
    });
  });
}
