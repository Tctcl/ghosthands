import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type ScreenControl } from "../agents/hub.js";
import { createSession } from "../agents/identity.js";
import { EXPERT_SHOTS_GUIDE } from "../../shared/guides/expert-shots.js";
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

async function connected() {
  const { hub, agent } = setup();
  const server = buildMcpServer(agent, hub);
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

describe("the expert shots guide through MCP", () => {
  it("offers the prompt and the guide through read_knowledge", async () => {
    const { client, server } = await connected();
    try {
      const prompts = await client.listPrompts();
      expect(prompts.prompts.map((prompt) => prompt.name)).toContain("expert_shots");
      const prompt = await client.getPrompt({ name: "expert_shots", arguments: { subject: "a watch", kind: "product" } });
      const message = prompt.messages[0];
      expect(message?.content.type).toBe("text");
      const text = message?.content.type === "text" ? message.content.text : "";
      expect(text).toContain(EXPERT_SHOTS_GUIDE);
      expect(text).toContain('Subject: "a watch"');

      const { tools } = await client.listTools();
      const readKnowledge = tools.find((tool) => tool.name === "read_knowledge");
      expect(JSON.stringify(readKnowledge?.inputSchema)).toContain("expert-shots");

      const fromKnowledge = await client.callTool({ name: "read_knowledge", arguments: { guide: "expert-shots" } });
      expect(said(fromKnowledge)).toBe(EXPERT_SHOTS_GUIDE);
    } finally {
      await client.close();
      await server.close();
    }
  });
});
