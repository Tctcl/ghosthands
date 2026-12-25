import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** What a new agent asks first. Kept in a file so it can be answered while the app is closed. */
export interface ServerDescription {
  readonly capabilities: unknown;
  readonly serverInfo: unknown;
  readonly instructions?: string;
  readonly tools: readonly unknown[];
}

export async function describeServer(server: McpServer): Promise<ServerDescription> {
  const client = new Client({ name: "ghosthands", version: "1" });
  const [here, there] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(there), client.connect(here)]);
  try {
    const { tools } = await client.listTools();
    const instructions = client.getInstructions();
    return {
      capabilities: client.getServerCapabilities() ?? { tools: {} },
      serverInfo: client.getServerVersion() ?? { name: "ghosthands", version: "1" },
      ...(instructions === undefined ? {} : { instructions }),
      tools,
    };
  } finally {
    await client.close();
  }
}
