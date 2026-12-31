---
title: Connect an agent
description: Add an MCP client to Ghosthands, grant permissions and see what the agent does.
sidebar:
  order: 3
  label: Connect an agent
---

Ghosthands runs an MCP server inside the app on `127.0.0.1` only. Agents connect to it over Streamable HTTP. Nothing
goes through a cloud service.

:::note
Tested on the Android emulator (2026-12-21): MCP agent connection, permission prompt and pending flow. Agent tools,
cursors, the action log, named tokens, always-allow permissions, QA tools, agent clipboard and the stdio bridge are
built, not yet tested on hardware.
:::

## Chat in the sidebar

Press **Agent** in the left rail, or Ctrl+Alt+A. A chat opens on the right, next to whatever you have open. Ask for
something, and the agent works on your connected phones. Hiding the sidebar doesn't stop it.

Choose who answers once, in **Settings**, **Agents and permissions**, under **Agent in the sidebar**: OpenCode, Claude
Code, Gemini or Codex. The agent has to be installed on this PC and uses its own account and model.

The sidebar is new in 0.1.0-alpha.4. A complete answer in it has not been tested yet.

## Connect an agent from outside

For an agent that runs in its own window, open **Settings**, **Agents and permissions**. The page shows:

- **MCP URL:** `http://127.0.0.1:47110/mcp`. Set `GHOSTHANDS_MCP_PORT` before starting Ghosthands to use another port.
- **Shared token:** one token for every agent. Use **Show** and **Copy** to read it, and **Regenerate** to replace it. The
  old token stops working right away; named tokens keep working. Ghosthands keeps the token in its app data folder,
  encrypted with the operating system's secure storage when available. Keep it private: anyone with the token can act as
  an agent.
- **Named tokens:** add an outside agent with a name, such as `nightly-check`, and press **Create token**. The token is
  shown once, so copy it right away. A request with a named token uses that fixed name and colour instead of
  `X-Ghosthands-Agent` or `set_nickname`, and the agent shows as **verified** in permission prompts and activity.

## Set up a client

On the same page, find your client under **Supported clients**: Claude Code, Codex, OpenCode, Cursor, VS Code, Gemini CLI
or Claude Desktop. Ghosthands shows what it would change in that client's configuration. **Write changes** saves it.
Before it changes an existing file, it saves a backup next to it as `<file>.ghosthands-backup`.

