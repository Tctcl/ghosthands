import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { assertDeviceKindOffered } from "./execute.js";
import { SWITCH_ENABLED } from "../../shared/features.js";
import { ACTIONS, ALL_ACTIONS, UI_ACTION_IDS, camelCaseActionId } from "../../shared/actions/registry.js";
import { renderOpenApi } from "../../shared/actions/openapi.js";
import {
  macroDeviceChoiceInputSchema,
  macroLastInputSchema,
  runMacroInputSchema,
  saveMacroInputSchema,
  updateMacroInputSchema,
} from "../../shared/actions/schemas.js";
import { macroDeviceSchema, macroSchema, macroStepSchema } from "../../shared/macros.js";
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

function tsBlock(source: string, name: string): string {
  const start = source.indexOf(`export interface ${name} {`);
  expect(start, `${name} is in the TypeScript types`).toBeGreaterThanOrEqual(0);
  const end = source.indexOf("\n}", start);
  expect(end, `${name} has an end`).toBeGreaterThan(start);
  return source.slice(start, end + 2);
}

function pyBlock(source: string, marker: string): string {
  const start = source.indexOf(marker);
  expect(start, `${marker} is in the Python types`).toBeGreaterThanOrEqual(0);
  const lineStart = source.lastIndexOf("\n", start) + 1;
  const next = source.slice(lineStart + marker.length).search(/\n(?:class |[A-Za-z_][A-Za-z0-9_]* = )/);
  const end = next < 0 ? source.length : lineStart + marker.length + next;
  return source.slice(lineStart, end);
}

