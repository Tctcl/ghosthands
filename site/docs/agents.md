---
title: Connect an agent
description: Add an MCP client to Ghosthands, grant permissions and see what the agent does.
sidebar:
  order: 3
  label: Connect an agent
---

Ghosthands runs an MCP server inside the app on `127.0.0.1` only. Agents connect to it over Streamable HTTP. Nothing
goes through a cloud service.

## The Agents card

Open **Agents** in Ghosthands. The info card shows the two things a client needs:

- **MCP URL:** `http://127.0.0.1:47110/mcp`. Set `GHOSTHANDS_MCP_PORT` before starting Ghosthands to use another port.
- **Token:** one token for every agent. Use **Show** and **Copy** to read it, and **Regenerate** to replace it. The
  old token stops working right away. Ghosthands keeps the token in its app data folder, encrypted with the operating
  system's secure storage when available. Keep it private: anyone with the token can act as an agent.

## Configure agents

Click **Configure agents** and pick your client: Claude Code, Codex, OpenCode, Cursor, VS Code or Gemini CLI.
Ghosthands adds its MCP server to that client's configuration. Before it changes an existing file, it saves a backup
next to it as `<file>.ghosthands-backup`.

Claude Desktop is not supported yet. It only starts local commands, and the stdio bridge that would let it reach the
running app is not built yet. Use one of the clients above for now.

## Manual setup

Other clients that speak Streamable HTTP with custom headers can connect by hand. The usual shape is:

```json
{
  "mcpServers": {
    "ghosthands": {
      "type": "http",
      "url": "http://127.0.0.1:47110/mcp",
      "headers": {
        "Authorization": "Bearer <your token>"
      }
    }
  }
}
```

Replace `<your token>` with the value behind **Show**. Don't put a real token in a shared file, an issue or a chat
message.

## Names, permissions and presence

- **Name.** Every new connection is its own agent. It starts with the MCP client's name and can call `set_nickname`
  to choose a clearer one. Ghosthands shows the name in permission prompts, the activity list and on the agent's
  cursor, and gives each agent a colour.
- **Permissions.** Granting happens per agent and per device, for two capabilities: **view** (screenshot, screen_state, ui_tree,
  list_packages) and **control** (input and launching apps). Control includes view. The first time an agent uses one,
  the app asks you. Your answer lasts until the app quits. A pending call waits about 50 seconds for your answer, then
  returns and asks the agent to retry. The prompt stays open.
- **Cursors and badges.** While an agent works, its cursor draws on the device tile in its colour: a ripple for a tap,
  a trail for a swipe. Presence badges on the tile show which agents were active in the last two minutes.
- **Pause.** Press **Ctrl+Alt+P** or the Pause button to pause every agent at once. Calls wait until you resume.
- **Action log.** Every action is written to `logs/actions.jsonl` in Ghosthands' app data folder, with the agent,
  device, time, tool and arguments. Typed text is never logged, only its length.

## Coordinates

Agents work in screenshot pixels. A screenshot is the latest frame of the device's screen, scaled so its longest side
is at most 1280 pixels. `ui_tree` returns each element's centre in the same pixels, and the input tools map those
points back to the screen. Points outside the screenshot are refused.

## Tools

| Tool            | What it does                                                                              |
| --------------- | ----------------------------------------------------------------------------------------- |
| `list_devices`  | Lists the Android devices adb can reach, with state, model and connection.                |
| `screenshot`    | Returns the latest frame of a device's screen as an image, longest side at most 1280 px.  |
| `screen_state`  | Reports the foreground app and activity, keyboard, wakefulness, lock screen, orientation and whether screenshots are blocked. |
| `ui_tree`       | Returns the screen's accessibility tree with text, ids, descriptions and element centres. |
| `list_packages` | Lists installed app package names.                                                        |
| `tap`           | Taps at a pixel position.                                                                 |
| `tap_element`   | Taps the centre of an element number from the agent's latest `ui_tree`.                   |
| `long_press`    | Presses and holds at a pixel position.                                                    |
| `swipe`         | Swipes between two pixel positions; a slow swipe drags.                                   |
| `scroll`        | Scrolls up, down, left or right by 25% or 60% of the screen, optionally from a given point. |
| `type_text`     | Types text into the focused field.                                                        |
| `clear_text`    | Clears the text in the focused field.                                                     |
| `key`           | Sends a key such as Back, Home, Enter or Delete.                                          |
| `launch_app`    | Starts an app by package name.                                                            |
| `open_uri`      | Opens a deep link or web URL with Android's VIEW intent.                                  |
| `open_settings` | Opens a common Android Settings page.                                                     |
| `set_nickname`  | Sets the name shown in prompts, the activity list and on the cursor.                      |

`tap`, `tap_element`, `swipe`, `scroll`, `type_text`, `key` and `launch_app` accept an optional `then_ui_tree: true`: they wait 400 ms, then append a fresh `ui_tree` list to the result.

There is no raw shell tool, and agents have no clipboard access.

Next: [Architecture](../architecture/).