Claude Desktop only starts local programs, so its entry runs our small npm package `ghosthands-mcp`, which passes
everything on to the app. For that you need [Node.js](https://nodejs.org), and Ghosthands has to be open.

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

Clients that only start local programs can use the same package:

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

Set `GHOSTHANDS_MCP_URL` when Ghosthands uses another port.

## Names, permissions and presence

- **Name.** Every new connection with the shared token is its own agent. It starts with the MCP client's name and can
  call `set_nickname` to choose a clearer one. A named token sets the name and colour itself and cannot be renamed; the
  agent shows as **verified**. Ghosthands shows the name in permission prompts, the activity list and on the agent's
  cursor, and gives each agent a colour.
- **Questions.** In **Settings**, **Agents and permissions** you choose for each token how much its agents ask. All
  agents that use the shared token have the same level.
  - **Ask** (the default) asks once per device or website and use, and before each risky step.
  - **YOLO light** asks only before risky steps. When you don't answer within about 50 seconds, the agent is told to skip
    that step and go on. You can also choose it in the question itself, with **Only ask before risky steps**.
  - **YOLO** never asks. Use it with a separate account, PC or virtual device.

  Risky steps are paying, deleting an account, wiping or flashing a device, deleting many things at once, changing
  passwords or security settings, posting publicly and messaging people. You can take each one off the list. See
  [Security](../security/) for what this can't promise.
- **Browser forms.** Ghosthands remembers a salted hash in memory for each form a browser agent sends, per browser, and
  refuses the same content again within 30 minutes; searches and GET forms are skipped. The agent is told how long ago
  it was sent and to look at the page first, and can repeat the step with `again: true` to send it once more on purpose.
  This applies at every level, including YOLO, and never blocks your own input.
- **Permissions.** At the level Ask, granting happens per agent and per device, for **view** (screenshot, screen_state, ui_tree, find_element,
  wait_for_element, list_packages and logcat), **control** (input, launching apps, install_apk and clear_app_data) and a
  separate **clipboard** permission for reading and setting the phone's clipboard. A separate **files** permission covers
  reading and copying files on the phone, and **notifications** covers reading its notifications. Camera tools ask separately for
  front camera, back camera, microphone or device audio permission. Control includes view. The first time
  an agent uses one, the app asks you. **Allow** lasts until the app quits; **Always allow for this device** is remembered
  across restarts and listed in **Settings**, **Agents and permissions**, where you can take it back. You can use this to
  pre-authorize a script running headless with a named token. A pending call waits about 50 seconds for your answer, then
  returns and asks the agent to retry. The prompt stays open.
- **Cursors.** While an agent works, its cursor draws on the phone's panel in its colour: a ripple for a tap, a trail for
  a swipe. The activity list shows what each agent did.
- **Control modes.** Each device has a control mode: **Shared** (the default, where you and permitted agents can act), **You** (user only: agents are refused with `held by user` until you release it) and **Agent** (agents may act). When you tap, type, swipe or paste on a device, agents on that device wait for two seconds after your last input; reads such as screenshots and `ui_tree` continue. A refused call says `held by user` and asks the agent to try again. You can change the mode from the window or the `control:set` IPC message; `control:state` returns `{ serial, mode, holding }`.
- **Read-only phones.** Open the control menu in the top bar and turn on **Read-only for agents**. Agents and scripts can then
  look at that phone's screen, but not touch it, use its camera or microphone, or change its clipboard and files. It
  stays on until you turn it off.
- **Actions that need your click.** Pairing a new phone over Wi-Fi, copying a whole phone folder to the PC, rebooting out of fastboot and token or permission changes need a click from you every time. At the higher levels only pairing, choosing a folder and token or permission changes still do. Agents and scripts see these actions in MCP, the script API and the SDKs, but a call returns `needs_user` and opens a prompt in Ghosthands. These actions never get **Always allow**.
- **Pause.** Press **Ctrl+Alt+P** or the Pause button to pause every agent at once, including remembered permissions.
  Calls are refused until you resume. Under **Settings**, **Agents and permissions** you can also pause one agent, limit
  it to chosen phones or disconnect it. See [Security](../security/).
- **Action log.** Every action is written to `logs/actions.jsonl` in Ghosthands' app data folder, with the agent,
  device, time, tool and arguments. Typed text is never logged, only its length; clipboard changes log only that the
  clipboard changed, never its content.

## Coordinates

Agents work in screenshot pixels. A screenshot is the latest frame of the device's screen, scaled so its longest side
is at most 1280 pixels. `ui_tree` returns each element's centre in the same pixels, and the input tools map those
points back to the screen. Points outside the screenshot are refused.

## Tools

An agent sees about 20 tools when it connects: the ones most jobs need. `more_tools` names all the others, explains the
ones it asks for, and `use_tool` runs them. That keeps the list at about 2,000 tokens (estimated). Every tool can also be
called by its own name. For a client that searches tools by itself, add `?tools=all` to the address to list all of them.

`ui_tree` answers in short lines: number, text or (description), and the centre, such as `3 "Sign in" 270,600`.

| Tool            | What it does                                                                              |
| --------------- | ----------------------------------------------------------------------------------------- |
| `more_tools` / `use_tool` | Lists and explains the tools that aren't in the short list, and runs them.      |
| `read_state` / `do_actions` / `wait_state` | Reads an app's values, does named actions and waits for a value, where an adapter or a helper exists. See [How agents learn your apps](../apps/). |
| `go_to` | Walks to a page of an app Ghosthands already knows. |
| `read_text` | Reads text in the picture, for games and videos. |
| `read_knowledge` / `save_knowledge` | Reads and saves what agents learned about an app. |
| `save_adapter` / `teach_adapter` / `list_adapters` / `save_helper` | Writes and teaches adapters and helpers. A helper waits for your OK. |
| `list_devices`  | Lists the Android devices adb can reach, with state, model and connection.                |
| `screenshot`    | Returns the latest frame of a device's screen as an image, longest side at most 1280 px.  |
| `screen_state`  | Reports the foreground app and activity, keyboard, wakefulness, lock screen, orientation and whether screenshots are blocked. |
| `camera_status` | Reports whether the camera or audio-only mode is running, which caller started it, and virtual backend availability. |
| `ui_tree`       | Returns the screen's accessibility tree with text, ids, descriptions and element centres. |
| `find_element`  | Finds elements by text, resource id, content description or class, with bounds in screenshot pixels. |
| `wait_for_element` | Waits up to a timeout for an element to appear.                                        |
| `list_packages` | Lists installed app package names.                                                        |
| `tap`           | Taps at a pixel position.                                                                 |
| `tap_element`   | Taps an element by its number from the agent's latest `ui_tree`, or by text, resource id, content description or class. |
| `phone_act`     | Does up to 20 steps on a phone in one call: click, fill, type, press, scroll, open and wait_for. Put every step you can see in one call; `tap_element` is for a single tap. Stops at the first failure and returns the screen now. |
| `long_press`    | Presses and holds at a pixel position.                                                    |
| `swipe`         | Swipes between two pixel positions; a slow swipe drags.                                   |
| `scroll`        | Scrolls up, down, left or right by 25% or 60% of the screen, optionally from a given point. |
| `type_text`     | Types text into the focused field.                                                        |
| `clear_text`    | Clears the text in the focused field.                                                     |
| `key`           | Sends a key such as Back, Home, Enter or Delete.                                          |
| `launch_app`    | Starts an app by package name.                                                            |
| `open_uri`      | Opens a deep link or web URL with Android's VIEW intent.                                  |
| `open_settings` | Opens a common Android Settings page.                                                     |
| `install_apk`   | Installs an APK from a full path on this PC with adb install. Needs control permission and is logged. |
| `clear_app_data` | Clears an app's data with `pm clear`. Needs control permission and is logged.            |
| `logcat`        | Returns the last N logcat lines once, optionally filtered by tag or app package. Needs view permission and never streams forever. |
| `get_clipboard` / `set_clipboard` | Reads or sets the phone's clipboard, behind the clipboard permission. The PC clipboard is never read or changed. |
| `start_camera`  | Starts the phone camera or audio-only mode, with camera facing, resolution, fps and audio options. Asks for camera or audio permission. |
| `stop_camera`   | Stops the running camera or audio-only session. Needs camera permission and is logged.    |
| `camera_picture` | Returns one picture from a phone camera that is running. Needs permission for that camera. |
| `listen` | Records 1 to 30 seconds of the phone's microphone or its sound and returns a WAV file. Needs audio permission, and you see it while it runs. |
| `list_game_profiles` / `play_game` | Lists the game controls you set up, and uses them by name, several at once. Playing needs control permission. |
| `set_nickname`  | Sets the name shown in prompts, the activity list and on the cursor (shared token only).  |
| `device_health` | Reads connection, screen and battery health for one device or all devices without opening a screen. |
| `start_screen` / `stop_screen` / `set_screen_quality` | Opens or closes a device screen in the window, or asks scrcpy for lower picture quality. |
| `broadcast_input` | Sends one tap, swipe, scroll, key or text to several selected screens at once. |
| `list_macros` / `run_macro` / `save_macro` / `update_macro` / `delete_macro` / `export_macro` / `import_macro` | Lists, runs, saves, edits, exports and imports saved macros. See [Macros](../macros/) for devices, blanks and `last`. |
| `list_named_tokens` / `create_named_token` / `revoke_named_token` / `regenerate_token` / `get_token` / `revoke_permission` | Admin tools for named tokens, the shared token and saved permissions. Every call needs a click from you. |
| `wifi_pair` / `wifi_connect` | Pairs with a new phone over Wi-Fi and connects to a paired phone. Pairing needs a click from you every time. |
| `fastboot_identify` / `fastboot_reboot` | Reads a phone in fastboot, or reboots it out of the bootloader. Rebooting needs a click from you. |
| `emulator_info` / `emulator_create` | Reads the Android SDK setup and creates and starts the emulator twin. |
| `rescue_list_folders` / `rescue_choose_folder` / `rescue_pull_folder` | Lists `/sdcard` folders, lets you pick a PC folder, and copies a folder into it. Agents cannot choose a PC path, and every copy needs a click from you. |
| `speech_info` / `speak` | Checks PC text-to-speech and speaks a voice step. |
| `rehearsal_record` / `rehearsal_run` / `rehearsal_export` | Saves keyboard steps, runs and records a rehearsal on the twin or a device, and exports printable Markdown and HTML steps. |
| `rescue_progress` | Reports copy, rehearsal and emulator progress. |

The shared action registry in `src/shared/actions/` defines every action once (id, title, description, input schema, output shape, permission, modes and whether it needs a user click). MCP tools, script API routes, `docs/api/openapi.yaml` and the TypeScript and Python SDK methods are generated or checked from it, and a parity test fails when a surface drifts.

`tap`, `tap_element`, `swipe`, `scroll`, `type_text`, `key` and `launch_app` accept an optional `then_ui_tree: true`: they wait for the new page to settle (up to 5 seconds), then append a fresh `ui_tree` list to the result.

There is no raw shell tool. `install_apk`, `clear_app_data` and `logcat` are fixed tools with validated arguments, control or view permission, and an entry in the action log. Clipboard access is limited to the phone's clipboard behind its own permission.

## Notifications

`list_notifications` returns the phone's current notifications newest first, with optional `package` and `limit` (1 to 50, default 20). Each entry has `key`, `package`, `title`, `text`, `time` and `ongoing`. `wait_for_notification` waits up to `timeout_ms` (1000 to 50000, default 30000) for a notification posted or updated after the call started, optionally filtered by `package` and by `contains` (matches the title or text, ignoring case); a timeout returns `found: false`. Both use `dumpsys notification --noredact`, need the separate **notifications** permission, and never write notification contents to the activity timeline or action log.

## Phone files

With the separate **files** permission, agents can work with files in the phone's shared storage:

- `list_files` lists up to 500 entries under `/sdcard` (with name, path, kind, size and modified time) and marks when the list is truncated.
- `read_file` returns a text file up to 200 KB as text, or an image up to 4 MB as an image with its MIME type. Larger files and other kinds point to `copy_file_to_pc`.
- `copy_file_to_pc` copies one file up to 2 GB into the `Ghosthands` folder in your Downloads folder and returns its full path. It cleans phone names for Windows and never replaces a PC file; a name clash gets ` (2)`.
- `copy_file_to_phone` copies a plain file name from that `Ghosthands` folder, or text with a name, into a folder on the phone (default `/sdcard/Download`). An existing target fails unless `overwrite` is true.

Paths on the phone must stay under `/sdcard`. On the PC, only plain file names inside `Ghosthands` are accepted; links that lead out are refused. File tools cannot delete, move or rename files. The activity timeline records the file name and direction, never the file contents. Pause, a disconnect or an adb timeout stops a running copy and removes the half-written file. A file being replaced stays as it was until the new copy is complete.

Next: [How agents learn your apps](../apps/).
