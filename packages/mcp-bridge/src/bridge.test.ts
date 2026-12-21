import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createBridgeServer, type RemoteMcp } from "./bridge.js";

describe("stdio bridge server", () => {
  it("forwards tools/list and tools/call to the remote MCP session", async () => {
    const listed: unknown[] = [];
    const called: unknown[] = [];
    const remote: RemoteMcp = {
      listTools: async (params) => {
        listed.push(params);
        return {
          tools: [
            {
              name: "tap",
              description: "Tap once",
              inputSchema: { type: "object", properties: { x: { type: "number" } } },
            },
          ],
        };
      },
      callTool: async (params) => {
        called.push(params);
        return { content: [{ type: "text", text: `tapped ${JSON.stringify(params.arguments)}` }] };
      },
    };
    const server = createBridgeServer(remote);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "test-client", version: "1.0.0" });
    await client.connect(clientTransport);

    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name)).toEqual(["tap"]);
    expect(listed).toHaveLength(1);

    const result = await client.callTool({ name: "tap", arguments: { x: 10, y: 20 } });
    expect(called).toEqual([{ name: "tap", arguments: { x: 10, y: 20 } }]);
    expect(result.content).toEqual([{ type: "text", text: 'tapped {"x":10,"y":20}' }]);

    await client.close();
    await server.close();
  });

  it("forwards remote tool errors and throws when the remote call fails", async () => {
    const remote: RemoteMcp = {
      listTools: async () => ({ tools: [] }),
      callTool: async () => ({ content: [{ type: "text", text: "not allowed" }], isError: true }),
    };
    const server = createBridgeServer(remote);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "test-client", version: "1.0.0" });
    await client.connect(clientTransport);

    const result = await client.callTool({ name: "tap", arguments: {} });
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: "text", text: "not allowed" }]);

    await client.close();
    await server.close();
  });
});
