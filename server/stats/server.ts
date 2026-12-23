import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { join } from "node:path";
import { MAX_REPORT_BYTES, parseUsageReport } from "../../src/shared/usage/index.js";
import type { StatsConfig } from "./config.js";
import {
  renderFeaturesPage,
  renderLoginPage,
  renderNotFoundPage,
  renderOverviewPage,
  renderPhonesPage,
  renderProblemsPage,
  renderRunPage,
  renderRunsPage,
  renderSetupPage,
  renderMessagePage,
  type RunFilters,
} from "./dashboard.js";
import { hashRunCode, StatsStore } from "./store.js";
import { isPasswordHashConfigured, verifyPassword } from "./password.js";
import { buildPublicStats } from "./public.js";
import { SaltedRateLimiter } from "./rate-limit.js";

export const DEFAULT_REPORT_LIMIT = 600;
export const DEFAULT_PUBLIC_LIMIT = 1200;
export const DEFAULT_LOGIN_LIMIT = 10;
export const PUBLIC_CACHE_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const HTML_CSP =
  "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const API_CSP = "default-src 'none'; frame-ancestors 'none'";
const DASHBOARD_CSS = readFileSync(new URL("./dashboard.css", import.meta.url), "utf8");
const REPLAY_JS = readFileSync(new URL("./replay.js", import.meta.url), "utf8");

export interface StatsLimits {
  readonly report?: number;
  readonly public?: number;
  readonly login?: number;
}

export interface StatsServerOptions {
  readonly config: StatsConfig;
  readonly now?: () => number;
  readonly limits?: StatsLimits;
  readonly expiryIntervalMs?: number;
  readonly demo?: boolean;
  readonly maxBytes?: number;
  readonly log?: (line: string) => void;
}

export interface RunningStatsServer {
  readonly server: Server;
  readonly store: StatsStore;
  readonly port: number;
  close(): Promise<void>;
}

interface SecurityHeaderOptions {
  readonly html?: boolean;
  readonly cors?: boolean;
}

function applySecurityHeaders(res: ServerResponse, options: SecurityHeaderOptions = {}): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", options.cors === true ? "cross-origin" : "same-origin");
  res.setHeader("Content-Security-Policy", options.html === true ? HTML_CSP : API_CSP);
  if (options.cors === true) res.setHeader("Access-Control-Allow-Origin", "*");
}

function sendJson(res: ServerResponse, status: number, value: unknown, options: SecurityHeaderOptions = {}): void {
  applySecurityHeaders(res, options);
  const body = JSON.stringify(value);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function sendHtml(res: ServerResponse, status: number, html: string): void {
  applySecurityHeaders(res, { html: true });
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Length": Buffer.byteLength(html),
    "Cache-Control": "no-store",
  });
  res.end(html);
}

function sendGenericError(res: ServerResponse, status: number, extraHeaders?: Record<string, string>): void {
  applySecurityHeaders(res);
  const body = JSON.stringify({ error: "The request was refused." });
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(body);
}

function sendNoContent(res: ServerResponse): void {
  applySecurityHeaders(res);
  res.writeHead(204, { "Cache-Control": "no-store" });
  res.end();
}

function redirect(res: ServerResponse, location: string): void {
  applySecurityHeaders(res, { html: true });
  res.writeHead(303, { Location: location, "Cache-Control": "no-store" });
  res.end();
}

function isLocalHost(host: string): boolean {
  const value = host.trim().toLowerCase();
  return value === "127.0.0.1" || value === "localhost" || value === "::1" || value === "[::1]";
}

