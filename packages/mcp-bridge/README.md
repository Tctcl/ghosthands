# ghosthands-mcp

Connects MCP clients that only start local programs, such as Claude Desktop, to
[Ghosthands](https://ghosthands.top), the desktop app that lets AI agents see
and control phones, browsers and desktop apps while you watch. Browser and
desktop control are early and off by default.

You need the Ghosthands app, and it has to be open. This package only passes
messages on to it at `http://127.0.0.1:47110/mcp`. It does nothing without the
app and sends your token nowhere else.

## Use

In Ghosthands, open **Settings**, **Agents and permissions**, copy a token and
add this to your client's config:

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

Set `GHOSTHANDS_MCP_URL` if Ghosthands uses another port. `--token` and `--url`
work as arguments too.

Newer versions of Ghosthands bring their own program for this and write it into
the config of the clients they set up, so there you don't need this package.
