---
title: Security
description: How Ghosthands stores the token, keeps the MCP server on localhost, asks for permissions, logs actions and keeps agents in view.
sidebar:
  order: 12
  label: Security
---

Ghosthands is built around one rule: nothing acts on your phone unseen. This page describes the safeguards in the
app today and what they do not cover yet.

## Token storage

Ghosthands creates one token on first start and keeps it in the `token` file in its app data folder. The token is
shown in the **Agents** card with **Show** and **Copy**, and **Regenerate** replaces it. The old token stops working
right away.

When Electron's `safeStorage` is available, the token is encrypted at rest with the operating system's secure
storage. On Windows that is DPAPI. On Linux, `safeStorage` uses the desktop keyring through libsecret or KWallet,
depending on the desktop and the installed secret service.

If secure storage is not available, Ghosthands saves the token as a plain file that only your user can read (mode
`0600`). The **Agents** card shows a warning when this happens:

> Secure storage isn't available on this computer, so the token is saved in a plain file that only your user can read.

That fallback protects the token from other user accounts, not from programs running as you or from someone who can
read your files. On a Linux system without a keyring, install and sign in to a secret service such as GNOME Keyring
or KWallet, then start Ghosthands again. You can also use **Regenerate** after changing the storage.

Anyone with the token and access to your PC can act as an agent. Keep it out of shared files, issues and chats.

## MCP only on 127.0.0.1

The MCP server listens on `127.0.0.1` only. It never binds to `0.0.0.0` or a LAN address. The default address is
`http://127.0.0.1:47110/mcp`. Set `GHOSTHANDS_MCP_PORT` before starting Ghosthands to use another port. The script
API runs on the same loopback address and port, under `/api/v1`.

Nothing goes through a cloud service. The only network traffic Ghosthands starts is to your phone through adb and,
if you ask for it on Windows, the one-click download of Google's Android SDK Platform-Tools over HTTPS.

### Request guard

Every request to MCP and the script API goes through the same guard before it reaches a handler:

- **Host header.** It must name `127.0.0.1:<port>` or `localhost:<port>`. Other hosts are refused with HTTP 403. This
  stops DNS rebinding attacks, where a web page points a hostname at your machine.
- **No Origin header.** Browsers send an `Origin` header on cross-origin requests and web pages cannot omit it.
  Requests with any `Origin` header are refused with HTTP 403, so a web page in your browser cannot call the server.
- **Bearer token.** The request must carry `Authorization: Bearer <token>` with the current token. A missing or
  unknown token gets HTTP 401.

These checks apply to both the MCP endpoint and every script API endpoint. Invalid JSON and bad query values are
rejected before a device is touched.

## Permissions and the pending flow

Permissions are granted per agent, per device and per capability. The capabilities are:

- **view** covers `screenshot`, `screen_state`, `ui_tree`, `find_element`, `wait_for_element`, `list_packages` and
  `logcat`.
- **control** covers input, launching apps, `install_apk` and `clear_app_data`: `tap`, `tap_element`, `long_press`,
  `swipe`, `scroll`, `type_text`, `clear_text`, `key`, `launch_app`, `open_uri`, `open_settings`, `install_apk`,
  `clear_app_data` and `run_macro`. Control includes view.
- **clipboard** covers `get_clipboard` and `set_clipboard` on the phone only. The PC clipboard is never read or
  changed.
- **notifications** covers `list_notifications` and `wait_for_notification`. An agent with it can read every
  notification on the phone, including messages and login codes.
- **files** covers `list_files`, `read_file`, `copy_file_to_pc` and `copy_file_to_phone`, only in the phone's shared
  storage (`/sdcard`). On the PC, these tools only reach the `Ghosthands` folder in your Downloads folder.
- Camera, microphone and device audio have their own capabilities.

Scripts get the same checks under their caller name. A macro run by an agent or script needs the runner's control
permission on that device.

The first time an agent asks for a capability, Ghosthands shows a dialog in the window. It has **Deny** and **Allow**
buttons, plus **Always allow for this device** for remembered grants. **Deny** has focus, so pressing Enter does not
grant access by accident. **Allow** lasts until Ghosthands quits. **Always allow for this device** is remembered
across restarts and can be revoked in the Agents card under **Saved permissions**.

