import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentHub, type ScreenControl } from "../agents/hub.js";
import { tokensEqual } from "../agents/tokens.js";
import type { AdbRunner } from "../adb.js";
import { startMcpHttp } from "./http.js";
import { buildMcpServer } from "./tools.js";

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

const servers: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((close) => close()));
});

function stop(server: { close(callback: () => void): void }): () => Promise<void> {
  return () => new Promise<void>((resolve) => server.close(() => resolve()));
}

describe("MCP HTTP sessions", () => {
  it("runs one session per client, names it from the client and closes it on DELETE", async () => {
    const port = await freePort();
    const token = "gh_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG";
    const screens: ScreenControl = {
      isRunning: () => false,
      size: () => undefined,
      waitRunning: async () => undefined,
      input: () => undefined,
      startApp: () => undefined,
      pasteText: () => undefined,
    };
    const runAdb = vi.fn<AdbRunner>(async () => Buffer.from("List of devices attached\n"));
    const hub = new AgentHub({
      screens,
      runAdb,
      port,
      tokenStored: () => "encrypted",
      send: () => undefined,
      appendLog: () => undefined,
      screenshotMaxSide: 1280,
    });
    const server = await startMcpHttp({
      port,
      hub,
      checkToken: (candidate) => tokensEqual(candidate, token),
      openSession: (session, clientName) => {
        hub.openSession(session, clientName);
      },
      closeSession: (session) => hub.closeSession(session),
      buildServer: (session) => buildMcpServer(session, hub),
    });
    servers.push(stop(server));

    const client = new Client({ name: "Claude Code", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    await client.connect(transport);

    expect(hub.state().connected).toEqual([{ nickname: "claude-code", slot: 1 }]);
    expect(hub.state().tokenStored).toBe("encrypted");

    const result = await client.callTool({ name: "set_nickname", arguments: { nickname: "My Navigator" } });
    expect(result.content).toEqual([{ type: "text", text: "Your nickname is now my-navigator." }]);
    expect(hub.state().connected).toMatchObject([{ nickname: "my-navigator", slot: 1, usage: { calls: 1 } }]);

    await transport.terminateSession();
    await client.close();
    expect(hub.state().connected).toEqual([]);
  });

  it("rejects a wrong token", async () => {
    const port = await freePort();
    const server = await startMcpHttp({
      port,
      checkToken: () => false,
      openSession: () => undefined,
      closeSession: () => undefined,
      buildServer: () => {
        throw new Error("should not build a server");
      },
    });
    servers.push(stop(server));
    const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "POST",
      headers: { Authorization: "Bearer wrong", "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(response.status).toBe(401);
    await response.body?.cancel();
  });

  it("binds a named token to its fixed name, colour and verified mark", async () => {
    const port = await freePort();
    const token = "gh_named_abcdefghijklmnopqrstuvwxyz0123456789ABCDE";
    const screens: ScreenControl = {
      isRunning: () => false,
      size: () => undefined,
      waitRunning: async () => undefined,
      input: () => undefined,
      startApp: () => undefined,
      pasteText: () => undefined,
    };
    const runAdb = vi.fn<AdbRunner>(async () => Buffer.from("List of devices attached\n"));
    const hub = new AgentHub({
      screens,
      runAdb,
      port,
      tokenStored: () => "encrypted",
      send: () => undefined,
      appendLog: () => undefined,
      screenshotMaxSide: 1280,
    });
    const server = await startMcpHttp({
      port,
      hub,
      checkToken: (candidate) =>
        candidate === token ? { kind: "named", id: "token-1", name: "Nightly Check", slot: 3 } : false,
      openSession: (session, clientName) => {
        hub.openSession(session, clientName);
      },
      closeSession: (session) => hub.closeSession(session),
      buildServer: (session) => buildMcpServer(session, hub),
    });
    servers.push(stop(server));

    const client = new Client({ name: "Claude Desktop", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    await client.connect(transport);
    expect(hub.state().connected).toEqual([{ nickname: "nightly-check", slot: 3, verified: true }]);

    const rename = await client.callTool({ name: "set_nickname", arguments: { nickname: "other" } });
    expect(rename.isError).toBe(true);
    expect(JSON.stringify(rename.content)).toContain("Agents and permissions");
    expect(hub.state().connected).toMatchObject([{ nickname: "nightly-check", slot: 3, verified: true }]);

    const devices = await client.callTool({ name: "list_devices", arguments: {} });
    expect(devices.isError).toBeUndefined();

    await transport.terminateSession();
    await client.close();
    expect(hub.state().connected).toEqual([]);
  });
});