function cookieHeader(name: string, value: string, maxAgeSeconds: number, secure: boolean): string {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure ? "; Secure" : ""}`;
}

function addCookie(res: ServerResponse, cookie: string): void {
  const existing = res.getHeader("Set-Cookie");
  if (existing === undefined) {
    res.setHeader("Set-Cookie", cookie);
  } else if (Array.isArray(existing)) {
    res.setHeader("Set-Cookie", [...existing.map(String), cookie]);
  } else {
    res.setHeader("Set-Cookie", [String(existing), cookie]);
  }
}

function parseCookies(header: string | undefined): Map<string, string> {
  const cookies = new Map<string, string>();
  if (header === undefined) return cookies;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (name !== "" && !cookies.has(name)) cookies.set(name, value);
  }
  return cookies;
}

function timingSafeStringEqual(first: string, second: string): boolean {
  if (first.length === 0 || first.length !== second.length) return false;
  const a = Buffer.from(first, "utf8");
  const b = Buffer.from(second, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

function resolveClientAddress(req: IncomingMessage, trustProxy: boolean): string {
  const socketAddress = req.socket.remoteAddress ?? "";
  if (!trustProxy) return socketAddress;
  const header = req.headers["x-forwarded-for"];
  const raw = Array.isArray(header) ? header[0] : header;
  if (typeof raw !== "string") return socketAddress;
  // The proxy adds the address it saw at the end. Anything before that is what the client claims.
  const seen = raw.split(",").at(-1)?.trim() ?? "";
  return seen === "" ? socketAddress : seen;
}

interface BodyResult {
  readonly ok: boolean;
  readonly status?: number;
  readonly text?: string;
}

function readBody(req: IncomingMessage, maxBytes: number): Promise<BodyResult> {
  return new Promise((resolve) => {
    const contentLengthHeader = req.headers["content-length"];
    if (typeof contentLengthHeader === "string" && /^\d+$/.test(contentLengthHeader)) {
      if (Number(contentLengthHeader) > maxBytes) {
        req.resume();
        resolve({ ok: false, status: 413 });
        return;
      }
    }
    const chunks: Buffer[] = [];
    let total = 0;
    let done = false;
    const finish = (result: BodyResult): void => {
      if (done) return;
      done = true;
      if (!result.ok) chunks.length = 0;
      resolve(result);
    };
    req.on("data", (chunk: Buffer) => {
      if (done) return;
      total += chunk.length;
      if (total > maxBytes) {
        req.resume();
        finish({ ok: false, status: 413 });
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (done) return;
      finish({ ok: true, text: Buffer.concat(chunks).toString("utf8") });
    });
    req.on("error", () => finish({ ok: false, status: 400 }));
    req.on("aborted", () => finish({ ok: false, status: 400 }));
  });
}

function parseRunFilters(searchParams: URLSearchParams): RunFilters {
  return {
    version: (searchParams.get("version") ?? "").trim().slice(0, 40),
    os: (searchParams.get("os") ?? "").trim().slice(0, 40),
    phone: (searchParams.get("phone") ?? "").trim().slice(0, 40),
    problem: (searchParams.get("problem") ?? "").trim().slice(0, 40),
    crashed: searchParams.get("crashed") === "1",
    timeline: searchParams.get("timeline") === "1",
  };
}

export async function startStatsServer(options: StatsServerOptions): Promise<RunningStatsServer> {
  const { config } = options;
  const now = options.now ?? Date.now;
  const log = options.log ?? (() => undefined);
  const demo = options.demo === true;
  const secureCookie = !isLocalHost(config.host);
  const store = new StatsStore({
    path: join(config.dataDir, "stats.sqlite"),
    keepDays: config.keepDays,
    now,
    ...(options.maxBytes === undefined ? {} : { maxBytes: options.maxBytes }),
  });
  store.expire(now());

  const expiryIntervalMs = options.expiryIntervalMs ?? DAY_MS;
  const expiryTimer = setInterval(() => {
    try {
      store.expire(now());
    } catch {
      log("Daily cleanup failed.");
    }
  }, expiryIntervalMs);
  expiryTimer.unref();

  const reportLimiter = new SaltedRateLimiter(options.limits?.report ?? DEFAULT_REPORT_LIMIT, now);
  const publicLimiter = new SaltedRateLimiter(options.limits?.public ?? DEFAULT_PUBLIC_LIMIT, now);
  const loginLimiter = new SaltedRateLimiter(options.limits?.login ?? DEFAULT_LOGIN_LIMIT, now);
  const sessions = new Map<string, number>();
  let publicCache: { readonly expiresAt: number; readonly body: string } | undefined;

  function passwordConfigured(): boolean {
    return isPasswordHashConfigured(config.passwordHash);
  }

  function currentSession(req: IncomingMessage): string | undefined {
    const cookies = parseCookies(req.headers.cookie);
    const id = cookies.get("gh_session");
    if (id === undefined || id === "") return undefined;
    const expiresAt = sessions.get(id);
    if (expiresAt === undefined) return undefined;
    if (expiresAt <= now()) {
      sessions.delete(id);
      return undefined;
    }
    return id;
  }

  function pruneSessions(): void {
    const current = now();
    for (const [id, expiresAt] of sessions) {
      if (expiresAt <= current) sessions.delete(id);
    }
  }

  function cachedPublicBody(nowMs: number): string {
    if (publicCache !== undefined && nowMs < publicCache.expiresAt) return publicCache.body;
    const totals = store.computeTotals(nowMs);
    const body = JSON.stringify(buildPublicStats(totals, nowMs));
    publicCache = { expiresAt: nowMs + PUBLIC_CACHE_MS, body };
    return body;
  }

  async function handleLogin(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!passwordConfigured()) {
      sendHtml(
        res,
        503,
        renderMessagePage(
          "Dashboard not configured",
          "The dashboard is not configured. Set DASHBOARD_PASSWORD_HASH to turn it on.",
        ),
      );
      return;
    }
    const passwordHash = config.passwordHash;
    if (!isPasswordHashConfigured(passwordHash)) {
      sendHtml(res, 503, renderMessagePage("Dashboard not configured", "The dashboard is not configured."));
      return;
    }
    const method = req.method ?? "GET";
    if (method === "GET") {
      if (currentSession(req) !== undefined) {
        redirect(res, "/");
        return;
      }
      const csrf = randomBytes(24).toString("base64url");
      addCookie(res, cookieHeader("gh_csrf", csrf, 3600, secureCookie));
      sendHtml(res, 200, renderLoginPage(csrf));
      return;
    }
    if (method !== "POST") {
      applySecurityHeaders(res, { html: true });
      res.writeHead(405, { Allow: "GET, POST", "Content-Type": "text/plain; charset=utf-8" });
      res.end("Method not allowed.");
      return;
    }
    const body = await readBody(req, 8 * 1024);
    if (!body.ok || body.text === undefined) {
      applySecurityHeaders(res, { html: true });
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Bad request.");
      return;
    }
    const params = new URLSearchParams(body.text);
    const cookieToken = parseCookies(req.headers.cookie).get("gh_csrf") ?? "";
    const formToken = params.get("csrf") ?? "";
    if (!timingSafeStringEqual(cookieToken, formToken)) {
      sendHtml(res, 403, renderLoginPage("", "Your sign-in form expired. Reload and try again."));
      return;
    }
    const limit = loginLimiter.consume(resolveClientAddress(req, config.trustProxy));
    if (!limit.allowed) {
      applySecurityHeaders(res, { html: true });
      const html = renderLoginPage(formToken, "Too many sign-in attempts. Try again later.");
      res.writeHead(429, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Length": Buffer.byteLength(html),
        "Cache-Control": "no-store",
        "Retry-After": String(limit.retryAfterSeconds),
      });
      res.end(html);
      return;
    }
    const password = params.get("password") ?? "";
    const valid = await verifyPassword(password, passwordHash);
    if (!valid) {
      sendHtml(res, 401, renderLoginPage(formToken, "The password is not right."));
      return;
    }
    pruneSessions();
    const sessionId = randomBytes(32).toString("base64url");
    sessions.set(sessionId, now() + SESSION_TTL_MS);
    addCookie(res, cookieHeader("gh_session", sessionId, Math.floor(SESSION_TTL_MS / 1000), secureCookie));
    addCookie(res, cookieHeader("gh_csrf", "", 0, secureCookie));
    redirect(res, "/");
  }

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const rawUrl = req.url ?? "/";
    let url: URL;
    try {
      url = new URL(rawUrl, "http://localhost");
    } catch {
      sendGenericError(res, 400);
      return;
    }
    const pathname = url.pathname;
    const method = req.method ?? "GET";

    if (pathname === "/health") {
      if (method !== "GET") {
        sendGenericError(res, 405, { Allow: "GET" });
        return;
      }
      sendJson(res, 200, { ok: true });
      return;
    }

    if (pathname === "/v1/public") {
      if (method !== "GET") {
        sendGenericError(res, 405, { Allow: "GET" });
        return;
      }
      const limit = publicLimiter.consume(resolveClientAddress(req, config.trustProxy));
      if (!limit.allowed) {
        sendGenericError(res, 429, { "Retry-After": String(limit.retryAfterSeconds) });
        return;
      }
      const body = cachedPublicBody(now());
      applySecurityHeaders(res, { cors: true });
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(body),
        "Cache-Control": "public, max-age=3600",
      });
      res.end(body);
      return;
    }

    if (pathname === "/v1/report") {
      if (method !== "POST") {
        sendGenericError(res, 405, { Allow: "POST" });
        return;
      }
      const limit = reportLimiter.consume(resolveClientAddress(req, config.trustProxy));
      if (!limit.allowed) {
        sendGenericError(res, 429, { "Retry-After": String(limit.retryAfterSeconds) });
        return;
      }
      const contentType = req.headers["content-type"];
      const mediaType = (Array.isArray(contentType) ? contentType[0] : contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
      if (mediaType !== "application/json") {
        sendGenericError(res, 415);
        return;
      }
      const body = await readBody(req, MAX_REPORT_BYTES);
      if (!body.ok || body.text === undefined) {
        sendGenericError(res, body.status ?? 400);
        return;
      }
      let json: unknown;
      try {
        json = JSON.parse(body.text) as unknown;
      } catch {
        sendGenericError(res, 400);
        return;
      }
      const parsed = parseUsageReport(json);
      if (!parsed.ok) {
        sendGenericError(res, 400);
        return;
      }
      if (store.isFull) {
        log("The database is full. Reports are turned away.");
        sendGenericError(res, 503);
        return;
      }
      store.acceptReport(parsed.report, now());
      sendNoContent(res);
      return;
    }

    if (pathname.startsWith("/v1/runs/")) {
      if (method !== "DELETE") {
        sendGenericError(res, 405, { Allow: "DELETE" });
        return;
      }
      const limit = reportLimiter.consume(resolveClientAddress(req, config.trustProxy));
      if (!limit.allowed) {
        sendGenericError(res, 429, { "Retry-After": String(limit.retryAfterSeconds) });
        return;
      }
      const rawRun = pathname.slice("/v1/runs/".length);
      if (rawRun !== "" && !rawRun.includes("/")) {
        let run = rawRun;
        try {
          run = decodeURIComponent(rawRun);
        } catch {
          run = rawRun;
        }
        if (/^[0-9a-f]{32}$/.test(run)) store.deleteRun(run, now());
      }
      sendNoContent(res);
      return;
    }

    if (pathname === "/assets/dashboard.css") {
      if (method !== "GET") {
        sendGenericError(res, 405, { Allow: "GET" });
        return;
      }
      applySecurityHeaders(res);
      const bytes = Buffer.from(DASHBOARD_CSS, "utf8");
      res.writeHead(200, {
        "Content-Type": "text/css; charset=utf-8",
        "Content-Length": bytes.length,
        "Cache-Control": "no-cache",
      });
      res.end(bytes);
      return;
    }
    if (pathname === "/assets/replay.js") {
      if (method !== "GET") {
        sendGenericError(res, 405, { Allow: "GET" });
        return;
      }
      applySecurityHeaders(res);
      const bytes = Buffer.from(REPLAY_JS, "utf8");
      res.writeHead(200, {
        "Content-Type": "text/javascript; charset=utf-8",
        "Content-Length": bytes.length,
        "Cache-Control": "no-cache",
      });
      res.end(bytes);
      return;
    }

    if (pathname === "/login") {
      await handleLogin(req, res);
      return;
    }

    const isDashboardRoute =
      pathname === "/" ||
      pathname === "/setup" ||
      pathname === "/phones" ||
      pathname === "/problems" ||
      pathname === "/features" ||
      pathname === "/runs" ||
      pathname.startsWith("/runs/");
    if (isDashboardRoute) {
      if (method !== "GET") {
        sendGenericError(res, 405, { Allow: "GET" });
        return;
      }
      if (!passwordConfigured()) {
        sendHtml(
          res,
          503,
          renderMessagePage(
            "Dashboard not configured",
            "The dashboard is not configured. Set DASHBOARD_PASSWORD_HASH to turn it on.",
          ),
        );
        return;
      }
      if (currentSession(req) === undefined) {
        redirect(res, "/login");
        return;
      }
      const meta = { demo };
      if (pathname === "/") {
        sendHtml(res, 200, renderOverviewPage(store, now(), meta));
        return;
      }
      if (pathname === "/setup") {
        sendHtml(res, 200, renderSetupPage(store, now(), meta));
        return;
      }
      if (pathname === "/phones") {
        const model = (url.searchParams.get("model") ?? "").slice(0, 80);
        sendHtml(res, 200, renderPhonesPage(store, now(), meta, model));
        return;
      }
      if (pathname === "/problems") {
        sendHtml(res, 200, renderProblemsPage(store, now(), meta));
        return;
      }
      if (pathname === "/features") {
        sendHtml(res, 200, renderFeaturesPage(store, now(), meta));
        return;
      }
      if (pathname === "/runs") {
        sendHtml(res, 200, renderRunsPage(store, now(), meta, parseRunFilters(url.searchParams)));
        return;
      }
      if (pathname.startsWith("/runs/")) {
        let run = pathname.slice("/runs/".length);
        try {
          run = decodeURIComponent(run);
        } catch {
          run = "";
        }
        if (!/^[0-9a-f]{32}$/.test(run) || store.getRun(run, now()) === undefined) {
          sendHtml(res, 404, renderRunPage(store, now(), meta, run));
          return;
        }
        sendHtml(res, 200, renderRunPage(store, now(), meta, run));
        return;
      }
    }

    sendHtml(res, 404, renderNotFoundPage());
  }

  const server = createServer((req, res) => {
    void handleRequest(req, res).catch(() => {
      log("Request failed.");
      if (!res.headersSent) sendGenericError(res, 500);
      else if (!res.writableEnded) res.end();
    });
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  server.timeout = 30_000;
  server.on("clientError", (_error, socket) => {
    if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => reject(error);
    server.once("error", onError);
    server.listen(config.port, config.host, () => {
      server.removeListener("error", onError);
      resolve();
    });
  });

  const address = server.address();
  const port = address !== null && typeof address === "object" ? address.port : config.port;
  let closed = false;
  return {
    server,
    store,
    port,
    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      clearInterval(expiryTimer);
      await new Promise<void>((resolve) => {
        let finished = false;
        const finish = (): void => {
          if (finished) return;
          finished = true;
          clearTimeout(force);
          resolve();
        };
        const force = setTimeout(() => {
          server.closeAllConnections();
          finish();
        }, 2000);
        force.unref();
        server.close(() => finish());
        server.closeIdleConnections();
      });
      store.close();
    },
  };
}

export { hashRunCode };
