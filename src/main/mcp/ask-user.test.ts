import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type ScreenControl } from "../agents/hub.js";
import { createSession } from "../agents/identity.js";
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
  return { client, server, hub };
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

describe("ask_user through MCP", () => {
  it("says how to get the answer to a question that is still open", async () => {
    const { client, server, hub } = await connected();
    try {
      vi.spyOn(hub, "askUser").mockResolvedValue({ status: "pending", question_id: "q-1" });
      const answer = said(await client.callTool({ name: "ask_user", arguments: { question: "Which one?" } }));
      expect(answer).toContain('"question_id":"q-1"');
      expect(answer).toContain("Call ask_user again with only this question_id");
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("gives an answer as it is", async () => {
    const { client, server, hub } = await connected();
    try {
      vi.spyOn(hub, "askUser").mockResolvedValue({ status: "answered", answer: "Blue", question_id: "q-1" });
      const answer = said(await client.callTool({ name: "ask_user", arguments: { question_id: "q-1" } }));
      expect(JSON.parse(answer)).toEqual({ status: "answered", answer: "Blue", question_id: "q-1" });
    } finally {
      await client.close();
      await server.close();
    }
  });
});
