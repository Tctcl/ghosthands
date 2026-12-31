---
title: Connect an agent
description: Use one agent on phones, browsers and programs, add an MCP client, grant permissions and see what the agent does.
sidebar:
  order: 3
  label: Connect an agent
---

Ghosthands runs an MCP server inside the app on `127.0.0.1` only. Agents connect to it over Streamable HTTP. Nothing
goes through a cloud service.

One agent uses phones, browsers and programs on your PC. You see its cursor, its steps and every question it asks. You
can take over at any time.

:::note
Tested on the Android emulator (2026-12-21): MCP agent connection and permission prompt. Tested on a Pixel 7 Pro: questions,
notifications, files and per-agent controls (2026-12-23); cursors, `phone_act` and the chat sidebar with OpenCode
(2026-12-30). Tested on Windows 11 (2026-12-30): cursors, taking over, the tray with its live window, a browser Ghosthands
starts, and programs on the PC with a small test program. Tested in Firefox on Windows 11 (2026-12-30): your own tab.
Built, not yet tested on hardware: pausing all agents at once, the action log, named tokens, always-allow permissions, QA
tools, agent clipboard and the stdio bridge.
:::

## One agent on every device

Agents work on three kinds of device in one window:

- **Phones.** See the screen, tap, type, scroll, open apps and use the camera.
- **Browsers.** Use a browser Ghosthands starts, or one tab of your own browser. See
  [Browsers](#browsers) below.
- **Programs on this computer.** Read a window and use the mouse and keyboard, on Windows. See
  [Programs](#programs-on-this-computer) below.

You can watch each device as a panel, and the agent's cursor is drawn on the phone screen, the browser page or the
program's window. The first time an agent wants a phone, a website or a program, Ghosthands asks you. Ctrl+Alt+P
pauses every agent at once.

## Turn on browsers and programs

Browsers and programs on this computer are early features and off by default. Programs work on Windows only.

To turn one on:

1. Open **Connect** and choose the **Browser** or **This computer** tab, or open **Settings**, **Agents and
   permissions**.
2. Turn on **Browsers** or **Apps on this computer**. In Settings the switches are under **Browser and desktop control
   (early)**.
3. Click **Restart Ghosthands**, or restart the app yourself. The choice counts after a restart.

You can also start Ghosthands with an environment variable. `GHOSTHANDS_BROWSER=1` or `GHOSTHANDS_DESKTOP=1` turns one
on, and `=0` keeps it off whatever the settings say. When a variable decides, the switch is fixed and says why. Set
`GHOSTHANDS_BROWSER_PATH` to use a different browser instead of the first Chrome, Edge or Chromium that Ghosthands finds.

## Browsers

An agent can use a browser in three ways. It asks about every website first, and reading a website and using it are
separate questions.

### Empty browser

Ghosthands starts Chrome, Edge or Chromium with a profile of its own. Nobody is signed in. It forgets everything when
it closes.

- It has up to 8 tabs. The tab in front is shown in the panel.
- Downloads go to the `Ghosthands` folder in your Downloads folder. Ghosthands never opens a downloaded file and never
  replaces another file.
- Uploads ask you first and show the real files.
- It reaches the network only through a local gate in Ghosthands. The gate refuses this computer and link-local
  addresses.

### Saved session

A saved session is a browser profile with a name, such as `work`. It stays after the browser closes, with its sign-ins
and history.

- The first agent that uses a name creates the session, after you allow the website.
- Only one browser can use a session at a time.
- Names are 1 to 30 small letters, digits and hyphens. Names such as `fresh`, `mine`, `chrome`, `edge`, `firefox` and
  `chromium` are reserved.
- Delete a session in **Settings**, **Agents and permissions**, under **Saved browser sessions**, while no browser is
  using it. Deleting it signs out everything that was signed in there on this PC.
- Cookies without an expiry date are forgotten in a saved session.
- A website is asked about separately for each session, an empty browser and your own browser.

### Your own tab

The Ghosthands extension lets an agent use one tab of your own Chrome, Edge or Firefox, with your sign-ins. It only
sees and uses tabs you hand over or that Ghosthands opens for it. It never sees your other tabs and never reads cookies
or saved passwords.

The extension is in `extension/` and ships with the app. It is not in a browser store yet. Chrome and Edge load it
unpacked, and Firefox forgets a temporary add-on when it closes.

1. In **Settings**, **Agents and permissions**, under **Your own browsers**, choose **Chrome**, **Edge** or **Firefox**,
   then click **Open the extension's folder**. The same card is in **Connect**, **Browser**. In the repository, run
   `pnpm build:extension` or `pnpm build` once so the folders exist.
2. Load the folder:
   - **Chrome (125 or newer):** open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and
     pick the folder.
   - **Edge (125 or newer):** open `edge://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick
     the same folder.
   - **Firefox (140 or newer):** open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and
     pick `manifest.json` in the Firefox folder. Firefox forgets it when it closes until the add-on is signed.
3. Click the Ghosthands icon in the browser. If Ghosthands uses another port, set the same port in the extension.
4. In Ghosthands, click **Show the code** and type the code in the extension. The code works once for 2 minutes, and
   three wrong tries end it.
5. Open a page, click the Ghosthands icon and choose **Hand this tab to agents**. Take it back with **Take it back**.

You can remove a paired browser in **Your own browsers**. It is disconnected and has to be paired again.

How it behaves:

- Only `http` and `https` pages can be handed over. Browser pages, `file://` pages and web stores cannot.
- In Chrome and Edge the tab goes into the **Ghosthands** group. While an agent works, the browser shows a bar that
  Ghosthands started debugging this browser. **Cancel** there takes every tab back.
- In Firefox a script of the extension reads the page and acts in it. Its clicks and keys are the page's own events,
  not real input, so a website can tell and some ignore them. The console, requests, dialogs, tabs and uploads do not
  work there.
- The tab stays in your own browser, so the panel shows a card with the agent, the browser and who has control, not a
  picture of the page.
- An agent can use the tab only while it is the active tab and its window is not minimised.
- When you click or type in the tab, the agent waits until 2 seconds after your last input and has to look again. If
  you take the tab back, or press **Cancel** in Chrome's bar, the agent's browser ends and the tab stays open.

Tested by hand: an own tab in Firefox on Windows 11 (2026-12-30). Automated tests cover a handed-over tab in real
Chrome and the real extension in headless Chrome and Firefox.

## Programs on this computer

Programs are Windows only and off by default. Turn them on as described above.

Tools: `desktop_apps`, `desktop_look`, `desktop_act`, and `desktop_state` and `desktop_do` for a program's helper.

- `desktop_apps` lists open apps with an id such as `app-1`, the program name, window titles and which app is in front.
- `desktop_look` reads the front window of one app as numbered text. A picture is available on request.
- `desktop_act` does up to 20 actions: click, fill, press, scroll and wait for. It uses your real mouse and keyboard and
  brings the app to the front first.
- A permission is per agent and per program, named by the program's full path. One permission covers everything that
  program can do. Risky buttons such as paying or deleting ask every time.
- Terminals, password managers, browsers, programs that run as administrator and Ghosthands itself are closed to
  agents.
- When you move the mouse or type, every app the agent uses is taken over. It lets go, waits until 2 seconds after
  your last input and has to look again. Only one agent can use the mouse and keyboard at a time.

The helper's source is in `native/desktop-helper/` and has its own Rust tests. The app's unit tests use a fake helper.
Tested by hand on Windows 11 with a small test program (2026-12-30).

## Chat in the sidebar

Press **Agent** in the left rail, or Ctrl+Alt+A. A chat opens on the right, next to your screens. Ask for something, and
the agent works on your connected phones, browsers and programs. Hiding the sidebar doesn't stop it. Closing it only
hides the chat: the agent's work stays visible as its cursor, in the activity list and as a mark on the Agents button.

Choose who answers once, in **Settings**, **Agents and permissions**, under **Agent in the sidebar**: OpenCode, Claude
Code, Gemini CLI or Codex. The agent has to be installed on this PC and uses its own account and model. Ghosthands
connects it for you. Claude Code and Codex need their ACP add-on; the settings show if it is missing and link to the
install page.

The chat shows the plan, the actions the agent ran and its answer. **Stop** ends the turn, **Pause** pauses all agents,
and **New chat** starts a fresh conversation. Tested with OpenCode on a Pixel 7 Pro (2026-12-30).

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
- **Browser permissions.** A permission is per agent, per browser kind and per website. Reading a site and using it
  are separate. A click on a risky button, answering a page dialog and uploading files ask every time. An upload
  question shows the real files on this PC. A website's helper runs under the same permissions.
- **Program permissions.** A permission is per agent and per program, named by the program's full path. One permission
  for an app covers everything that app can do. A risky button asks every time.
- **Cursors.** While an agent works, its cursor draws on the phone's panel, the browser page or the program's window in
  its colour: a ripple for a tap, a trail for a swipe. The activity list shows what each agent did.
- **Control modes.** Each phone has a control mode: **Shared** (the default, where you and permitted agents can act),
  **You only** (user only: agents are refused with `held by user` until you release it) and **Agents** (agents may act).
  When you tap, type, swipe or paste on a phone, agents on that phone wait for two seconds after your last input; reads
  such as screenshots and `ui_tree` continue. A refused call says `held by user` and asks the agent to try again. You
  can change the mode from the window or the `control:set` IPC message; `control:state` returns `{ serial, mode,
  holding }`.
- **Read-only phones.** Open the control menu in the top bar and turn on **Read-only for agents**. Agents and scripts can then
  look at that phone's screen, but not touch it, use its camera or microphone, or change its clipboard and files. It
  stays on until you turn it off.
- **Actions that need your click.** Pairing a new phone over Wi-Fi, copying a whole phone folder to the PC, rebooting out of fastboot and token or permission changes need a click from you every time. At the higher levels only pairing, choosing a folder and token or permission changes still do. Agents and scripts see these actions in MCP, the script API and the SDKs, but a call returns `needs_user` and opens a prompt in Ghosthands. These actions never get **Always allow**.
- **Pause.** Press **Ctrl+Alt+P** or the Pause button to pause every agent, macro and script on every device at once,
  including remembered permissions. Calls are refused until you resume. Under **Settings**, **Agents and permissions** you
  can also pause one agent, limit it to chosen phones or disconnect it. See [Security](../security/).
- **Action log.** Every action is written to `logs/actions.jsonl` in Ghosthands' app data folder, with the agent,
  device, time, tool and arguments. Typed text is never logged, only its length; clipboard changes log only that the
  clipboard changed, never its content.

## Taking over

Your input wins. You can take a device over in the middle of a task, and the agent waits or stops.

- **Phones.** Click, tap, type, swipe or paste in a phone panel. Agents on that phone wait while you act and for two
  seconds after your last input. Reads such as screenshots and `ui_tree` continue, and other devices are not affected.
  The control menu in the top bar sets **Shared**, **You only** or **Agents** for the selected phone. **Ctrl+Alt+T**
  takes over the selected phone, or releases it again. In **You only** the phone waits until you release it. A panel
  header says who has control.
- **Browsers.** Click into a browser panel and type or click. The agent waits until two seconds after your last input
  and looks again. In the panel's settings menu, turn **Agents allowed** off to keep control, for example to sign in.
  Turn it back on to hand the browser back. For a tab in your own browser, use **Take it back** in the extension, or
  **Cancel** in Chrome's or Edge's debug bar. The tab stays open, and the agent's browser ends.
- **Programs.** Move the mouse or type. Every app an agent is using is taken over. The agent lets go and waits until
  two seconds after your last input, then has to look again. There is no button to keep control.
- **A phone given to an agent.** You can give a spare phone to an agent so it can use that phone without asking each
  time. Take it back in the control menu with **Take back from** and the agent's name. Afterwards the agent has to ask
  again.
- **Pause is separate.** Ctrl+Alt+P or **Pause** stops every agent, macro and script on every device, and you can
  still use every device yourself. The control mode stays as it is.

## Many steps on a phone

`phone_act` does 1 to 20 steps on a phone in one call: `click`, `fill`, `type`, `press`, `scroll`, `open` and
`wait_for`. Put every step you can see in one call; `tap_element` is for a single tap.

- `click` takes an element number from your last `ui_tree` or a name on the screen. It can also be a long press or a
  double click.
- `fill` sets the text of a field. `type` types into the focused field.
- `press` sends a key such as Back, Home or Enter.
- `scroll` scrolls by a direction, optionally from an element.
- `open` opens a package, a URI or an address.
- `wait_for` waits up to `timeoutMs` for a text to appear.

`phone_act` stops at the first failed step and does not run the rest. It returns the screen as it is now: the new
`ui_tree`, boundaries, width, height and elements. Tested on a Pixel 7 Pro (2026-12-30).

## The tray and the live window

Turn on **Keep running in the tray** in **Settings**, **General**. Closing the main window then leaves Ghosthands
running in the tray, so agents can go on. Right-click the tray icon and choose **Quit** to end it. The tray menu shows
connected agents and waiting requests, and has **Pause all agents**, **Open Ghosthands** and **Quit**.

When an agent works without the main window, a small live window stays on top. It shows the phone screen, browser page
or program window the agent uses now, with its cursor and its latest step. It has **Pause** or **Resume**, **Open full
app**, and the close button. Permission questions appear there. A question that needs a typed answer opens the main
window.

The live window hides after two quiet minutes and comes back with the next step. Closing it pauses every agent, so
nothing goes on unseen. Opening the full app closes the live window. If an agent starts Ghosthands from outside, the app
starts with the live window and ends five minutes after the last agent leaves, unless **Keep running in the tray** is
on. Tested on Windows 11 (2026-12-30).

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
| `read_knowledge` / `save_knowledge` | Reads and saves what agents learned about an app, website or program. |
| `save_adapter` / `teach_adapter` / `list_adapters` / `save_helper` | Writes and teaches adapters and helpers. A helper waits for your OK. |
| `list_devices`  | Lists the Android devices adb can reach, with state, model and connection.                |
| `screenshot`    | Returns the latest frame of a device's screen as an image, longest side at most 1280 px.  |
| `screen_state`  | Reports the foreground app and activity, keyboard, wakefulness, lock screen, orientation and whether screenshots are blocked. |
| `camera_status` | Reports whether the camera or audio-only mode is running, which caller started it, its lens and manual settings, and virtual backend availability. |
| `camera_lenses` / `set_camera` | Lists the phone's lenses and what they offer, and changes lens, zoom, ISO, shutter, focus, white balance, torch, video size, frame rate and bitrate on a running camera. |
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
| `start_camera`  | Starts the phone camera or audio-only mode, with camera facing, lens, resolution, fps, manual settings and audio options. Asks for camera or audio permission. |
| `stop_camera`   | Stops the running camera or audio-only session. Needs camera permission and is logged.    |
| `camera_picture` | Returns one JPEG picture from a phone camera that is running. Needs permission for that camera. |
| `take_photo` | Takes one or more full size photos from a running camera, as JPEG, RAW (DNG) or both, with a burst, an exposure bracket or flash, and saves them in the Ghosthands Camera folder. |
| `record_camera` | Starts or stops recording the running camera's video and sound into an MP4 file in the Ghosthands Camera folder. |
| `listen` | Records 1 to 30 seconds of the phone's microphone or its sound and returns a WAV file. Needs audio permission, and you see it while it runs. |
| `transcribe` | Listens like `listen` and writes down the speech on this PC. |
| `list_game_profiles` / `play_game` | Lists the game controls you set up, and uses them by name, several at once. Playing needs control permission. |
| `browser_open` / `browser_look` / `browser_act` / `browser_read` / `browser_log` / `browser_close` | Uses a browser Ghosthands starts (empty or a saved session) or a handed tab of your own Chrome, Edge or Firefox. `browser_read` reads up to 10 pages in one call. `browser_log` reads console messages or requests where the browser supports it. |
| `browser_state` / `browser_do` | Runs a website's allowed helper. The same permissions, cursor, pause and log apply. |
| `desktop_apps` / `desktop_look` / `desktop_act` | Lists open programs on Windows, reads the front window of one and clicks, types, scrolls or presses keys with the real mouse and keyboard. |
| `desktop_state` / `desktop_do` | Runs a program's allowed helper. |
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

The `compare_products` MCP prompt gives agents a short guide to compare products from tests and offers with sources and
dates. `read_knowledge` with `guide: "compare-products"` gives the same guide.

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
