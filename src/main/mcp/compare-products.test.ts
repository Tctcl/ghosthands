import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type ScreenControl } from "../agents/hub.js";
import { createSession } from "../agents/identity.js";
import { COMPARE_PRODUCTS_GUIDE, COMPARE_PRODUCTS_GUIDE_LINE } from "../../shared/guides/compare-products.js";
import type { Browsers } from "../core/browsers.js";
import { buildMcpServer } from "./tools.js";

function setup() {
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
    port: 47110,
    send: () => undefined,
    appendLog: () => undefined,
    screenshotMaxSide: 1280,
  });
  const agent = hub.openSession(createSession("session-1"), "claude");
  return { hub, agent };
}

async function connected(browsers: Browsers | undefined = {} as Browsers) {
  const { hub, agent } = setup();
  const server = buildMcpServer(agent, hub, browsers);
  const client = new Client({ name: "test", version: "1" });
  const [here, there] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(there), client.connect(here)]);
  return { client, server };
}

const said = (result: Awaited<ReturnType<Client["callTool"]>>): string => {
  const parts: readonly unknown[] = Array.isArray(result.content) ? result.content : [];
  return parts
    .map((part) => {
      if (typeof part !== "object" || part === null) return "";
      if ("type" in part && part.type === "text" && "text" in part && typeof part.text === "string") return part.text;
      return "";
    })
    .join("");
};

describe("the compare products guide through MCP", () => {
  it("offers the prompt and the guide through read_knowledge and list_adapters", async () => {
    const { client, server } = await connected();
    try {
      const prompts = await client.listPrompts();
      expect(prompts.prompts.map((prompt) => prompt.name)).toContain("compare_products");

      const { tools } = await client.listTools();
      const readKnowledge = tools.find((tool) => tool.name === "read_knowledge");
      expect(JSON.stringify(readKnowledge?.inputSchema)).toContain("compare-products");

      const fromKnowledge = await client.callTool({ name: "read_knowledge", arguments: { guide: "compare-products" } });
      expect(said(fromKnowledge)).toBe(COMPARE_PRODUCTS_GUIDE);

      const fromAdapters = await client.callTool({ name: "list_adapters", arguments: { guide: true } });
      expect(said(fromAdapters)).toContain(COMPARE_PRODUCTS_GUIDE_LINE);
      expect(said(fromAdapters)).toContain('read_knowledge with guide: "compare-products"');

      const bad = await client.callTool({ name: "read_knowledge", arguments: { guide: "other" } });
      expect(bad.isError).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });
});
