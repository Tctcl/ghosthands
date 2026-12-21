import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { FetchLike } from "@modelcontextprotocol/sdk/shared/transport.js";
import { CallToolResultSchema, type CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { BRIDGE_VERSION, type RemoteMcp } from "./bridge.js";

export interface ConnectOptions {
  readonly url: string;
  readonly token: string;
  /** Inject a fake fetch in tests. */
  readonly fetch?: FetchLike;
}

export interface ConnectedRemote {
  readonly remote: RemoteMcp;
  close(): Promise<void>;
}

/** Opens one MCP session with the running Ghosthands app over Streamable HTTP. */
export async function connectHttpRemote(options: ConnectOptions): Promise<ConnectedRemote> {
  const client = new Client({ name: "ghosthands-mcp-bridge", version: BRIDGE_VERSION });
  const transport = new StreamableHTTPClientTransport(new URL(options.url), {
    requestInit: { headers: { Authorization: `Bearer ${options.token}` } },
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
  });
  await client.connect(transport);
  const remote: RemoteMcp = {
    listTools: (params) => client.listTools(params),
    callTool: async (params) => {
      const result = await client.callTool(params, CallToolResultSchema);
      if (!("content" in result) || !Array.isArray(result.content)) {
        throw new Error("Ghosthands returned an unexpected tool result.");
      }
      return result as CallToolResult;
    },
  };
  return {
    remote,
    close: async () => {
      await client.close();
    },
  };
}
