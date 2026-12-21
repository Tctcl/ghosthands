#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createBridgeServer } from "./bridge.js";
import { resolveBridgeConfig } from "./config.js";
import { connectHttpRemote } from "./remote.js";

async function main(): Promise<void> {
  try {
    const config = resolveBridgeConfig(process.env, process.argv.slice(2));
    const connected = await connectHttpRemote({ url: config.url, token: config.token });
    const server = createBridgeServer(connected.remote);
    server.onclose = () => {
      void connected.close();
    };
    const transport = new StdioServerTransport();
    await server.connect(transport);
  } catch (error) {
    process.stderr.write(`ghosthands-mcp: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

void main();