A call may wait up to about 50 seconds for your answer. If you have not answered by then, the call returns to the
agent, which is told that the prompt is still pending and to wait and try again. The prompt stays open. When you
answer later, the answer is remembered for the rest of the session and the next call gets it. Concurrent requests
for the same agent, device and capability share one prompt. A denied call is refused and recorded in the action log
as failed.

## The action log

Every agent and script tool call is appended as one JSON line to `logs/actions.jsonl` in Ghosthands' app data folder:

- Windows: `%APPDATA%\Ghosthands\logs\actions.jsonl`
- Linux: `~/.config/Ghosthands/logs/actions.jsonl`

Each line records the time, agent or script name, colour slot, device serial, device name, tool name, a short
summary and whether it succeeded. Refused and failed calls are recorded too. The summary holds what the action did,
such as tap coordinates, a key name, a package name, a URI or the macro name.

Typed text is never written to the action log, only its length. A `type_text` entry says something like
`typed 12 characters`. Macro parameters that go through `type_text` follow the same rule: the log gets the length,
not the text. The log never holds what a notification or a file says: only how many notifications were read, or the
file's name and where it was copied.

The **Activity** list in the window shows recent entries from the current run. The file on disk stays until you
remove it. There is no **Clear log** button in the app yet. To clear the log, close Ghosthands and delete
`logs/actions.jsonl`, or the whole `logs` folder. Ghosthands creates the folder and file again on the next logged
action. Deleting the file while the app runs is not recommended; close it first.

## The global pause shortcut

**Ctrl+Alt+P** on Windows and Linux (`CommandOrControl+Alt+P`, so Cmd+Alt+P on macOS) pauses every agent, script and
macro at once. The shortcut is registered system-wide while Ghosthands runs, so it works when the app is not
focused, and it is released when the app quits. The **Pause** button in the window does the same thing.

While paused, agents and scripts cannot start an action. A call made during a pause is refused and the agent is told
that you paused all agents and to wait until you resume. A running macro stops at the next step boundary. Press the
shortcut again or the button to resume. Changing modes does not pause an agent, stop a macro or grant a permission.

## Controls for one agent

Under **Settings**, **Agents and permissions**, each connected agent has its own controls:

- **Pause** stops only that agent. Its running waits and file copies end at once.
- **Phones** limits it to the phones you choose. Other phones are hidden from it, and calls to them are refused.
- **Permissions** lists what you allowed or denied, and **Remove** makes Ghosthands ask again.
- **Disconnect** ends its session and forgets what you allowed until you quit. It can connect again with the same token.

Pauses and phone limits are remembered by the agent's name, across reconnects and restarts. Agents and scripts can't
read or change them. An agent on the shared token picks its own name, so give an agent a named token if a limit must
hold.

## Why there is no shell tool

Agents and scripts get a fixed list of tools. There is no raw shell tool, and no `adb shell` tool.
Clipboard and file tools each have their own permission, and file tools can't delete, move or rename anything.

A shell tool would let an agent run anything adb can run: read files, install apps, change system settings or
start processes on the phone. Most of that could not be drawn as a cursor, would not fit one permission prompt and
would be hard to summarise in the action log. The fixed tools keep every action visible, permission-checked and
logged.

The main process is also the only part of Ghosthands that runs adb or opens sockets. adb runs through `execFile`
with an argument array and a timeout, or for the scrcpy server through `spawn` with an argument array. No shell
string is built. Device serials are validated against a strict schema. The window runs sandboxed with context
isolation, no Node access and a strict content security policy. It reaches the main process only through the typed
`window.ghosthands` API from the preload script, and main validates every IPC message with zod.

## The PC clipboard is never exposed

Clipboard access is explicit in both directions. In Use mode, Ctrl+V reads the PC clipboard in the main process and
pastes it on the phone. Ctrl+C and Ctrl+X copy or cut the phone's selection to the PC clipboard. The window never
receives the PC clipboard content. The phone and PC clipboards are not synced automatically, so nothing moves
unless you press those keys.

Agents and scripts can read and set the phone's clipboard with `get_clipboard` and `set_clipboard`, or the clipboard
endpoints of the script API, behind a separate **clipboard** permission with its own prompt. The PC clipboard is still
never exposed to agents or scripts.
