import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { request } from "node:http";
import { createInterface } from "node:readline";
import { bridgeAppEnv, readBridgeEnv } from "../config.js";
import { LIVE_FLAG } from "../live-view.js";
import type { ServerDescription } from "../mcp/describe.js";
import { parseBridgeOptions } from "./options.js";
import { NotRunningError, Relay, type RelayReply, type RpcMessage } from "./relay.js";

/** The program an agent starts. It speaks MCP over stdio and passes everything to the app on 127.0.0.1. */
const { token, url } = readBridgeEnv();
const options = parseBridgeOptions(process.argv.slice(2), url);

function call(method: "POST" | "DELETE", body: string | undefined, sessionId: string | undefined): Promise<RelayReply> {
  return new Promise((resolve, reject) => {
    // No timeout: a tool may wait for the user or for something on the phone.
    const req = request(
      {
        host: "127.0.0.1",
        port: options.port,
        path: "/mcp",
        method,
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/json, text/event-stream",
          "content-type": "application/json",
          ...(sessionId === undefined ? {} : { "mcp-session-id": sessionId }),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("error", reject);
        res.on("end", () => {
          const id = res.headers["mcp-session-id"];
          resolve({ status: res.statusCode ?? 0, sessionId: Array.isArray(id) ? id[0] : id, body: Buffer.concat(chunks).toString("utf8") });
        });
      },
    );
    req.on("error", (error: NodeJS.ErrnoException) => reject(error.code === "ECONNREFUSED" ? new NotRunningError("Ghosthands is not running.") : error));
    req.end(body);
  });
}

const relay = new Relay({
  post: (message, sessionId) => call("POST", JSON.stringify(message), sessionId),
  end: async (sessionId) => {
    await call("DELETE", undefined, sessionId);
  },
  launch: () => {
    const app = spawn(process.execPath, [...options.launch, LIVE_FLAG], { detached: true, stdio: "ignore", env: bridgeAppEnv(options.port) });
    app.on("error", () => undefined);
    app.unref();
  },
  description: () => {
    try {
      return JSON.parse(readFileSync(options.toolsFile, "utf8")) as ServerDescription;
    } catch {
      return undefined;
    }
  },
  write: (message) => process.stdout.write(`${JSON.stringify(message)}\n`),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});

const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  if (line.trim() === "") return;
  let message: RpcMessage;
  try {
    message = JSON.parse(line) as RpcMessage;
  } catch {
    return;
  }
  void relay.handle(message);
});
lines.on("close", () => {
  void relay.close().finally(() => process.exit(0));
});
