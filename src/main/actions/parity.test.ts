import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assertDeviceKindOffered } from "./execute.js";
import { SWITCH_ENABLED } from "../../shared/features.js";
import { ACTIONS, ALL_ACTIONS, UI_ACTION_IDS, camelCaseActionId } from "../../shared/actions/registry.js";
import { renderOpenApi } from "../../shared/actions/openapi.js";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type ScreenControl } from "../agents/hub.js";
import { API_ROUTES } from "../api/handlers.js";
import { startMcpHttp } from "../mcp/http.js";
import { buildMcpServer } from "../mcp/tools.js";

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

function fakeHub(port: number): AgentHub {
  const screens: ScreenControl = {
    isRunning: () => false,
    size: () => undefined,
    waitRunning: async () => undefined,
    input: () => undefined,
    startApp: () => undefined,
    pasteText: () => undefined,
  };
  const runAdb = vi.fn<AdbRunner>(async () => Buffer.from("List of devices attached\n"));
  return new AgentHub({
    screens,
    runAdb,
    port,
    send: () => undefined,
    appendLog: () => undefined,
    screenshotMaxSide: 1280,
  });
}

describe("shared action registry parity", () => {
  it("gives every UI action an MCP tool and a script API route, and the reverse", async () => {
    const port = await freePort();
    const hub = fakeHub(port);
    const server = await startMcpHttp({
      port,
      hub,
      checkToken: () => true,
      openSession: (session, clientName) => {
        hub.openSession(session, clientName);
      },
      closeSession: (session) => hub.closeSession(session),
      buildServer: (session) => buildMcpServer(session, hub),
    });
    servers.push(stop(server));

    const client = new Client({ name: "parity-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: { headers: { Authorization: "Bearer test" } },
    });
    await client.connect(transport);
    const listed = (await client.listTools()).tools;
    const registryIds = ACTIONS.map((action) => action.id).toSorted();
    // Every tool is either described up front or named by more_tools. Agents pay for this list, so it stays small.
    const more = await client.callTool({ name: "more_tools", arguments: {} });
    const names = [...listed.map((tool) => tool.name), ...JSON.stringify(more.content).split(/[^a-z_]+/)];
    expect(registryIds.filter((id) => !names.includes(id))).toEqual([]);
    expect(JSON.stringify(listed).length).toBeLessThan(16_000);
    expect(JSON.stringify(more.content).length).toBeLessThan(3_000);

    const all = new Client({ name: "parity-test-all", version: "1.0.0" });
    const allTransport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp?tools=all`), {
      requestInit: { headers: { Authorization: "Bearer test" } },
    });
    await all.connect(allTransport);
    expect((await all.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(registryIds);
    await allTransport.terminateSession();
    await all.close();
    expect([...UI_ACTION_IDS].toSorted()).toEqual(registryIds);

    const apiOperations = API_ROUTES.map((route) => `${route.method} ${route.path}`).toSorted();
    const registryOperations = ACTIONS.map((action) => `${action.http.method} ${action.http.path}`).toSorted();
    expect(apiOperations).toEqual(registryOperations);

    await transport.terminateSession();
    await client.close();
  });

  it("offers no Switch action while Switch support is off", () => {
    const offered = ACTIONS.filter((action) => action.id.startsWith("switch_"));
    expect(offered.length > 0).toBe(SWITCH_ENABLED);
    expect(ALL_ACTIONS.some((action) => action.id === "switch_probe")).toBe(true);
  });

  it("refuses a Switch as a doctor target while Switch support is off", () => {
    expect(() => assertDeviceKindOffered({ kind: "switch", ip: "192.168.1.50" }, false)).toThrow(/Android devices only/);
    expect(() => assertDeviceKindOffered({ kind: "switch", ip: "192.168.1.50" }, true)).not.toThrow();
    expect(() => assertDeviceKindOffered({ kind: "android" }, false)).not.toThrow();
  });

  it("keeps docs/api/openapi.yaml exactly in sync with the registry", () => {
    const onDisk = readFileSync(new URL("../../../docs/api/openapi.yaml", import.meta.url), "utf8");
    expect(onDisk).toBe(renderOpenApi());
  });

  it("has a TypeScript and Python SDK method for every action and no extra public method", () => {
    const tsClient = readFileSync(new URL("../../../packages/sdk-ts/src/client.ts", import.meta.url), "utf8");
    const tsMethods = [...tsClient.matchAll(/^  (?:async )?(?!constructor\b)(?!private\b)([a-zA-Z][A-Za-z0-9_]*)\(/gm)].map(
      (match) => match[1],
    );
    expect(tsMethods.toSorted()).toEqual(ALL_ACTIONS.map((action) => camelCaseActionId(action.id)).toSorted());

    const pyClient = readFileSync(new URL("../../../packages/sdk-python/src/ghosthands/client.py", import.meta.url), "utf8");
    const pyClass = pyClient.slice(pyClient.indexOf("class Ghosthands:"));
    const pyMethods = [...pyClass.matchAll(/^    def ([a-zA-Z][A-Za-z0-9_]*)\(/gm)]
      .map((match) => match[1])
      .filter((name) => name !== undefined && !name.startsWith("_"));
    expect(pyMethods.toSorted()).toEqual(ALL_ACTIONS.map((action) => action.id).toSorted());
  });

  it("declares the required fields on every action", () => {
    for (const action of ACTIONS) {
      expect(action.id).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(action.title.length).toBeGreaterThan(0);
      expect(action.description.length).toBeGreaterThan(0);
      expect(action.output.length).toBeGreaterThan(0);
      expect(action.modes.length).toBeGreaterThan(0);
      expect(typeof action.needsUserClick).toBe("boolean");
      expect(action.http.path.startsWith("/api/v1/")).toBe(true);
    }
    expect(new Set(ACTIONS.map((action) => action.id)).size).toBe(ACTIONS.length);
    expect(new Set(ACTIONS.map((action) => `${action.http.method} ${action.http.path}`)).size).toBe(ACTIONS.length);
  });
});
