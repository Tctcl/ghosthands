import type { IncomingMessage, ServerResponse } from "node:http";
import type { AgentHub } from "../agents/hub.js";
import { createSession, type AgentSession, type TokenIdentity } from "../agents/identity.js";
import {
  apiErrorResponse,
  CALLER_HEADER,
  callerName,
  handleApiRequest,
  jsonResponse,
  RequestError,
  type ApiResponse,
} from "./handlers.js";

export interface ScriptApi {
  /** Handles one /api/v1/* request after the host, origin and token checks passed. */
  handle(req: IncomingMessage, res: ServerResponse, url: URL, identity?: TokenIdentity): Promise<void>;
}

export interface ScriptApiOptions {
  readonly hub: AgentHub;
  readonly log?: (line: string) => void;
}

const MAX_BODY_BYTES = 1024 * 1024;

function header(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      if (!tooLarge) chunks.push(chunk);
    });
    req.on("end", () => {
      if (tooLarge) reject(new RequestError(400, "The request body is too large."));
      else resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", reject);
  });
}

async function parseBody(req: IncomingMessage): Promise<unknown> {
  const text = await readBody(req);
  if (text.trim() === "") return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new RequestError(400, "The request body is not JSON.");
  }
}

export function sendApiResponse(res: ServerResponse, response: ApiResponse): void {
  if (res.headersSent) {
    if (!res.writableEnded) res.end();
    return;
  }
  res.writeHead(response.status, response.headers);
  if (typeof response.body === "string") res.end(response.body);
  else res.end(Buffer.from(response.body));
}

export function sendApiError(res: ServerResponse, status: number, message: string): void {
  sendApiResponse(res, jsonResponse(status, { error: message }));
}

/**
 * The plain HTTP API for scripts under /api/v1. It uses the same hub methods as the MCP
 * tools, so permissions, cursors, pause, the device lock, wake and the action log apply.
 * Each caller name is kept as an agent session for the lifetime of the app, so a script
 * keeps its colour, permissions and latest ui_tree between requests.
 */
export function createScriptApi(options: ScriptApiOptions): ScriptApi {
  const sessions = new Map<string, AgentSession>();

  const agentFor = (identity: TokenIdentity | undefined, caller: string): AgentSession => {
    if (identity?.kind === "named") {
      const key = `named:${identity.id}`;
      const existing = sessions.get(key);
      if (existing !== undefined && options.hub.hasSession(existing.id)) return existing;
      const session = options.hub.openSession(createSession(key, identity), identity.name);
      sessions.set(key, session);
      return session;
    }
    const existing = sessions.get(caller);
    if (existing !== undefined && options.hub.hasSession(existing.id)) return existing;
    const session = options.hub.openSession(createSession(`script:${caller}`), caller);
    sessions.set(caller, session);
    return session;
  };

  return {
    async handle(req, res, url, identity): Promise<void> {
      try {
        const headerCaller = callerName(header(req, CALLER_HEADER));
        const caller = identity?.kind === "named" ? identity.name : headerCaller;
        const method = (req.method ?? "GET").toUpperCase();
        const body = method === "POST" ? await parseBody(req) : undefined;
        const response = await handleApiRequest(
          { hub: options.hub, agentFor: (name) => agentFor(identity, name) },
          { method, pathname: url.pathname, query: url.searchParams, caller, body },
        );
        sendApiResponse(res, response);
      } catch (error) {
        if (!(error instanceof RequestError)) {
          options.log?.(`[api] ${error instanceof Error ? error.message : String(error)}`);
        }
        sendApiResponse(res, apiErrorResponse(error));
      }
    },
  };
}
