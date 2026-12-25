# ghosthands-mcp

Stdio MCP bridge for [Ghosthands](https://tctcl.de/apps/ghosthands/). Some MCP
clients, such as Claude Desktop, only start local stdio servers and cannot
connect to Ghosthands' HTTP endpoint directly. This small package starts a
stdio MCP server that forwards tool calls to the running Ghosthands app on
`http://127.0.0.1:47110/mcp`.

## Use

The app has its own relay (`src/main/bridge`) and writes it into the config of the
agents it sets up, so most people don't need this package. To use it with
another client, build it with `pnpm --filter ghosthands-mcp build` and start
`node packages/mcp-bridge/dist/index.js` with `GHOSTHANDS_TOKEN` set to a token
from the app. Set `GHOSTHANDS_MCP_URL` if Ghosthands uses another port. The
token is sent only to the local Ghosthands app.

The package is in this repository at `packages/mcp-bridge` and is not published
to npm. Don't run it with `npx`: a package with this name on npm would not come
from this project.
