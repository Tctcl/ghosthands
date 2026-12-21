import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolRequest,
  type CallToolResult,
  type ListToolsRequest,
  type ListToolsResult,
} from "@modelcontextprotocol/sdk/types.js";

export const BRIDGE_NAME = "ghosthands-mcp";
export const BRIDGE_VERSION = "0.1.0";

/** The handful of MCP calls the bridge forwards to the running app. */
export interface RemoteMcp {
  listTools(params: ListToolsRequest["params"] | undefined): Promise<ListToolsResult>;
  callTool(params: CallToolRequest["params"]): Promise<CallToolResult>;
}

/** A stdio MCP server that exposes the tools of a remote Ghosthands MCP session. */
export function createBridgeServer(remote: RemoteMcp): Server {
  const server = new Server(
    { name: BRIDGE_NAME, version: BRIDGE_VERSION },
    {
      capabilities: { tools: {} },
      instructions:
        "This bridge forwards to the Ghosthands app running on this computer. " +
        "Start Ghosthands and use the same token as the Agents card. Permissions and pause are handled in Ghosthands.",
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async (request) => {
    const result = await remote.listTools(request.params);
    return {
      tools: result.tools,
      ...(result.nextCursor === undefined ? {} : { nextCursor: result.nextCursor }),
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => remote.callTool(request.params));

  return server;
}
