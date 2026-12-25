import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdbRunner } from "../adb.js";
import { handleApiRequest } from "../api/handlers.js";
import { AgentHub, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";
import { buildMcpServer } from "../mcp/tools.js";

const READY = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "ghosthands-files-api-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setup() {
  const screens: ScreenControl = {
    isRunning: () => false,
    size: () => undefined,
    waitRunning: async () => undefined,
    input: () => undefined,
    startApp: () => undefined,
    pasteText: () => undefined,
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(READY);
    if (args.includes("ls")) {
      if (args.at(-1)?.includes("note.txt")) return Buffer.from("");
      return Buffer.from(
        [
          "-rw-rw---- 1 u0_a238 media_rw 4 2026-10-27 09:35 pic.png",
          "-rw-rw---- 1 u0_a238 media_rw 5 2026-10-27 09:35 note.txt",
        ].join("\n"),
      );
    }
    if (args.some((arg) => arg.startsWith("cat "))) return Buffer.from(PNG);
    if (args.some((arg) => arg.startsWith("head "))) return Buffer.from("hello");
    return Buffer.from("");
  });
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    send: (event) => {
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, true);
    },
    appendLog: () => undefined,
    screenshotMaxSide: 1280,
    downloadsDir: tempDir(),
  });
  const agent = hub.openSession(createSession("api-1"), "script");
  return { hub, agent, runAdb };
}

describe("read_file over the script API and MCP", () => {
  it("returns text as JSON and images as base64 with their MIME type over HTTP", async () => {
    const { hub, agent } = setup();
    const deps = { hub, agentFor: () => agent };

    const text = await handleApiRequest(deps, {
      method: "GET",
      pathname: "/api/v1/read-file",
      query: new URLSearchParams({ path: "/sdcard/note.txt" }),
      caller: "script",
      body: undefined,
    });
    expect(text.status).toBe(200);
    expect(JSON.parse(String(text.body))).toMatchObject({
      device: { serial: "SERIAL1" },
      path: "/sdcard/note.txt",
      kind: "text",
      text: "hello",
    });

    const image = await handleApiRequest(deps, {
      method: "GET",
      pathname: "/api/v1/read-file",
      query: new URLSearchParams({ path: "/sdcard/pic.png" }),
      caller: "script",
      body: undefined,
    });
    expect(image.status).toBe(200);
    const body = JSON.parse(String(image.body)) as {
      kind: string;
      mimeType: string;
      data: string;
    };
    expect(body.kind).toBe("image");
    expect(body.mimeType).toBe("image/png");
    expect(body.data).toBe(Buffer.from(PNG).toString("base64"));
  });

  it("returns an image content block from the MCP tool", async () => {
    const { hub, agent } = setup();
    const server = buildMcpServer(agent, hub);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "files-test", version: "1.0.0" });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    try {
      const result = await client.callTool({
        name: "read_file",
        arguments: { path: "/sdcard/pic.png" },
      });
      expect(result.isError).toBeUndefined();
      const content = result.content as readonly { type: string; data?: string; mimeType?: string; text?: string }[];
      expect(content[0]).toMatchObject({
        type: "image",
        mimeType: "image/png",
        data: Buffer.from(PNG).toString("base64"),
      });
      expect(content[1]?.type).toBe("text");
    } finally {
      await client.close();
      await server.close();
    }
  });
});