function escapePattern(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function expectTsFields(block: string, fields: readonly string[], label: string): void {
  for (const field of fields) {
    expect(block, `${label} has ${field}`).toMatch(
      new RegExp(`(?:readonly\\s+)?${escapePattern(field)}\\??\\s*:`),
    );
  }
}

function expectPyFields(block: string, fields: readonly string[], label: string): void {
  for (const field of fields) {
    expect(block, `${label} has ${field}`).toMatch(
      new RegExp(`(?:^|\\n)\\s+["']?${escapePattern(field)}["']?\\s*:`),
    );
  }
}

function expectPyParams(block: string, fields: readonly string[], label: string): void {
  for (const field of fields) {
    expect(block, `${label} takes ${field}`).toMatch(
      new RegExp(`(?:^|[,\\s(])${escapePattern(field)}\\s*:`),
    );
  }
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

  it("keeps every macro action field and step kind in both SDK clients", () => {
    const tsTypes = readFileSync(new URL("../../../packages/sdk-ts/src/types.ts", import.meta.url), "utf8");
    const pyTypes = readFileSync(
      new URL("../../../packages/sdk-python/src/ghosthands/types.py", import.meta.url),
      "utf8",
    );
    const pyClient = readFileSync(
      new URL("../../../packages/sdk-python/src/ghosthands/client.py", import.meta.url),
      "utf8",
    );

    const pyMethod = (name: string): string => {
      const marker = `    def ${name}(`;
      const start = pyClient.indexOf(marker);
      expect(start, `Python method ${name}`).toBeGreaterThanOrEqual(0);
      const next = pyClient.indexOf("\n    def ", start + marker.length);
      return pyClient.slice(start, next < 0 ? pyClient.length : next);
    };

    const inputParity = [
      [
        "RunMacroRequest",
        "run_macro",
        runMacroInputSchema.shape,
      ],
      [
        "SaveMacroRequest",
        "save_macro",
        saveMacroInputSchema.shape,
      ],
      [
        "UpdateMacroRequest",
        "update_macro",
        updateMacroInputSchema.shape,
      ],
    ] as const;
    for (const [tsName, pyName, shape] of inputParity) {
      const fields = Object.keys(shape).toSorted();
      expectTsFields(tsBlock(tsTypes, tsName), fields, tsName);
      expectPyParams(pyMethod(pyName), fields, `Python ${pyName}`);
    }

    const slotFields = Object.keys(macroDeviceSchema.shape).toSorted();
    expectTsFields(tsBlock(tsTypes, "MacroDeviceSlot"), slotFields, "MacroDeviceSlot");
    expectPyFields(
      pyTypes.slice(
        pyTypes.indexOf("class _MacroDeviceSlotRequired"),
        pyTypes.indexOf("class _MacroDeviceChoiceRequired"),
      ),
      slotFields,
      "Python MacroDeviceSlot",
    );
    const choiceFields = Object.keys(macroDeviceChoiceInputSchema.shape).toSorted();
    expectTsFields(tsBlock(tsTypes, "MacroDeviceChoice"), choiceFields, "MacroDeviceChoice");
    expectPyFields(
      pyTypes.slice(
        pyTypes.indexOf("class _MacroDeviceChoiceRequired"),
        pyTypes.indexOf("class MacroTarget"),
      ),
      choiceFields,
      "Python MacroDeviceChoice",
    );
    const lastFields = Object.keys(macroLastInputSchema.shape).toSorted();
    expectTsFields(tsBlock(tsTypes, "MacroLast"), lastFields, "MacroLast");
    expectPyFields(pyBlock(pyTypes, "class MacroLast("), lastFields, "Python MacroLast");

    const macroFields = Object.keys(macroSchema.shape).toSorted();
    expectTsFields(tsBlock(tsTypes, "Macro"), macroFields, "Macro");
    expectPyFields(
      pyTypes.slice(pyTypes.indexOf("class _MacroRequired"), pyTypes.indexOf("class MacrosResponse")),
      macroFields,
      "Python Macro",
    );

    const tsStepsStart = tsTypes.indexOf("interface MacroStepOptions");
    const tsStepsEnd = tsTypes.indexOf("export interface Macro {", tsStepsStart);
    const tsSteps = tsTypes.slice(tsStepsStart, tsStepsEnd);
    const commonFields = ["on", "retries", "timeoutMs"];
    expectTsFields(
      tsTypes.slice(tsTypes.indexOf("interface MacroStepOptions"), tsTypes.indexOf("export type MacroStep =")),
      commonFields,
      "MacroStepOptions",
    );
    expectPyFields(pyBlock(pyTypes, "class _MacroStepOptions("), commonFields, "Python MacroStepOptions");
    const stepJson = z.toJSONSchema(macroStepSchema) as Record<string, unknown>;
    const branches = Array.isArray(stepJson["oneOf"]) ? stepJson["oneOf"] : [];
    expect(branches.length).toBeGreaterThan(0);
    for (const branch of branches) {
      if (typeof branch !== "object" || branch === null || !("properties" in branch)) continue;
      const properties = branch.properties;
      if (typeof properties !== "object" || properties === null) continue;
      const fields = Object.keys(properties);
      const kindProperty = "kind" in properties ? properties.kind : undefined;
      const kind =
        typeof kindProperty === "object" && kindProperty !== null && "const" in kindProperty
          ? kindProperty.const
          : undefined;
      expect(typeof kind).toBe("string");
      if (typeof kind !== "string") continue;
      const marker = `readonly kind: "${kind}"`;
      const branchStart = tsSteps.indexOf(marker);
      expect(branchStart, `TypeScript MacroStep has ${kind}`).toBeGreaterThanOrEqual(0);
      const branchEnd = tsSteps.indexOf("& MacroStepOptions", branchStart);
      expect(branchEnd, `TypeScript MacroStep ${kind} has options`).toBeGreaterThan(branchStart);
      expectTsFields(
        tsSteps.slice(branchStart, branchEnd),
        fields.filter((field) => !commonFields.includes(field)),
        `TypeScript MacroStep ${kind}`,
      );
      const className = `Macro${kind
        .split("_")
        .map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`)
        .join("")}Step`;
      const pyClass = pyTypes.includes(`class ${className}(`)
        ? pyBlock(pyTypes, `class ${className}(`)
        : pyBlock(pyTypes, `${className} = TypedDict(`);
      expect(pyClass, `Python ${className} has its kind`).toContain(`Literal["${kind}"]`);
      expectPyFields(
        pyClass,
        fields.filter((field) => !commonFields.includes(field)),
        `Python ${className}`,
      );
    }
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
