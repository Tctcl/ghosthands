import { createReadStream, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { networkInterfaces } from "node:os";
import {
  SWITCH_INSTALL_PORT,
  SWITCH_NETWORK_INSTALL_MAX_FILES,
  SWITCH_NETWORK_INSTALL_MAX_URL_BYTES,
} from "../../../shared/switch.js";
import { openNodeSocket, type SocketOpener } from "./tcp.js";

/**
 * Awoo Installer / TinWoo network install (port 2000).
 *
 * The console listens on TCP 2000. We connect, send a 4-byte big-endian length
 * followed by a newline-separated UTF-8 list of HTTP URLs (with a trailing
 * newline), then serve only those files over HTTP with Range support. When the
 * console finishes it sends an HTTP `DROP` request and we stop the server.
 *
 * Protocol sources:
 * - https://github.com/Huntereb/Awoo-Installer/blob/master/source/netInstall.cpp
 * - https://github.com/developersu/ns-usbloader/blob/master/src/main/java/nsusbloader/com/net/AwooNet.java
 */

export interface NetworkInstallFile {
  readonly name: string;
  readonly path: string;
  readonly size: number;
}

export interface NetworkInterfaceInfoLike {
  readonly address: string;
  readonly family: string;
  readonly internal: boolean;
}

export function findLanAddress(
  interfaces: Readonly<Record<string, readonly NetworkInterfaceInfoLike[] | undefined>> = networkInterfaces(),
): string | undefined {
  const candidates: string[] = [];
  for (const addresses of Object.values(interfaces)) {
    if (addresses === undefined) continue;
    for (const info of addresses) {
      if (info.internal) continue;
      if (info.family !== "IPv4") continue;
      const address = info.address;
      if (address.startsWith("127.") || address.startsWith("0.") || address.startsWith("169.254.")) continue;
      candidates.push(address);
    }
  }
  const privateRange = candidates.find((address) => {
    const [a, b] = address.split(".").map((part) => Number.parseInt(part, 10));
    return (
      a === 10 ||
      (a === 172 && b !== undefined && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    );
  });
  return privateRange ?? candidates[0];
}

/** Encodes the URL list as Awoo/TinWoo expect on port 2000. */
export function buildAwooUrlList(urls: readonly string[]): Buffer {
  if (urls.length === 0) throw new Error("Pick at least one file to install.");
  if (urls.length > SWITCH_NETWORK_INSTALL_MAX_FILES) {
    throw new Error(`Pick at most ${SWITCH_NETWORK_INSTALL_MAX_FILES} files at a time.`);
  }
  for (const url of urls) {
    if (url.length > 1024) throw new Error("A file path is too long for the Switch installer.");
    if (/[\r\n\0]/.test(url)) throw new Error("A URL cannot contain line breaks or null characters.");
  }
  const payload = Buffer.from(`${urls.join("\n")}\n`, "utf8");
  if (payload.length > SWITCH_NETWORK_INSTALL_MAX_URL_BYTES) {
    throw new Error("The URL list is larger than the Switch installer accepts. Pick fewer files.");
  }
  const header = Buffer.alloc(4);
  header.writeUInt32BE(payload.length, 0);
  return Buffer.concat([header, payload]);
}

export interface ByteRange {
  readonly start: number;
  readonly end: number;
}

/** Parses one HTTP Range header. Undefined means no header; "invalid" means 416. */
export function parseByteRange(header: string | undefined, size: number): ByteRange | "invalid" | undefined {
  if (header === undefined || header.trim() === "") return undefined;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (match === null || size <= 0) return "invalid";
  const startText = match[1] ?? "";
  const endText = match[2] ?? "";
  if (startText === "" && endText === "") return "invalid";
  let start: number;
  let end: number;
  if (startText === "") {
    const suffix = Number.parseInt(endText, 10);
    if (!Number.isFinite(suffix) || suffix <= 0) return "invalid";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number.parseInt(startText, 10);
    end = endText === "" ? size - 1 : Number.parseInt(endText, 10);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || end < start) {
    return "invalid";
  }
  return { start, end: Math.min(end, size - 1) };
}

export function awooFilePath(index: number, name: string): string {
  return `/${index}/${encodeURIComponent(name)}`;
}

export function buildAwooUrls(host: string, port: number, files: readonly NetworkInstallFile[]): string[] {
  return files.map((file, index) => `http://${host}:${port}${awooFilePath(index, file.name)}`);
}

export interface NetworkInstallServerOptions {
  /** LAN address to bind to. Never a public wildcard address. */
  readonly host: string;
  readonly files: readonly NetworkInstallFile[];
  readonly timeoutMs?: number;
  readonly onRequest?: (line: string) => void;
}

export interface NetworkInstallServer {
  readonly host: string;
  readonly port: number;
  readonly urls: readonly string[];
  readonly done: Promise<"dropped" | "timeout">;
  stop(): Promise<void>;
}

function fileHeaders(size: number, range: ByteRange | undefined): Record<string, string> {
  const headers: Record<string, string> = {
    "Accept-Ranges": "bytes",
    "Content-Type": "application/octet-stream",
    "Last-Modified": "Thu, 01 Jan 1970 00:00:00 GMT",
    Server: "Ghosthands",
  };
  if (range === undefined) {
    headers["Content-Length"] = String(size);
    headers["Content-Range"] = `bytes 0-${size - 1}/${size}`;
  } else {
    headers["Content-Length"] = String(range.end - range.start + 1);
    headers["Content-Range"] = `bytes ${range.start}-${range.end}/${size}`;
  }
  return headers;
}

function respondError(response: ServerResponse, status: number): void {
  response.writeHead(status, { Connection: "close", "Content-Type": "text/plain; charset=utf-8" });
  response.end();
}

function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  routes: ReadonlyMap<string, NetworkInstallFile>,
  finish: () => void,
  onRequest: ((line: string) => void) | undefined,
): void {
  const method = (request.method ?? "GET").toUpperCase();
  const pathname = new URL(request.url ?? "/", "http://switch.local").pathname;
  onRequest?.(`${method} ${pathname}`);
  if (method.startsWith("DROP")) {
    response.writeHead(200, { Connection: "close" });
    response.end();
    finish();
    return;
  }
  const file = routes.get(pathname);
  if (file === undefined) {
    respondError(response, 404);
    return;
  }
  if (method === "HEAD") {
    response.writeHead(200, {
      ...fileHeaders(file.size, undefined),
      "Content-Length": String(file.size),
    });
    response.end();
    return;
  }
  if (method !== "GET") {
    response.writeHead(405, { Allow: "GET, HEAD" });
    response.end();
    return;
  }
  const range = parseByteRange(request.headers.range, file.size);
  if (range === "invalid") {
    respondError(response, 416);
    return;
  }
  const start = range?.start ?? 0;
  const end = range?.end ?? file.size - 1;
  response.writeHead(range === undefined ? 200 : 206, fileHeaders(file.size, range));
  const stream = createReadStream(file.path, { start, end });
  stream.on("error", () => {
    response.destroy();
  });
  stream.pipe(response);
}

export async function startNetworkInstallServer(
  options: NetworkInstallServerOptions,
): Promise<NetworkInstallServer> {
  if (options.files.length === 0) throw new Error("Pick at least one file to install.");
  if (options.files.length > SWITCH_NETWORK_INSTALL_MAX_FILES) {
    throw new Error(`Pick at most ${SWITCH_NETWORK_INSTALL_MAX_FILES} files at a time.`);
  }
  const routes = new Map<string, NetworkInstallFile>();
  options.files.forEach((file, index) => {
    const size = statSync(file.path).size;
    routes.set(awooFilePath(index, file.name), { ...file, size });
  });
  const sockets = new Set<Socket>();
  let resolveDone: ((reason: "dropped" | "timeout") => void) | undefined;
  let settled = false;
  const done = new Promise<"dropped" | "timeout">((resolve) => {
    resolveDone = resolve;
  });
  const finish = (reason: "dropped" | "timeout"): void => {
    if (settled) return;
    settled = true;
    if (timer !== undefined) clearTimeout(timer);
    resolveDone?.(reason);
  };
  let timer: NodeJS.Timeout | undefined;
  const server: Server = createServer((request, response) => {
    try {
      handleRequest(request, response, routes, () => finish("dropped"), options.onRequest);
    } catch {
      if (!response.headersSent) respondError(response, 500);
      else response.destroy();
    }
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  // Awoo sends a non-standard HTTP `DROP` method when the install finishes.
  // Node's HTTP parser rejects it before the request handler, so catch it here.
  server.on("clientError", (error, socket) => {
    const raw =
      "rawPacket" in error && Buffer.isBuffer(error.rawPacket) ? error.rawPacket.toString("utf8") : "";
    if (/^DROP\s/i.test(raw)) {
      socket.end("HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      finish("dropped");
    } else {
      socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, options.host, () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    server.close();
    throw new Error("Could not start the local file server on the LAN address.");
  }
  const timeoutMs = options.timeoutMs ?? 30 * 60 * 1000;
  if (timeoutMs > 0) {
    timer = setTimeout(() => finish("timeout"), timeoutMs);
  }
  const urls = buildAwooUrls(options.host, address.port, options.files);
  return {
    host: options.host,
    port: address.port,
    urls,
    done,
    stop: async () => {
      finish("dropped");
      server.closeAllConnections();
      for (const socket of sockets) socket.destroy();
      sockets.clear();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}

export async function sendAwooUrlList(
  host: string,
  urls: readonly string[],
  open: SocketOpener = openNodeSocket,
  timeoutMs = 5_000,
): Promise<void> {
  const payload = buildAwooUrlList(urls);
  const socket = await open({
    host,
    port: SWITCH_INSTALL_PORT,
    timeoutMs,
    label: "Switch installer",
  });
  try {
    await socket.write(payload, timeoutMs);
  } finally {
    socket.close();
  }
}
