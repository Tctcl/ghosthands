# ghosthands-mcp

Stdio MCP bridge for [Ghosthands](https://tctcl.de/apps/ghosthands/). Some MCP
clients, such as Claude Desktop, only start local stdio servers and cannot
connect to Ghosthands' HTTP endpoint directly. This small package starts a
stdio MCP server that forwards tool calls to the running Ghosthands app on
`http://127.0.0.1:47110/mcp`.

## Use

Start Ghosthands, copy a token from the Agents card, and configure the client:

```json
{
  "mcpServers": {
    "ghosthands": {
      "command": "npx",
      "args": ["-y", "ghosthands-mcp"],
      "env": {
        "GHOSTHANDS_TOKEN": "<your token>"
      }
    }
  }
}
```

Set `GHOSTHANDS_MCP_URL` if Ghosthands uses another port (`GHOSTHANDS_MCP_PORT`
in the app). The token is sent only to the local Ghosthands app. The bridge
accepts `--token` and `--url` arguments as well.

The package is in this repository at `packages/mcp-bridge` and is not published
to npm yet.
