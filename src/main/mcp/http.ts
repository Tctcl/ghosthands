import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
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
  /** Registers a session after its initialize request named the client. */
  readonly openSession: (session: AgentSession, clientName: string | undefined) => void;
  readonly closeSession: (session: AgentSession) => void;
  readonly buildServer: (session: AgentSession) => McpServer;
  readonly log?: (line: string) => void;
}

interface SessionEntry {
  readonly transport: StreamableHTTPServerTransport;
  readonly mcp: McpServer;
  readonly session: AgentSession;
  opened: boolean;
  closed: boolean;
}

const MAX_BODY_BYTES = 1024 * 1024;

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

/**
 * The MCP endpoint at http://127.0.0.1:<port>/mcp. Stateful Streamable HTTP:
 * each initialize creates a session (one agent), and POST, GET and DELETE carry its
 * Mcp-Session-Id header. Listens on loopback only.
 */
export function startMcpHttp(options: McpHttpOptions): Promise<Server> {
  const sessions = new Map<string, SessionEntry>();
  const api =
    options.hub === undefined
      ? undefined
      : createScriptApi({ hub: options.hub, ...(options.log === undefined ? {} : { log: options.log }) });

  const cleanup = (entry: SessionEntry): void => {
    if (entry.closed) return;
    entry.closed = true;
    const sessionId = entry.transport.sessionId;
    if (sessionId !== undefined && sessions.get(sessionId) === entry) sessions.delete(sessionId);
    if (entry.opened) options.closeSession(entry.session);
    entry.mcp.close().catch((error: unknown) => {
      options.log?.(`[mcp] ${error instanceof Error ? error.message : String(error)}`);
    });
  };

  const server = createServer((req, res) => {
    void handle(req, res).catch((error: unknown) => {
      options.log?.(`[mcp] ${error instanceof Error ? error.message : String(error)}`);
      if (!res.headersSent) {
        if ((req.url ?? "").startsWith("/api/v1")) sendApiError(res, 500, "Internal error.");
        else reply(res, 500, "Internal error.");
      }
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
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
      const message = "The token is not valid. Copy the current token from the Agents panel in Ghosthands.";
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
      const body = await readBody(req).catch((error: unknown) => {
        throw new Error(error instanceof Error ? error.message : String(error));
      });
      if (sessionId !== undefined) {
        const entry = sessions.get(sessionId);
        if (entry === undefined) {
          reply(res, 404, "Session not found. Reconnect to start a new session.");
          return;
        }
        await entry.transport.handleRequest(req, res, body);
        return;
      }
      if (!isInitializeRequest(body)) {
        reply(res, 400, "Send initialize first, then include the Mcp-Session-Id header.");
        return;
      }
      const session = createSession(randomUUID(), identity);
      const mcp = options.buildServer(session);
      let entry: SessionEntry | undefined;
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        enableJsonResponse: true,
        onsessioninitialized: (id) => {
          if (entry !== undefined) sessions.set(id, entry);
        },
        onsessionclosed: (id) => {
          const current = sessions.get(id);
          if (current !== undefined) cleanup(current);
        },
      });
      entry = { transport, mcp, session, opened: false, closed: false };
      const current = entry;
      transport.onclose = () => cleanup(current);
      transport.onerror = (error) => options.log?.(`[mcp] ${error.message}`);
      await mcp.connect(transport);
      await transport.handleRequest(req, res, body);
      if (transport.sessionId !== undefined && !current.closed) {
        current.opened = true;
        options.openSession(session, mcp.server.getClientVersion()?.name);
      }
      return;
    }

    if (sessionId === undefined) {
      reply(res, 400, "Mcp-Session-Id header is required.");
      return;
    }
    const entry = sessions.get(sessionId);
    if (entry === undefined) {
      reply(res, 404, "Session not found. Reconnect to start a new session.");
      return;
    }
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
